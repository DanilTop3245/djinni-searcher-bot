const { http, rssParser, cleanHtmlToPlainText, matchesQuery } = require('../utils');

module.exports = {
  id: 'dou',
  name: 'DOU',
  emoji: '🇺🇦',
  region: 'UA',
  description: 'Вакансии украинского IT-сообщества DOU',

  async fetchJobs({ queries = [], excludeWords = [], remoteOnly = false }) {
    const allJobs = [];
    const seen = new Set();
    const searchList = queries.length > 0 ? queries.slice(0, 3) : [''];

    for (const q of searchList) {
      const params = new URLSearchParams();
      if (q) params.set('search', q);
      if (remoteOnly) params.set('remote', '1');

      const qs = params.toString();
      const url = `https://jobs.dou.ua/vacancies/feeds/${qs ? '?' + qs : ''}`;
      const res = await http.get(url, {
        headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' }
      });

      const feed = await rssParser.parseString(res.data);
      for (const item of feed.items || []) {
        const link = (item.link || '').split('?')[0];
        const id = `dou:${item.guid || link}`;
        if (seen.has(id)) continue;

        // DOU title format is often "Role в Company, City, віддалено"
        let title = (item.title || 'Вакансия DOU').trim();
        let company = '';
        let location = '';
        const match = title.match(/^(.+?)\s+в\s+([^,]+)(?:,\s*(.+))?$/i);
        if (match) {
          title = match[1].trim();
          company = match[2].trim();
          location = (match[3] || '').trim();
        }

        const job = {
          id,
          sourceId: 'dou',
          sourceName: 'DOU',
          sourceEmoji: '🇺🇦',
          title,
          company,
          location,
          salary: '',
          tags: [],
          description: cleanHtmlToPlainText(item.content || item.description || ''),
          url: link || 'https://jobs.dou.ua/vacancies/',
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
