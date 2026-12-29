const { SOURCES, ALL_SOURCE_IDS, getSource } = require('./sources');
const { normalizeFingerprint, matchesUserFilters, sleep } = require('./utils');
const { formatJobCard, buildJobKeyboard } = require('./formatter');
const db = require('./db');

// Short in-memory map for "Save to favorites" inline button callbacks (callback_data max 64 bytes)
const jobCallbackStore = new Map();
let callbackCounter = 1;

function registerJobForCallback(job) {
  const key = String(callbackCounter++);
  jobCallbackStore.set(key, {
    id: job.id,
    title: job.title,
    company: job.company,
    sourceName: job.sourceName,
    sourceEmoji: job.sourceEmoji,
    salary: job.salary,
    url: job.url
  });
  // Keep memory bounded
  if (jobCallbackStore.size > 2000) {
    const firstKey = jobCallbackStore.keys().next().value;
    jobCallbackStore.delete(firstKey);
  }
  return key;
}

function getJobByCallbackKey(key) {
  return jobCallbackStore.get(String(key)) || null;
}

// Per-source telemetry for /status and health dashboard
const sourceHealth = {};

async function fetchJobsForUser(user) {
  const sourceIds = (user.enabledSources || ALL_SOURCE_IDS).filter(id => getSource(id));
  const options = {
    queries: user.queries || [],
    categories: user.categories || [],
    excludeWords: user.excludeWords || [],
    levels: user.levels || [],
    experience: user.experience ?? null,
    englishLevel: user.englishLevel || null,
    workModes: user.workModes || [],
    employmentTypes: user.employmentTypes || [],
    regions: user.regions || [],
    minSalary: Number(user.minSalary) || 0,
    onlyWithSalary: Boolean(user.onlyWithSalary),
    maxAgeDays: Number(user.maxAgeDays) || 0,
    jobLanguage: user.jobLanguage || 'any',
    djinniUrl: user.djinniUrl || null,
    remoteOnly: Boolean(user.remoteOnly)
  };

  const results = await Promise.allSettled(
    sourceIds.map(async (id) => {
      const src = getSource(id);
      const started = Date.now();
      try {
        const jobs = await src.fetchJobs(options);
        sourceHealth[id] = {
          ok: true,
          count: jobs.length,
          ms: Date.now() - started,
          checkedAt: new Date().toISOString(),
          error: null
        };
        return { id, jobs };
      } catch (err) {
        sourceHealth[id] = {
          ok: false,
          count: 0,
          ms: Date.now() - started,
          checkedAt: new Date().toISOString(),
          error: err.message
        };
        throw err;
      }
    })
  );

  const allJobs = [];
  const seenFingerprints = new Set();
  const seenIds = new Set();

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const job of res.value.jobs) {
      if (seenIds.has(job.id)) continue;
      if (!matchesUserFilters(job, user)) continue;
      const fp = normalizeFingerprint(job);
      if (fp && seenFingerprints.has(fp)) continue;
      seenIds.add(job.id);
      if (fp) seenFingerprints.add(fp);
      allJobs.push(job);
    }
  }

  // Sort newest first when dates exist, otherwise keep source interleaving
  allJobs.sort((a, b) => {
    const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    return tb - ta;
  });

  return {
    jobs: allJobs,
    checkedSources: sourceIds.length,
    succeededSources: results.filter(r => r.status === 'fulfilled').length
  };
}

async function sendJobMessage(bot, chatId, job) {
  const shortId = registerJobForCallback(job);
  const text = formatJobCard(job);
  const reply_markup = buildJobKeyboard(job, shortId);

  try {
    await bot.sendMessage(chatId, text, {
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup
    });
    return true;
  } catch (err) {
    const status = err?.response?.statusCode;
    // Handle Telegram 429 rate limit
    if (status === 429) {
      const retryAfter = err?.response?.body?.parameters?.retry_after || 3;
      await sleep((retryAfter + 1) * 1000);
      await bot.sendMessage(chatId, text, {
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup
      });
      return true;
    }
    // User blocked the bot
    if (status === 403) {
      console.warn(`User ${chatId} blocked the bot; pausing their subscription.`);
      const u = db.getUser(chatId, ALL_SOURCE_IDS);
      if (u) {
        u.active = false;
        db.saveUser(u);
      }
      return false;
    }
    throw err;
  }
}

let isPolling = false;

async function checkUserAndNotify(bot, user, { maxToSend = 15, isInitial = false } = {}) {
  const { jobs, checkedSources, succeededSources } = await fetchJobsForUser(user);
  const seenSet = new Set(user.seenJobIds || []);
  const newJobs = jobs.filter(j => !seenSet.has(j.id));

  let sentCount = 0;

  if (isInitial) {
    // On initial setup, mark all fetched jobs as seen, and send up to `maxToSend` freshest
    const toSend = jobs.slice(0, maxToSend).reverse();
    for (const j of jobs) {
      if (!seenSet.has(j.id)) {
        seenSet.add(j.id);
        user.seenJobIds.push(j.id);
      }
    }
    for (const job of toSend) {
      const ok = await sendJobMessage(bot, user.chatId, job);
      if (!ok) break;
      sentCount++;
      await sleep(350);
    }
  } else if (newJobs.length > 0) {
    // Cap burst per poll so user doesn't get flooded by 80 messages at once
    const toSend = newJobs.slice(0, maxToSend).reverse();
    for (const job of toSend) {
      const ok = await sendJobMessage(bot, user.chatId, job);
      if (!ok) break;
      sentCount++;
      await sleep(350);
    }
    // Mark all found new jobs as seen
    for (const j of newJobs) {
      if (!seenSet.has(j.id)) {
        seenSet.add(j.id);
        user.seenJobIds.push(j.id);
      }
    }
  }

  user.stats = {
    totalSent: (user.stats?.totalSent || 0) + sentCount,
    lastCheckedAt: new Date().toISOString(),
    lastFoundCount: jobs.length
  };
  db.saveUser(user);

  return {
    totalFound: jobs.length,
    newCount: newJobs.length,
    sentCount,
    checkedSources,
    succeededSources
  };
}

async function pollAllUsers(bot) {
  if (isPolling) {
    console.log('[Poller] Previous poll cycle still running, skipping tick.');
    return;
  }

  isPolling = true;
  try {
    const users = db.getUsers(ALL_SOURCE_IDS).filter(
      u => u.active && (u.queries.length > 0 || (u.categories && u.categories.length > 0) || u.djinniUrl)
    );
    if (users.length === 0) return;

    console.log(`[${new Date().toISOString()}] Polling ${SOURCES.length} sources for ${users.length} active user(s)...`);

    for (const user of users) {
      try {
        const res = await checkUserAndNotify(bot, user, { maxToSend: 12, isInitial: false });
        if (res.sentCount > 0) {
          console.log(`[Poller] Sent ${res.sentCount} new job(s) to user ${user.chatId} (checked ${res.succeededSources}/${res.checkedSources} sources)`);
        }
      } catch (err) {
        console.error(`[Poller] Error checking user ${user.chatId}:`, err.message);
      }
    }
  } finally {
    isPolling = false;
  }
}

module.exports = {
  sourceHealth,
  fetchJobsForUser,
  checkUserAndNotify,
  pollAllUsers,
  getJobByCallbackKey
};
