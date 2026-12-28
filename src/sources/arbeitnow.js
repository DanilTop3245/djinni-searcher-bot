const { http, withCache, cleanHtmlToPlainText, matchesQuery } = require('../utils');

module.exports = {
  id: 'arbeitnow',
  name: 'Arbeitnow',
  emoji: '🇪🇺',
  region: 'EU',
  description: 'Европейские и удалённые вакансии (прямой сбор с ATS)',

  async fetchJobs({ queries = [], excludeWords = [], remoteOnly = false }) {
    const rawItems = await withCache('arbeitnow_feed', 180000, async () => {
      const res = await http.get('https://www.arbeitnow.com/api/job-board-api', {
        headers: { Accept: 'application/json' }
      });
      return res.data?.data || [];
    });

    const results = [];
    for (const item of rawItems) {
      if (remoteOnly && !item.remote) continue;

      const job = {
        id: `arbeitnow:${item.slug || item.url}`,
        sourceId: 'arbeitnow',
        sourceName: 'Arbeitnow',
        sourceEmoji: '🇪🇺',
        title: item.title || 'Job',
        company: item.company_name || '',
        location: [item.location, item.remote ? '(Remote)' : ''].filter(Boolean).join(' '),
        salary: '',
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 6) : [],
        description: cleanHtmlToPlainText(item.description || ''),
        url: item.url || 'https://www.arbeitnow.com',
        publishedAt: item.created_at ? new Date(item.created_at * 1000) : null
      };

      if (matchesQuery(job, queries, excludeWords)) {
        results.push(job);
      }
      if (results.length >= 25) break;
    }

    return results;
  }
};
