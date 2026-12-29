const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'db.json');
const MAX_SEEN_IDS = 3000;
const MAX_SAVED_JOBS = 50;

function initDb() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify({ users: {} }, null, 2), 'utf8');
  }
}

function readDb() {
  initDb();
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.users) {
      return { users: {} };
    }
    return parsed;
  } catch (error) {
    console.error('Error reading db.json, resetting:', error.message);
    const defaultDb = { users: {} };
    fs.writeFileSync(DB_PATH, JSON.stringify(defaultDb, null, 2), 'utf8');
    return defaultDb;
  }
}

function writeDb(data) {
  try {
    const tmpPath = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch (error) {
    console.error('Error writing db.json:', error.message);
  }
}

function extractKeywordFromOldUrl(searchUrl) {
  if (!searchUrl) return null;
  try {
    const u = new URL(searchUrl);
    return (
      u.searchParams.get('all_keywords') ||
      u.searchParams.get('keywords') ||
      u.searchParams.get('primary_keyword') ||
      null
    );
  } catch {
    return null;
  }
}

function normalizeUser(raw, defaultSourceIds = []) {
  if (!raw) return null;

  // Migrate legacy schema { chatId, searchUrl, seenJobIds }
  let queries = Array.isArray(raw.queries) ? raw.queries : [];
  let djinniUrl = raw.djinniUrl || null;
  if (!queries.length && raw.searchUrl) {
    const extracted = extractKeywordFromOldUrl(raw.searchUrl);
    if (extracted) queries = [extracted];
    if (raw.searchUrl.includes('djinni.co')) {
      djinniUrl = raw.searchUrl.replace('/jobs/rss/', '/jobs/');
    }
  }

  let seenJobIds = Array.isArray(raw.seenJobIds) ? raw.seenJobIds : [];
  if (seenJobIds.length > MAX_SEEN_IDS) {
    seenJobIds = seenJobIds.slice(seenJobIds.length - MAX_SEEN_IDS);
  }

  let savedJobs = Array.isArray(raw.savedJobs) ? raw.savedJobs : [];
  if (savedJobs.length > MAX_SAVED_JOBS) {
    savedJobs = savedJobs.slice(savedJobs.length - MAX_SAVED_JOBS);
  }

  // Migrate legacy remoteOnly boolean -> workModes array if workModes not set
  let workModes = Array.isArray(raw.workModes) ? raw.workModes : [];
  if (workModes.length === 0 && raw.remoteOnly) {
    workModes = ['remote'];
  }

  return {
    chatId: raw.chatId,
    queries,
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    excludeWords: Array.isArray(raw.excludeWords) ? raw.excludeWords : [],
    levels: Array.isArray(raw.levels) ? raw.levels : [],
    experience: raw.experience || null, // null | '0' | '1' | '2' | '3' | '5'
    englishLevel: raw.englishLevel || null, // null | 'none' | 'a2' | 'b1' | 'b2' | 'c1'
    workModes, // [] | subset of ['remote', 'hybrid', 'office']
    employmentTypes: Array.isArray(raw.employmentTypes) ? raw.employmentTypes : [], // ['full_time', 'part_time', 'contract', 'internship']
    regions: Array.isArray(raw.regions) ? raw.regions : [],
    minSalary: Number(raw.minSalary) || 0,
    onlyWithSalary: Boolean(raw.onlyWithSalary),
    maxAgeDays: Number(raw.maxAgeDays) || 0, // 0 = any, 1, 3, 7, 14
    jobLanguage: raw.jobLanguage || 'any', // 'any' | 'ua_ru' | 'en'
    titleOnly: Boolean(raw.titleOnly),
    djinniUrl,
    enabledSources: Array.isArray(raw.enabledSources)
      ? raw.enabledSources
      : [...defaultSourceIds],
    remoteOnly: workModes.length === 1 && workModes[0] === 'remote',
    active: raw.active !== undefined ? Boolean(raw.active) : true,
    seenJobIds,
    savedJobs,
    stats: {
      totalSent: raw.stats?.totalSent || 0,
      lastCheckedAt: raw.stats?.lastCheckedAt || null,
      lastFoundCount: raw.stats?.lastFoundCount || 0
    }
  };
}

const db = {
  getUsers(defaultSourceIds = []) {
    const data = readDb();
    return Object.values(data.users).map(u => normalizeUser(u, defaultSourceIds));
  },

  getUser(chatId, defaultSourceIds = []) {
    const data = readDb();
    const raw = data.users[String(chatId)];
    return raw ? normalizeUser(raw, defaultSourceIds) : null;
  },

  ensureUser(chatId, defaultSourceIds = []) {
    let user = this.getUser(chatId, defaultSourceIds);
    if (!user) {
      user = normalizeUser({ chatId, active: true }, defaultSourceIds);
      this.saveUser(user);
    }
    return user;
  },

  saveUser(user) {
    if (!user || !user.chatId) return;
    const data = readDb();
    const normalized = normalizeUser(user, user.enabledSources || []);
    data.users[String(user.chatId)] = normalized;
    writeDb(data);
    return normalized;
  },

  deleteUser(chatId) {
    const data = readDb();
    const key = String(chatId);
    if (data.users[key]) {
      delete data.users[key];
      writeDb(data);
      return true;
    }
    return false;
  }
};

module.exports = db;
