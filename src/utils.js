const axios = require('axios');
const Parser = require('rss-parser');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const http = axios.create({
  timeout: 12000,
  headers: {
    'User-Agent': USER_AGENT,
    'Accept-Language': 'uk-UA,uk;q=0.9,en-US;q=0.8,en;q=0.7'
  }
});

const rssParser = new Parser({
  timeout: 12000,
  headers: {
    'User-Agent': USER_AGENT,
    'Accept': 'application/rss+xml, application/xml, text/xml, */*'
  }
});

// Simple in-memory TTL cache for feeds that return all jobs (to avoid hammering APIs)
const feedCache = new Map();

async function withCache(key, ttlMs, fetcher) {
  const now = Date.now();
  const cached = feedCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  const data = await fetcher();
  feedCache.set(key, { data, expiresAt: now + ttlMs });
  return data;
}

function cleanHtmlToPlainText(html) {
  if (!html) return '';
  let text = String(html).replace(/<!--[\s\S]*?-->/g, '');
  text = text
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<\/li>/gi, '\n');

  text = text.replace(/<[^>]+>/g, '');

  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&middot;|&bull;/gi, '•')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));

  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parseKeywords(input) {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input.map(s => String(s).trim()).filter(Boolean);
  }
  return String(input)
    .split(/[,;\n]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Checks if a job matches any of the user's queries (OR across comma-separated queries,
 * AND across words inside a single query phrase), and does not match any excludeWords.
 */
function matchesQuery(job, queries, excludeWords = [], { titleOnly = false } = {}) {
  const titleAndTags = [
    job.title,
    Array.isArray(job.tags) ? job.tags.join(' ') : ''
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const haystack = titleOnly
    ? titleAndTags
    : [
        job.title,
        job.company,
        job.location,
        Array.isArray(job.tags) ? job.tags.join(' ') : '',
        job.description
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

  // Check exclude words first (strictly reject if any excluded word appears in title/tags)
  for (const ex of excludeWords || []) {
    const cleanEx = ex.trim().toLowerCase();
    if (!cleanEx) continue;
    if (titleAndTags.includes(cleanEx)) {
      return false;
    }
  }

  const parsedQueries = parseKeywords(queries);
  if (parsedQueries.length === 0) return true;

  return parsedQueries.some((phrase) => {
    const tokens = phrase.toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return false;
    return tokens.every((token) => {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Use word-boundary matching so "react" doesn't falsely match "interactive" or "create"
      if (/^[a-z0-9а-яіїєґ]+$/i.test(token)) {
        const re = new RegExp(`(^|[^a-zа-яіїєґ])${escaped}([^a-zа-яіїєґ]|$)`, 'i');
        return re.test(haystack);
      }
      return haystack.includes(token);
    });
  });
}

const CATEGORY_PATTERNS = {
  frontend: /\b(frontend|front[\s-]?end|react|vue|angular|next\.?js|nuxt|svelte|html|css|javascript|typescript|ui developer)\b/i,
  backend: /\b(backend|back[\s-]?end|node\.?js|python|java|golang|\bgo\b|\.net|c#|php|laravel|symfony|ruby|rails|rust|django|fastapi|spring|nestjs|express|sql|postgres)\b/i,
  fullstack: /\b(full[\s-]?stack|mern|mean)\b/i,
  mobile: /\b(mobile|ios|android|swift|kotlin|flutter|react native|xamarin)\b/i,
  qa: /\b(qa|quality assurance|tester|testing|aqa|sdet|automation engineer|тестиров|тестувал)\b/i,
  devops: /\b(devops|sre|site reliability|kubernetes|k8s|docker|terraform|aws|gcp|azure|cloud engineer|sysadmin|linux|ci\/cd)\b/i,
  data: /\b(data scientist|data engineer|data analyst|machine learning|\bml\b|\bai\b|llm|nlp|analytics|bi\b|python.*data|pytorch|tensorflow)\b/i,
  design: /\b(ui\/ux|ux\/ui|product designer|web designer|graphic designer|figma|motion designer|3d artist|дизайнер)\b/i,
  pm: /\b(product manager|project manager|scrum master|agile|delivery manager|business analyst|\bba\b|\bpm\b|продакт|проджект)\b/i,
  marketing: /\b(marketing|seo|smm|ppc|copywriter|content manager|growth|media buyer|маркетолог|таргетолог)\b/i,
  sales: /\b(sales|business development|bdm|account manager|lead generation|customer support|support specialist|менеджер з продаж|підтримк)\b/i,
  gamedev: /\b(game\s?dev|unity|unreal|ue5|game designer|c\+\+.*game)\b/i
};

const LEVEL_PATTERNS = {
  intern: /\b(intern|internship|trainee|стажер|стажировка|інтерн)\b/i,
  junior: /\b(junior|jr\.?|entry[\s-]?level|джуниор|джун)\b/i,
  middle: /\b(middle|mid[\s-]?level|regular|мідл|мидл)\b/i,
  senior: /\b(senior|sr\.?|сеньор|сеніор)\b/i,
  lead: /\b(lead|staff|principal|architect|head of|vp of|cto|тімлід|тимлид)\b/i
};

function detectJobLevels(job) {
  const text = `${job.title || ''} ${(job.tags || []).join(' ')}`;
  const found = [];
  for (const [level, re] of Object.entries(LEVEL_PATTERNS)) {
    if (re.test(text)) found.push(level);
  }
  return found;
}

/**
 * Extracts required minimum years of experience from job text if explicitly stated.
 * Returns null if not mentioned.
 */
function extractRequiredYears(job) {
  const text = `${job.title || ''} ${job.description || ''}`;
  if (/\b(no experience|без опыта|без досвіду|0 years|entry[\s-]?level|trainee|intern)\b/i.test(text)) {
    return 0;
  }
  const patterns = [
    /(?:at least|min(?:imum)?|from|від|от)?\s*(\d{1,2})\s*(?:\+|plus|\s*-\s*\d{1,2})?\s*(?:years?|yrs?|рок[ів]*|лет|год[а]?)\s*(?:of\s+)?(?:experience|досвіду|опыта)/i,
    /(?:experience|досвід|опыт)[^.\n]{0,25}?(\d{1,2})\s*(?:\+|plus)?\s*(?:years?|yrs?|рок[ів]*|лет|год)/i
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const yrs = Number(m[1]);
      if (Number.isFinite(yrs) && yrs >= 0 && yrs <= 15) return yrs;
    }
  }
  return null;
}

const ENGLISH_RANK = { none: 0, a2: 1, b1: 2, b2: 3, c1: 4 };

function detectRequiredEnglishRank(job) {
  const text = `${job.title || ''} ${job.description || ''}`;
  if (/\b(c1|c2|advanced english|fluent english|native english|english[:\s]+(fluent|advanced|c1|c2))\b/i.test(text)) return 4;
  if (/\b(b2|upper[\s-]?intermediate|english[:\s]+(upper|b2))\b/i.test(text)) return 3;
  if (/\b(b1|intermediate english|english[:\s]+(intermediate|b1))\b/i.test(text)) return 2;
  if (/\b(a2|pre[\s-]?intermediate|basic english|elementary)\b/i.test(text)) return 1;
  return null;
}

const WORK_MODE_PATTERNS = {
  remote: /\b(remote|віддален|удален|anywhere|worldwide|work from home|wfh)\b/i,
  hybrid: /\b(hybrid|гібрид|гибрид)\b/i,
  office: /\b(on[\s-]?site|onsite|in[\s-]?office|office|в офісі|в офисе)\b/i
};

const EMPLOYMENT_PATTERNS = {
  full_time: /\b(full[\s-]?time|повна зайнятість|полная занятость)\b/i,
  part_time: /\b(part[\s-]?time|неповна зайнятість|частичная занятость)\b/i,
  contract: /\b(contract|freelance|b2b|contractor|проектна|проектная|контракт)\b/i,
  internship: /\b(intern|internship|trainee|стажування|стажировка)\b/i
};

function detectJobLanguage(job) {
  const sample = `${job.title || ''} ${(job.description || '').slice(0, 250)}`;
  const cyrillic = (sample.match(/[а-яА-ЯіїєґІЇЄҐ]/g) || []).length;
  const latin = (sample.match(/[a-zA-Z]/g) || []).length;
  if (cyrillic >= 8 && cyrillic >= latin * 0.25) return 'ua_ru';
  return 'en';
}

/**
 * Extracts approximate monthly USD salary upper bound from a formatted salary string.
 * Returns null if no numeric salary is present.
 */
function extractMonthlyUsdSalary(salaryStr) {
  if (!salaryStr) return null;
  const str = String(salaryStr);
  const nums = [...str.matchAll(/(\d[\d,\s.]*\d|\d+)/g)]
    .map(m => Number(m[1].replace(/[\s,]/g, '')))
    .filter(n => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return null;

  let val = Math.max(...nums);
  const isYearly = /\/yr|year|annual|рік|год/i.test(str) || val >= 15000;
  const isUah = /₴|uah|грн/i.test(str);
  const isEur = /€|eur/i.test(str);

  if (isUah) {
    val = val / 41;
  } else if (isEur) {
    val = val * 1.08;
  }

  if (isYearly && !isUah) {
    val = val / 12;
  } else if (isUah && val > 15000) {
    if (/\/yr|year|рік/i.test(str)) val = val / 12;
  }

  return Math.round(val);
}

const REGION_PATTERNS = {
  ua: /ukraine|україн|украин|kyiv|київ|киев|lviv|львів|odesa|одес|dnipro|дніпро|kharkiv|харків|вінниц/i,
  eu: /europe|eu\b|emea|poland|germany|uk\b|united kingdom|netherlands|spain|portugal|czech|estonia|lithuania|latvia|austria|switzerland|france|ireland|sweden|європ|европ/i,
  us: /\bus\b|\busa\b|united states|america|canada|north america|new york|california|texas|san francisco|est\b|pst\b/i,
  worldwide: /worldwide|anywhere|global|remote\b|віддален|удален/i
};

/**
 * Unified user filter check applied uniformly across all 12 job sources.
 */
function matchesUserFilters(job, user) {
  // 1. Exclude words + optional titleOnly keyword check
  if (!matchesQuery(job, user.titleOnly ? user.queries : [], user.excludeWords, { titleOnly: Boolean(user.titleOnly) })) {
    return false;
  }

  // 2. Category / Profession filter
  if (Array.isArray(user.categories) && user.categories.length > 0) {
    const catText = `${job.title || ''} ${(job.tags || []).join(' ')} ${(job.description || '').slice(0, 300)}`;
    const catMatched = user.categories.some((catId) => {
      const re = CATEGORY_PATTERNS[catId];
      return re ? re.test(catText) : false;
    });
    if (!catMatched) return false;
  }

  // 3. Seniority / Level filter
  if (Array.isArray(user.levels) && user.levels.length > 0) {
    const detected = detectJobLevels(job);
    if (detected.length > 0) {
      const hasMatch = detected.some(l => user.levels.includes(l));
      if (!hasMatch) return false;
    }
  }

  // 4. Experience (years) filter — hide jobs requiring strictly more years than user's max
  if (user.experience !== null && user.experience !== undefined) {
    const reqYears = extractRequiredYears(job);
    const maxByBand = { '0': 0, '1': 1, '2': 2, '3': 4, '5': 15 };
    const minByBand = { '0': 0, '1': 0, '2': 1, '3': 2, '5': 4 };
    const maxAllowed = maxByBand[String(user.experience)];
    const minExpected = minByBand[String(user.experience)];
    if (reqYears !== null && maxAllowed !== undefined) {
      if (reqYears > maxAllowed) return false;
      if (String(user.experience) === '5' && reqYears < minExpected) return false;
    }
  }

  // 5. English level filter — hide jobs requiring higher English than user has
  if (user.englishLevel && ENGLISH_RANK[user.englishLevel] !== undefined) {
    const reqRank = detectRequiredEnglishRank(job);
    const userRank = ENGLISH_RANK[user.englishLevel];
    if (reqRank !== null && reqRank > userRank) {
      return false;
    }
  }

  // 6. Work mode filter (remote / hybrid / office)
  const workModes = Array.isArray(user.workModes) && user.workModes.length > 0
    ? user.workModes
    : (user.remoteOnly ? ['remote'] : []);
  if (workModes.length > 0) {
    const modeText = `${job.location || ''} ${job.title || ''} ${(job.tags || []).join(' ')}`;
    const isRemoteBoard = ['remotive', 'remoteok', 'himalayas', 'jobicy', 'weworkremotely', 'workingnomads', 'jobspresso'].includes(job.sourceId);
    const modeMatched = workModes.some((mode) => {
      if (mode === 'remote' && isRemoteBoard) return true;
      const re = WORK_MODE_PATTERNS[mode];
      return re ? re.test(modeText) : false;
    });
    if (!modeMatched) return false;
  }

  // 7. Employment type filter
  if (Array.isArray(user.employmentTypes) && user.employmentTypes.length > 0) {
    const empText = `${job.title || ''} ${job.location || ''} ${(job.tags || []).join(' ')} ${(job.description || '').slice(0, 300)}`;
    const detectedAny = Object.entries(EMPLOYMENT_PATTERNS).filter(([, re]) => re.test(empText)).map(([k]) => k);
    if (detectedAny.length > 0) {
      const empMatched = detectedAny.some(k => user.employmentTypes.includes(k));
      if (!empMatched) return false;
    }
  }

  // 8. Salary filter
  const minSal = Number(user.minSalary) || 0;
  const parsedSal = extractMonthlyUsdSalary(job.salary);
  if (user.onlyWithSalary && !parsedSal) {
    return false;
  }
  if (minSal > 0 && parsedSal !== null && parsedSal < minSal) {
    return false;
  }

  // 9. Freshness (posted within N days)
  const maxAgeDays = Number(user.maxAgeDays) || 0;
  if (maxAgeDays > 0 && job.publishedAt) {
    const ts = new Date(job.publishedAt).getTime();
    if (!Number.isNaN(ts)) {
      const ageDays = (Date.now() - ts) / (1000 * 60 * 60 * 24);
      if (ageDays > maxAgeDays) return false;
    }
  }

  // 10. Job language filter
  if (user.jobLanguage && user.jobLanguage !== 'any') {
    if (detectJobLanguage(job) !== user.jobLanguage) {
      return false;
    }
  }

  // 11. Region filter
  if (Array.isArray(user.regions) && user.regions.length > 0) {
    const locText = `${job.location || ''} ${job.sourceName || ''}`;
    const isUaSource = job.sourceId === 'djinni' || job.sourceId === 'dou' || job.sourceId === 'happymonday';
    const matched = user.regions.some((r) => {
      if (r === 'ua' && isUaSource) return true;
      const re = REGION_PATTERNS[r];
      return re ? re.test(locText) : false;
    });
    if (!matched) return false;
  }

  return true;
}

function normalizeFingerprint(job) {
  const title = (job.title || '').toLowerCase().replace(/[^a-z0-9а-яіїєґ]+/gi, ' ').trim();
  const company = (job.company || '').toLowerCase().replace(/[^a-z0-9а-яіїєґ]+/gi, ' ').trim();
  if (!title) return null;
  return `${title}|${company}`;
}

function formatSalary(min, max, currency = 'USD', period = '') {
  if (!min && !max) return '';
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const cur = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'UAH' ? '₴' : `${currency} `;
  let str = '';
  if (min && max && min !== max) {
    str = `${cur}${fmt(min)} – ${cur}${fmt(max)}`;
  } else {
    str = `${cur}${fmt(min || max)}`;
  }
  if (period) {
    str += `/${period}`;
  }
  return str;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = {
  USER_AGENT,
  http,
  rssParser,
  withCache,
  cleanHtmlToPlainText,
  escapeHtml,
  parseKeywords,
  matchesQuery,
  matchesUserFilters,
  extractMonthlyUsdSalary,
  normalizeFingerprint,
  formatSalary,
  sleep
};
