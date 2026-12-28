const { http, cleanHtmlToPlainText, matchesQuery, formatSalary } = require('../utils');

module.exports = {
  id: 'jobicy',
  name: 'Jobicy',
  emoji: '💼',
  region: 'GLOBAL',
  description: 'Свежие удалённые вакансии за последние 7 дней с зарплатами',

  async fetchJobs({ queries = [], excludeWords = [] }) {
    const allJobs = [];
    const seen = new Set();
    const searchList = queries.length > 0 ? queries.slice(0, 3) : [''];

    for (const q of searchList) {
      const params = new URLSearchParams({ count: '25' });
      if (q) params.set('tag', q);

      let items = [];
      try {
        const res = await http.get(`https://jobicy.com/api/jobs?${params.toString()}`, {
          headers: { Accept: 'application/json' }
        });
        items = res.data?.jobs || [];
      } catch {
        items = [];
      }

      for (const item of items) {
        const id = `jobicy:${item.id || item.url}`;
        if (seen.has(id)) continue;

        const salary = formatSalary(
          item.annualSalaryMin || item.salaryMin,
          item.annualSalaryMax || item.salaryMax,
          item.salaryCurrency || 'USD',
          'yr'
        );

        const job = {
          id,
          sourceId: 'jobicy',
          sourceName: 'Jobicy',
          sourceEmoji: '💼',
          title: cleanHtmlToPlainText(item.jobTitle || 'Remote Job'),
          company: cleanHtmlToPlainText(item.companyName || ''),
          location: item.jobGeo || 'Remote',
          salary,
          tags: Array.isArray(item.jobIndustry) ? item.jobIndustry.slice(0, 4) : [],
          description: cleanHtmlToPlainText(item.jobExcerpt || item.jobDescription || ''),
          url: item.url || 'https://jobicy.com',
          publishedAt: item.pubDate ? new Date(item.pubDate) : null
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
