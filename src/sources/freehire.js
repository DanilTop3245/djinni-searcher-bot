const { http, cleanHtmlToPlainText, matchesQuery, formatSalary } = require('../utils');

module.exports = {
  id: 'freehire',
  name: 'Freehire.me',
  emoji: '🚀',
  region: 'GLOBAL',
  description: 'Прямые вакансии с ATS (Greenhouse, Lever, Ashby, Workday)',

  async fetchJobs({
    queries = [],
    categories = [],
    excludeWords = [],
    remoteOnly = false,
    workModes = [],
    levels = [],
    maxAgeDays = 0,
    minSalary = 0
  }) {
    const allJobs = [];
    const seen = new Set();
    const searchList = queries.length > 0 ? queries.slice(0, 3) : [''];

    const freehireCats = ['frontend', 'backend', 'devops', 'data', 'mobile', 'qa', 'design', 'fullstack'];
    const matchedCat = categories.find(c => freehireCats.includes(c));
    const modes = workModes.length > 0 ? workModes : (remoteOnly ? ['remote'] : []);

    for (const q of searchList) {
      const params = new URLSearchParams({ limit: '25' });
      if (q) params.set('q', q);
      if (modes.length === 1) {
        params.set('work_mode', modes[0] === 'office' ? 'onsite' : modes[0]);
      }
      if (matchedCat) params.set('category', matchedCat);
      if (levels.length === 1 && ['junior', 'middle', 'senior', 'lead'].includes(levels[0])) {
        params.set('seniority', levels[0]);
      }
      if (maxAgeDays > 0) params.set('posted_within_days', String(maxAgeDays));
      if (minSalary > 0) params.set('salary_min', String(minSalary * 12));

      const res = await http.get(`https://freehire.me/api/v1/jobs/search?${params.toString()}`, {
        headers: { Accept: 'application/json' }
      });

      const items = res.data?.data || [];
      for (const item of items) {
        const slug = item.public_slug || item.external_id || item.id;
        const id = `freehire:${slug}`;
        if (seen.has(id)) continue;

        const enrichment = item.enrichment || {};
        const salary = formatSalary(
          enrichment.salary_min || item.salary_min,
          enrichment.salary_max || item.salary_max,
          enrichment.salary_currency || item.salary_currency || 'USD',
          'yr'
        );

        const job = {
          id,
          sourceId: 'freehire',
          sourceName: 'Freehire.me',
          sourceEmoji: '🚀',
          title: item.title || 'Untitled',
          company: item.company || '',
          location: [item.location, item.work_mode ? `(${item.work_mode})` : ''].filter(Boolean).join(' '),
          salary,
          tags: Array.isArray(item.skills) ? item.skills.slice(0, 6) : [],
          description: cleanHtmlToPlainText(item.description || ''),
          url: item.apply_url || (item.public_slug ? `https://freehire.me/jobs/${item.public_slug}` : 'https://freehire.me'),
          publishedAt: item.published_at || item.created_at ? new Date(item.published_at || item.created_at) : null
        };

        if (matchesQuery(job, q ? [q] : [], excludeWords)) {
          seen.add(id);
          allJobs.push(job);
        }
      }
    }

    return allJobs.slice(0, 25);
  }
};
