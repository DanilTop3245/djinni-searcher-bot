const { http, rssParser, withCache, cleanHtmlToPlainText, matchesQuery } = require('../utils');

module.exports = {
  id: 'weworkremotely',
  name: 'WeWorkRemotely',
  emoji: '💻',
  region: 'GLOBAL',
  description: 'Популярный зарубежный портал удалённой работы',

  async fetchJobs({ queries = [], excludeWords = [] }) {
    const rawItems = await withCache('wwr_feed', 180000, async () => {
      const res = await http.get('https://weworkremotely.com/remote-jobs.rss', {
        headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' }
      });
      const feed = await rssParser.parseString(res.data);
      return feed.items || [];
    });

    const results = [];
    for (const item of rawItems) {
      // WWR titles are usually "Company: Job Title"
      let rawTitle = (item.title || '').trim();
      let company = '';
      let title = rawTitle;
      const colonIdx = rawTitle.indexOf(':');
      if (colonIdx > 0 && colonIdx < 50) {
        company = rawTitle.slice(0, colonIdx).trim();
        title = rawTitle.slice(colonIdx + 1).trim();
      }

      const job = {
        id: `wwr:${item.guid || item.link}`,
        sourceId: 'weworkremotely',
        sourceName: 'WeWorkRemotely',
        sourceEmoji: '💻',
        title: title || 'Remote Job',
        company,
        location: item.region || 'Remote',
        salary: '',
        tags: item.categories ? item.categories.slice(0, 5) : [],
        description: cleanHtmlToPlainText(item.content || item.description || ''),
        url: item.link || 'https://weworkremotely.com',
        publishedAt: item.pubDate ? new Date(item.pubDate) : null
      };

      if (matchesQuery(job, queries, excludeWords)) {
        results.push(job);
      }
      if (results.length >= 25) break;
    }

    return results;
  }
};
