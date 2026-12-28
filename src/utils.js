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
function matchesQuery(job, queries, excludeWords = []) {
  const haystack = [
    job.title,
    job.company,
    job.location,
    Array.isArray(job.tags) ? job.tags.join(' ') : '',
    job.description
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // Check exclude words first (strictly reject if any excluded word appears in title/tags/description)
  const titleAndTags = `${job.title || ''} ${(job.tags || []).join(' ')}`.toLowerCase();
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
  normalizeFingerprint,
  formatSalary,
  sleep
};
