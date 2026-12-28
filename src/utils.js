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
    val = val / 41; // approximate UAH -> USD
  } else if (isEur) {
    val = val * 1.08;
  }

  if (isYearly && !isUah) {
    val = val / 12;
  } else if (isUah && val > 15000) {
    // e.g. 600,000 UAH/yr already converted to ~14,600 USD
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

  // 2. Seniority / Level filter
  if (Array.isArray(user.levels) && user.levels.length > 0) {
    const detected = detectJobLevels(job);
    // If the job explicitly declares a level, at least one must match user.levels.
    // If no level is mentioned at all in title/tags, allow it if 'middle' is selected or keep only explicit matches when strict.
    if (detected.length > 0) {
      const hasMatch = detected.some(l => user.levels.includes(l));
      if (!hasMatch) return false;
    }
  }

  // 3. Salary filter
  const minSal = Number(user.minSalary) || 0;
  const parsedSal = extractMonthlyUsdSalary(job.salary);
  if (user.onlyWithSalary && !parsedSal) {
    return false;
  }
  if (minSal > 0 && parsedSal !== null && parsedSal < minSal) {
    return false;
  }

  // 4. Region filter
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
