const cheerio = require('cheerio');
const { http, rssParser, cleanHtmlToPlainText, matchesQuery } = require('../utils');

/**
 * Normalizes a user-provided Djinni URL to a standard HTML jobs search URL
 * (because Djinni RSS ignores `all_keywords` and only supports strict `primary_keyword` slugs).
 */
function normalizeDjinniUrl(input) {
  if (!input) return null;
  let url = input.trim();
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    if (url.includes('djinni.co')) {
      url = 'https://' + url;
    } else {
      return null;
    }
  }
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes('djinni.co')) return null;
    if (parsed.pathname.includes('/jobs/rss')) {
      parsed.pathname = '/jobs/';
    }
    if (!parsed.pathname.startsWith('/jobs')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchFromHtml(url) {
  const res = await http.get(url, {
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    }
  });
  const $ = cheerio.load(res.data);
  const jobs = [];
  const seen = new Set();

  // Djinni renders job cards as <li id="job-item-XXXXX"> or links matching /jobs/XXXXX-slug/
  $('li[id^="job-item-"], .list-jobs__item').each((_, el) => {
    const card = $(el);
    const titleLink = card.find('a.job-item__title-link, a[href^="/jobs/"]').first();
    const href = titleLink.attr('href');
    if (!href || !/^\/jobs\/\d+/.test(href)) return;

    const fullUrl = `https://djinni.co${href.split('?')[0]}`;
    if (seen.has(fullUrl)) return;
    seen.add(fullUrl);

    const idMatch = href.match(/\/jobs\/(\d+)/);
    const rawId = idMatch ? idMatch[1] : fullUrl;

    // Extract clean title (first text line, excluding salary/company badges inside link)
    const titleClone = titleLink.clone();
    titleClone.find('span, div, small, svg').remove();
    let title = titleClone.text().replace(/\s+/g, ' ').trim();
    if (!title) {
      title = titleLink.text().split('\n').map(s => s.trim()).filter(Boolean)[0] || 'Вакансия Djinni';
    }

    const company =
      card.find('a[href^="/jobs/company-"], .job-item__company, [data-analytics="company_page"]').first().text().replace(/\s+/g, ' ').trim() ||
      '';

    const salary =
      card.find('.public-salary-item, .text-success').first().text().replace(/\s+/g, ' ').trim() ||
      '';

    const location =
      card.find('.location-text, [class*="location"]').first().text().replace(/\s+/g, ' ').trim() ||
      '';

    const descEl = card.find('.js-truncated-text, .job-item__description, p').first();
    const description = cleanHtmlToPlainText(descEl.html() || descEl.text() || '');

    jobs.push({
      id: `djinni:${rawId}`,
      sourceId: 'djinni',
      sourceName: 'Djinni',
      sourceEmoji: '🧞',
      title,
      company,
      location,
      salary,
      tags: [],
      description,
      url: fullUrl,
      publishedAt: null
    });
  });

  // Fallback selector if Djinni changes card container class names
  if (jobs.length === 0) {
    $('a[href^="/jobs/"]').each((_, el) => {
      const link = $(el);
      const href = link.attr('href');
      if (!href || !/^\/jobs\/\d+-/.test(href)) return;
      const fullUrl = `https://djinni.co${href.split('?')[0]}`;
      if (seen.has(fullUrl)) return;
      seen.add(fullUrl);

      const idMatch = href.match(/\/jobs\/(\d+)/);
      const lines = link.text().split('\n').map(s => s.trim()).filter(Boolean);
      const title = lines[0] || 'Вакансия Djinni';
      const company = lines.find((l, i) => i > 0 && !/^\$+$/.test(l) && l.length < 60 && !l.includes('відповідає')) || '';

      jobs.push({
        id: `djinni:${idMatch ? idMatch[1] : fullUrl}`,
        sourceId: 'djinni',
        sourceName: 'Djinni',
        sourceEmoji: '🧞',
        title,
        company,
        location: '',
        salary: '',
        tags: [],
        description: '',
        url: fullUrl,
        publishedAt: null
      });
    });
  }

  return jobs;
}

async function fetchFromRssFallback(queries, excludeWords) {
  const res = await http.get('https://djinni.co/jobs/rss/', {
    headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' }
  });
  const feed = await rssParser.parseString(res.data);
  const items = (feed.items || []).map((item) => {
    const link = item.link || '';
    const idMatch = link.match(/\/jobs\/(\d+)/);
    return {
      id: `djinni:${idMatch ? idMatch[1] : (item.guid || link)}`,
      sourceId: 'djinni',
      sourceName: 'Djinni',
      sourceEmoji: '🧞',
      title: (item.title || 'Без названия').trim(),
      company: '',
      location: '',
      salary: '',
      tags: [],
      description: cleanHtmlToPlainText(item.content || item.description || ''),
      url: link || 'https://djinni.co/jobs/',
      publishedAt: item.pubDate ? new Date(item.pubDate) : null
    };
  });
  return items.filter(j => matchesQuery(j, queries, excludeWords));
}

module.exports = {
  id: 'djinni',
  name: 'Djinni',
  emoji: '🧞',
  region: 'UA',
  description: 'Топ IT-вакансии Украины и Европы',

  normalizeDjinniUrl,

  async fetchJobs({
    queries = [],
    categories = [],
    excludeWords = [],
    djinniUrl = null,
    remoteOnly = false,
    workModes = [],
    experience = null,
    englishLevel = null,
    minSalary = 0,
    employmentTypes = []
  }) {
    const allJobs = [];
    const seen = new Set();

    const addJobs = (list) => {
      for (const j of list) {
        if (!seen.has(j.id)) {
          seen.add(j.id);
          allJobs.push(j);
        }
      }
    };

    const buildDjinniParams = (keyword) => {
      const params = new URLSearchParams();
      if (keyword) params.set('all_keywords', keyword);

      const expMap = { '0': 'no_exp', '1': '1y', '2': '2y', '3': '3y', '5': '5y' };
      if (experience !== null && expMap[String(experience)]) {
        params.set('exp_level', expMap[String(experience)]);
      }

      const engMap = { none: 'no_english', a2: 'basic', b1: 'intermediate', b2: 'upper', c1: 'fluent' };
      if (englishLevel && engMap[englishLevel]) {
        params.set('english_level', engMap[englishLevel]);
      }

      const modes = workModes.length > 0 ? workModes : (remoteOnly ? ['remote'] : []);
      if (modes.length === 1) {
        if (modes[0] === 'remote') params.set('employment', 'remote');
        if (modes[0] === 'office') params.set('employment', 'office');
      } else if (employmentTypes.includes('part_time') && employmentTypes.length === 1) {
        params.set('employment', 'parttime');
      }

      if (minSalary >= 500) {
        params.set('salary', String(minSalary));
      }

      return params;
    };

    try {
      if (djinniUrl) {
        const normalized = normalizeDjinniUrl(djinniUrl) || djinniUrl;
        const jobs = await fetchFromHtml(normalized);
        addJobs(jobs.filter(j => matchesQuery(j, [], excludeWords)));
      } else if (queries.length > 0) {
        for (const q of queries.slice(0, 3)) {
          const params = buildDjinniParams(q);
          const url = `https://djinni.co/jobs/?${params.toString()}`;
          const jobs = await fetchFromHtml(url);
          const filtered = jobs.filter(j => matchesQuery(j, [q], excludeWords));
          addJobs(filtered);
        }
      } else if (categories.length > 0) {
        const catToDjinni = {
          frontend: 'JavaScript', backend: 'Node.js', fullstack: 'Fullstack',
          mobile: 'iOS', qa: 'QA', devops: 'DevOps', data: 'Data Science',
          design: 'Design', pm: 'Project Manager', marketing: 'Marketing', sales: 'Sales', gamedev: 'Unity'
        };
        for (const cat of categories.slice(0, 2)) {
          const params = buildDjinniParams('');
          if (catToDjinni[cat]) params.set('primary_keyword', catToDjinni[cat]);
          const url = `https://djinni.co/jobs/?${params.toString()}`;
          const jobs = await fetchFromHtml(url);
          addJobs(jobs.filter(j => matchesQuery(j, [], excludeWords)));
        }
      } else {
        const params = buildDjinniParams('');
        const qs = params.toString();
        const url = `https://djinni.co/jobs/${qs ? '?' + qs : ''}`;
        const jobs = await fetchFromHtml(url);
        addJobs(jobs.filter(j => matchesQuery(j, [], excludeWords)));
      }
    } catch (err) {
      const rssJobs = await fetchFromRssFallback(queries, excludeWords);
      addJobs(rssJobs);
    }

    return allJobs.slice(0, 25);
  }
};
