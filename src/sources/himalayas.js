const { http, cleanHtmlToPlainText, matchesQuery, formatSalary } = require('../utils');

module.exports = {
  id: 'himalayas',
  name: 'Himalayas',
  emoji: '🏔',
  region: 'GLOBAL',
  description: 'Удалённые вакансии в продуктовых tech-компаниях',

  async fetchJobs({ queries = [], excludeWords = [] }) {
    const allJobs = [];
    const seen = new Set();
    const searchList = queries.length > 0 ? queries.slice(0, 3) : [''];

    for (const q of searchList) {
      const url = q
        ? `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(q)}`
        : 'https://himalayas.app/jobs/api?limit=20';

      const res = await http.get(url, {
        headers: { Accept: 'application/json' }
      });

      const items = res.data?.jobs || [];
      for (const item of items) {
        const link = item.applicationLink || item.guid || (item.companySlug ? `https://himalayas.app/companies/${item.companySlug}/jobs` : 'https://himalayas.app/jobs');
        const id = `himalayas:${item.guid || link}`;
        if (seen.has(id)) continue;

        const salary = formatSalary(item.minSalary, item.maxSalary, item.currency || 'USD', item.salaryPeriod || 'yr');
        const location = Array.isArray(item.locationRestrictions) && item.locationRestrictions.length > 0
          ? item.locationRestrictions.join(', ')
          : 'Worldwide Remote';

        const job = {
          id,
          sourceId: 'himalayas',
          sourceName: 'Himalayas',
          sourceEmoji: '🏔',
          title: item.title || 'Remote Role',
          company: item.companyName || '',
          location,
          salary,
          tags: Array.isArray(item.categories) ? item.categories.slice(0, 5) : [],
          description: cleanHtmlToPlainText(item.excerpt || item.description || ''),
          url: link,
          publishedAt: item.pubDate ? new Date(item.pubDate * 1000) : null
        };

        if (matchesQuery(job, [], excludeWords)) {
          seen.add(id);
          allJobs.push(job);
        }
      }
    }

    return allJobs.slice(0, 25);
  }
};
