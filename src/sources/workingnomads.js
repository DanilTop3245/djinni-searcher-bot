const { http, withCache, cleanHtmlToPlainText, matchesQuery } = require('../utils');

module.exports = {
  id: 'workingnomads',
  name: 'WorkingNomads',
  emoji: '🧭',
  region: 'GLOBAL',
  description: 'Курируемые удалённые вакансии для digital-специалистов',

  async fetchJobs({ queries = [], excludeWords = [] }) {
    const rawItems = await withCache('workingnomads_feed', 180000, async () => {
      const res = await http.get('https://www.workingnomads.com/api/exposed_jobs/', {
        headers: { Accept: 'application/json' }
      });
      return Array.isArray(res.data) ? res.data : [];
    });

    const results = [];
    for (const item of rawItems) {
      const tags = typeof item.tags === 'string'
        ? item.tags.split(',').map(t => t.trim()).filter(Boolean).slice(0, 6)
        : [];

      const job = {
        id: `workingnomads:${item.url || `${item.company_name}-${item.title}`}`,
        sourceId: 'workingnomads',
        sourceName: 'WorkingNomads',
        sourceEmoji: '🧭',
        title: item.title || 'Remote Job',
        company: item.company_name || '',
        location: item.location || 'Remote',
        salary: '',
        tags,
        description: cleanHtmlToPlainText(item.description || ''),
        url: item.url || 'https://www.workingnomads.com/jobs',
        publishedAt: item.pub_date ? new Date(item.pub_date) : null
      };

      if (matchesQuery(job, queries, excludeWords)) {
        results.push(job);
      }
      if (results.length >= 25) break;
    }

    return results;
  }
};
