const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'db.json');

function initDb() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify({ users: {} }, null, 2), 'utf8');
  }
}

function readDb() {
  initDb();
  try {
    const data = fs.readFileSync(DB_PATH, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error('Error reading database file, resetting database:', error.message);
    const defaultDb = { users: {} };
    fs.writeFileSync(DB_PATH, JSON.stringify(defaultDb, null, 2), 'utf8');
    return defaultDb;
  }
}

function writeDb(data) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
  } catch (error) {
    console.error('Error writing to database file:', error.message);
  }
}

const db = {
  getUsers() {
    const data = readDb();
    return Object.values(data.users);
  },

  getUser(chatId) {
    const data = readDb();
    return data.users[chatId] || null;
  },

  saveUser(user) {
    const data = readDb();
    if (!user.chatId) return;
    
    // Ensure seenJobIds is always an array and doesn't grow indefinitely.
    // Keep last 500 job IDs to prevent performance degradation over time
    // while ensuring we don't send duplicate notifications for recently seen jobs.
    let seenJobIds = user.seenJobIds || [];
    if (seenJobIds.length > 500) {
      seenJobIds = seenJobIds.slice(seenJobIds.length - 500);
    }

    data.users[user.chatId] = {
      chatId: user.chatId,
      searchUrl: user.searchUrl || null,
      seenJobIds: seenJobIds
    };
    writeDb(data);
  },

  deleteUser(chatId) {
    const data = readDb();
    if (data.users[chatId]) {
      delete data.users[chatId];
      writeDb(data);
      return true;
    }
    return false;
  }
};

module.exports = db;
