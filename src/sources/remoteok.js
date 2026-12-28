const { http, withCache, cleanHtmlToPlainText, matchesQuery, formatSalary } = require('../utils');

module.exports = {
  id: 'remoteok',
  name: 'RemoteOK',
  emoji: '⚡',
  region: 'GLOBAL',
  description: 'Крупнейшая доска удалённых IT-вакансий',

  async fetchJobs({ queries = [], excludeWords = [] }) {
    const rawItems = await withCache('remoteok_feed', 180000, async () => {
      const res = await http.get('https://remoteok.com/api', {
        headers: { Accept: 'application/json' }
      });
      return Array.isArray(res.data) ? res.data.slice(1) : [];
    });

    const results = [];
    for (const item of rawItems) {
      if (!item || !item.position) continue;
      const salary = formatSalary(item.salary_min, item.salary_max, 'USD', 'yr');
      const job = {
        id: `remoteok:${item.id || item.slug}`,
        sourceId: 'remoteok',
        sourceName: 'RemoteOK',
        sourceEmoji: '⚡',
        title: item.position,
        company: item.company || '',
        location: item.location || 'Remote',
        salary,
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 6) : [],
        description: cleanHtmlToPlainText(item.description || ''),
        url: item.url || `https://remoteok.com/remote-jobs/${item.slug || item.id}`,
        publishedAt: item.date ? new Date(item.date) : null
      };

      if (matchesQuery(job, queries, excludeWords)) {
        results.push(job);
      }
      if (results.length >= 25) break;
    }

    return results;
  }
};
