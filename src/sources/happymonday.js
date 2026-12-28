const { http, withCache, cleanHtmlToPlainText, matchesQuery } = require('../utils');

module.exports = {
  id: 'happymonday',
  name: 'Happy Monday',
  emoji: '💛',
  region: 'UA',
  description: 'Украинская платформа IT, digital и креативных вакансий',

  async fetchJobs({ queries = [], excludeWords = [], remoteOnly = false }) {
    const rawItems = await withCache('happymonday_feed', 120000, async () => {
      const res = await http.get('https://happymonday.ua/jobs-feed.json', {
        headers: { Accept: 'application/json' },
        timeout: 15000
      });
      return res.data?.data || [];
    });

    const results = [];
    for (const item of rawItems) {
      const cities = Array.isArray(item.cities)
        ? item.cities.map(c => (typeof c === 'string' ? c : c?.name)).filter(Boolean)
        : [];
      const workFormats = Array.isArray(item.work_formats)
        ? item.work_formats.map(f => (typeof f === 'string' ? f : f?.name)).filter(Boolean)
        : [];
      const locationStr = [...cities, ...workFormats].join(', ');

      if (remoteOnly && !/remote|віддален|удален/i.test(`${locationStr} ${item.title || ''}`)) {
        continue;
      }

      const tags = Array.isArray(item.categories)
        ? item.categories.map(c => (typeof c === 'string' ? c : c?.name)).filter(Boolean).slice(0, 5)
        : [];

      const job = {
        id: `happymonday:${item.id || item.url}`,
        sourceId: 'happymonday',
        sourceName: 'Happy Monday',
        sourceEmoji: '💛',
        title: item.title || 'Вакансия Happy Monday',
        company: item.company?.name || item.company_name || '',
        location: locationStr,
        salary: item.salary || '',
        tags,
        description: cleanHtmlToPlainText(item.description || ''),
        url: item.url || 'https://happymonday.ua/jobs-search',
        publishedAt: item.published_at || item.date ? new Date(item.published_at || item.date) : null
      };

      if (matchesQuery(job, queries, excludeWords)) {
        results.push(job);
      }
      if (results.length >= 25) break;
    }

    return results;
  }
};
