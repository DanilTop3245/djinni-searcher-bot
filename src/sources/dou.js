const { http, rssParser, cleanHtmlToPlainText, matchesQuery } = require('../utils');

module.exports = {
  id: 'dou',
  name: 'DOU',
  emoji: '🇺🇦',
  region: 'UA',
  description: 'Вакансии украинского IT-сообщества DOU',

  async fetchJobs({ queries = [], excludeWords = [], remoteOnly = false, workModes = [], experience = null }) {
    const allJobs = [];
    const seen = new Set();
    const searchList = queries.length > 0 ? queries.slice(0, 3) : [''];
    const modes = workModes.length > 0 ? workModes : (remoteOnly ? ['remote'] : []);
    const douExpMap = { '0': '0-1', '1': '0-1', '2': '1-3', '3': '3-5', '5': '5plus' };

    for (const q of searchList) {
      const params = new URLSearchParams();
      if (q) params.set('search', q);
      if (modes.length === 1 && modes[0] === 'remote') params.set('remote', '1');
      if (experience !== null && douExpMap[String(experience)]) {
        params.set('exp', douExpMap[String(experience)]);
      }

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
