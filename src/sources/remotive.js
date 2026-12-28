const { http, cleanHtmlToPlainText, matchesQuery } = require('../utils');

module.exports = {
  id: 'remotive',
  name: 'Remotive',
  emoji: '🌍',
  region: 'GLOBAL',
  description: 'Проверенные удалённые tech-вакансии по всему миру',

  async fetchJobs({ queries = [], excludeWords = [] }) {
    const allJobs = [];
    const seen = new Set();
    const searchList = queries.length > 0 ? queries.slice(0, 3) : [''];

    for (const q of searchList) {
      const params = new URLSearchParams({ limit: '20' });
      if (q) params.set('search', q);

      const res = await http.get(`https://remotive.com/api/remote-jobs?${params.toString()}`, {
        headers: { Accept: 'application/json' }
      });

      const items = res.data?.jobs || [];
      for (const item of items) {
        const id = `remotive:${item.id}`;
        if (seen.has(id)) continue;

        const job = {
          id,
          sourceId: 'remotive',
          sourceName: 'Remotive',
          sourceEmoji: '🌍',
          title: item.title || 'Remote Job',
          company: item.company_name || '',
          location: item.candidate_required_location || 'Remote',
          salary: item.salary || '',
          tags: Array.isArray(item.tags) ? item.tags.slice(0, 6) : [],
          description: cleanHtmlToPlainText(item.description || ''),
          url: item.url || 'https://remotive.com',
          publishedAt: item.publication_date ? new Date(item.publication_date) : null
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
