const { http, rssParser, withCache, cleanHtmlToPlainText, matchesQuery } = require('../utils');

module.exports = {
  id: 'jobspresso',
  name: 'Jobspresso',
  emoji: '☕',
  region: 'GLOBAL',
  description: 'Отобранные удалённые вакансии в IT, маркетинге и дизайне',

  async fetchJobs({ queries = [], excludeWords = [] }) {
    const rawItems = await withCache('jobspresso_feed', 180000, async () => {
      const res = await http.get('https://jobspresso.co/feed/?post_type=job_listing', {
        headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' }
      });
      const feed = await rssParser.parseString(res.data);
      return feed.items || [];
    });

    const results = [];
    for (const item of rawItems) {
      const job = {
        id: `jobspresso:${item.guid || item.link}`,
        sourceId: 'jobspresso',
        sourceName: 'Jobspresso',
        sourceEmoji: '☕',
        title: cleanHtmlToPlainText(item.title || 'Remote Job'),
        company: cleanHtmlToPlainText(item.creator || '').replace(/\s+/g, ' '),
        location: 'Remote',
        salary: '',
        tags: Array.isArray(item.categories) ? item.categories.slice(0, 5) : [],
        description: cleanHtmlToPlainText(item['content:encoded'] || item.content || item.description || ''),
        url: item.link || 'https://jobspresso.co',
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
