require('dotenv').config();
const http = require('http');
const { TelegramBot } = require('node-telegram-bot-api');
const db = require('./src/db');
const {
  SOURCES,
  ALL_SOURCE_IDS,
  UA_SOURCE_IDS,
  GLOBAL_SOURCE_IDS,
  djinni
} = require('./src/sources');
const { parseKeywords, escapeHtml } = require('./src/utils');
const f = require('./src/formatter');
const {
  sourceHealth,
  checkUserAndNotify,
  pollAllUsers,
  getJobByCallbackKey
} = require('./src/poller');

const token = process.env.TELEGRAM_BOT_TOKEN;
const pollIntervalMs = parseInt(process.env.POLL_INTERVAL_MS, 10) || 180000;
const port = process.env.PORT || 3000;

const startedAt = new Date().toISOString();
http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', startedAt, sources: SOURCES.length, health: sourceHealth }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(`JobRadar Bot is alive! Active sources: ${SOURCES.length}`);
}).listen(port, () => {
  console.log(`Health server listening on port ${port}`);
});

if (!token) {
  console.error('CRITICAL ERROR: TELEGRAM_BOT_TOKEN is not set in .env file!');
  process.exit(1);
}

const bot = new TelegramBot(token, { polling: true });

bot.setMyCommands([
  { command: 'start', description: '🚀 Главное меню' },
  { command: 'setup', description: '✨ Настроить поиск за 5 кликов' },
  { command: 'check', description: '🔄 Найти вакансии сейчас' },
  { command: 'sources', description: '🌐 Площадки (12 сайтов)' },
  { command: 'saved', description: '⭐ Избранное' },
  { command: 'pause', description: '⏸ Пауза' }
]).catch(err => console.warn('Could not set bot commands:', err.message));

console.log(`JobRadar Bot initialized with ${SOURCES.length} sources!`);

async function editOrSend(chatId, messageId, text, reply_markup) {
  const opts = {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup
  };
  if (messageId) {
    try {
      await bot.editMessageText(text, { ...opts, chat_id: chatId, message_id: messageId });
      return;
    } catch {
      return;
    }
  }
  await bot.sendMessage(chatId, text, opts);
}

function hasCriteria(user) {
  return (user.queries && user.queries.length > 0) ||
    (user.categories && user.categories.length > 0) ||
    Boolean(user.djinniUrl);
}

async function runSearchNow(chatId, user, { isFresh = false } = {}) {
  const waitMsg = await bot.sendMessage(chatId, `⏳ Ищу подходящие вакансии по ${user.enabledSources.length} площадкам...`);
  try {
    const res = await checkUserAndNotify(bot, user, { maxToSend: isFresh ? 8 : 10, isInitial: isFresh });
    const text = res.sentCount > 0
      ? `✅ Готово! Отправил <b>${res.sentCount}</b> свежих вакансий (проверено ${res.succeededSources}/${res.checkedSources} площадок). Новые будут приходить сами!`
      : `✨ По текущим параметрам новых вакансий пока нет (всего подходит: ${res.totalFound}). Как только появятся новые — сразу пришлю!`;
    await bot.editMessageText(text, {
      chat_id: chatId,
      message_id: waitMsg.message_id,
      parse_mode: 'HTML'
    }).catch(() => bot.sendMessage(chatId, text, { parse_mode: 'HTML' }));
  } catch (err) {
    await bot.sendMessage(chatId, `❌ Ошибка проверки: <code>${escapeHtml(err.message)}</code>`, { parse_mode: 'HTML' });
  }
}

async function sendSavedJobs(chatId, editMsgId = null) {
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  let text;
  if (user.savedJobs.length === 0) {
    text = `⭐ <b>Избранное пусто</b>\n\nНажимай «⭐ Сохранить» под интересной вакансией.`;
  } else {
    const items = user.savedJobs.slice(-15).reverse().map((j, i) => {
      const company = j.company ? ` — ${escapeHtml(j.company)}` : '';
      const salary = j.salary ? ` (${escapeHtml(j.salary)})` : '';
      return `${i + 1}. ${j.sourceEmoji || '📌'} <a href="${j.url}">${escapeHtml(j.title)}</a>${company}${salary}`;
    });
    text = `⭐ <b>Избранное (${user.savedJobs.length}):</b>\n\n${items.join('\n\n')}`;
  }

  const keyboard = {
    inline_keyboard: [
      ...(user.savedJobs.length > 0 ? [[{ text: '🗑 Очистить', callback_data: 'saved:clear' }]] : []),
      [{ text: '⬅️ Главное меню', callback_data: 'menu:main' }]
    ]
  };
  await editOrSend(chatId, editMsgId, text, keyboard);
}

// ==================== COMMANDS ====================

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);

  if (!hasCriteria(user)) {
    // New user -> jump straight into Step 1 of the 5-tap wizard!
    return editOrSend(chatId, null, f.formatWizardStep1(user), f.buildWizardStep1Keyboard(user));
  }
  await editOrSend(chatId, null, f.formatDashboard(user), f.buildMainMenuKeyboard(user));
});

bot.onText(/\/(?:setup|filters)/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await editOrSend(chatId, null, f.formatWizardStep1(user), f.buildWizardStep1Keyboard(user));
});

bot.onText(/\/sources/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await editOrSend(chatId, null, f.formatSourcesMenu(user), f.buildSourcesKeyboard(user));
});

bot.onText(/\/check/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  if (!hasCriteria(user)) {
    return editOrSend(chatId, null, f.formatWizardStep1(user), f.buildWizardStep1Keyboard(user));
  }
  await runSearchNow(chatId, user, { isFresh: user.seenJobIds.length === 0 });
});

bot.onText(/\/saved/, async (msg) => {
  await sendSavedJobs(msg.chat.id);
});

bot.onText(/\/(?:pause|stop)/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  user.active = false;
  db.saveUser(user);
  await editOrSend(chatId, null, f.formatDashboard(user), f.buildMainMenuKeyboard(user));
});

bot.onText(/\/resume/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  user.active = true;
  db.saveUser(user);
  await editOrSend(chatId, null, f.formatDashboard(user), f.buildMainMenuKeyboard(user));
});

// ==================== INLINE CALLBACKS ====================

bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const messageId = query.message.message_id;
  const data = query.data || '';
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);

  try {
    // --- Main menu & simple screens ---
    if (data === 'menu:main') {
      await editOrSend(chatId, messageId, f.formatDashboard(user), f.buildMainMenuKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'menu:sources') {
      await editOrSend(chatId, messageId, f.formatSourcesMenu(user), f.buildSourcesKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'menu:saved') {
      await sendSavedJobs(chatId, messageId);
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'menu:more') {
      await editOrSend(chatId, messageId, f.formatMoreMenu(user), f.buildMoreKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'menu:health') {
      await editOrSend(chatId, messageId, f.formatHealthReport(user, sourceHealth), {
        inline_keyboard: [[{ text: '⬅️ Назад', callback_data: 'menu:more' }]]
      });
      return bot.answerCallbackQuery(query.id);
    }

    // --- 5-Step Guided Wizard ---
    if (data === 'wiz:1') {
      await editOrSend(chatId, messageId, f.formatWizardStep1(user), f.buildWizardStep1Keyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data.startsWith('wiz1:cat:')) {
      const id = data.slice('wiz1:cat:'.length);
      const list = user.categories || [];
      user.categories = list.includes(id) ? list.filter(x => x !== id) : [...list, id];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatWizardStep1(user), f.buildWizardStep1Keyboard(user));
      return bot.answerCallbackQuery(query.id);
    }

    if (data === 'wiz:2') {
      await editOrSend(chatId, messageId, f.formatWizardStep2(user), f.buildWizardStep2Keyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data.startsWith('wiz2:tag:')) {
      const tag = data.slice('wiz2:tag:'.length);
      const idx = user.queries.findIndex(q => q.toLowerCase() === tag.toLowerCase());
      if (idx >= 0) user.queries.splice(idx, 1);
      else user.queries.push(tag);
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatWizardStep2(user), f.buildWizardStep2Keyboard(user));
      return bot.answerCallbackQuery(query.id);
    }

    if (data === 'wiz:3') {
      await editOrSend(chatId, messageId, f.formatWizardStep3(), f.buildWizardStep3Keyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data.startsWith('wiz3:lvl:')) {
      const id = data.slice('wiz3:lvl:'.length);
      const preset = f.WIZARD_LEVEL_PRESETS.find(p => p.id === id);
      if (preset) {
        user.levels = [...preset.levels];
        user.experience = preset.experience;
        db.saveUser(user);
      }
      // Auto-advance to Step 4!
      await editOrSend(chatId, messageId, f.formatWizardStep4(), f.buildWizardStep4Keyboard());
      return bot.answerCallbackQuery(query.id);
    }

    if (data === 'wiz:4') {
      await editOrSend(chatId, messageId, f.formatWizardStep4(), f.buildWizardStep4Keyboard());
      return bot.answerCallbackQuery(query.id);
    }
    if (data.startsWith('wiz4:fmt:')) {
      const id = data.slice('wiz4:fmt:'.length);
      const preset = f.WIZARD_FORMAT_PRESETS.find(p => p.id === id);
      if (preset) {
        user.workModes = [...preset.workModes];
        user.regions = [...preset.regions];
        user.remoteOnly = user.workModes.length === 1 && user.workModes[0] === 'remote';
        db.saveUser(user);
      }
      // Auto-advance to Step 5!
      await editOrSend(chatId, messageId, f.formatWizardStep5(), f.buildWizardStep5Keyboard(user));
      return bot.answerCallbackQuery(query.id);
    }

    if (data.startsWith('wiz5:sal:')) {
      user.minSalary = Number(data.slice('wiz5:sal:'.length)) || 0;
      user.active = true;
      user.seenJobIds = [];
      db.saveUser(user);

      await editOrSend(chatId, messageId, f.formatDashboard(user), f.buildMainMenuKeyboard(user));
      await bot.answerCallbackQuery(query.id, { text: '✅ Настроено! Ищу вакансии...' });

      if (hasCriteria(user)) {
        await runSearchNow(chatId, user, { isFresh: true });
      }
      return;
    }

    // --- Optional "More" sub-screens ---
    if (data === 'more:english') {
      await editOrSend(chatId, messageId, `🗣 <b>Твой уровень английского:</b>`, f.buildEnglishKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data.startsWith('eng:set:') || data === 'eng:clear') {
      user.englishLevel = data === 'eng:clear' ? null : data.slice('eng:set:'.length);
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatMoreMenu(user), f.buildMoreKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Сохранено' });
    }

    if (data === 'more:age') {
      await editOrSend(chatId, messageId, `📆 <b>Показывать вакансии не старше:</b>`, f.buildAgeKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data.startsWith('age:set:')) {
      user.maxAgeDays = Number(data.slice('age:set:'.length)) || 0;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatMoreMenu(user), f.buildMoreKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Сохранено' });
    }

    if (data === 'more:exclude') {
      await editOrSend(chatId, messageId, `🚫 <b>Нажимай, что нужно скрывать:</b>`, f.buildExcludeKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data.startsWith('ex:toggle:')) {
      const w = data.slice('ex:toggle:'.length);
      const idx = user.excludeWords.findIndex(x => x.toLowerCase() === w.toLowerCase());
      if (idx >= 0) user.excludeWords.splice(idx, 1);
      else user.excludeWords.push(w);
      db.saveUser(user);
      await editOrSend(chatId, messageId, `🚫 <b>Нажимай, что нужно скрывать:</b>`, f.buildExcludeKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'ex:clear') {
      user.excludeWords = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatMoreMenu(user), f.buildMoreKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Очищено' });
    }

    if (data === 'more:toggle_only_sal') {
      user.onlyWithSalary = !user.onlyWithSalary;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatMoreMenu(user), f.buildMoreKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }

    if (data === 'more:reset') {
      user.categories = [];
      user.queries = [];
      user.levels = [];
      user.experience = null;
      user.englishLevel = null;
      user.workModes = [];
      user.regions = [];
      user.employmentTypes = [];
      user.excludeWords = [];
      user.minSalary = 0;
      user.onlyWithSalary = false;
      user.maxAgeDays = 0;
      user.jobLanguage = 'any';
      user.remoteOnly = false;
      user.titleOnly = false;
      user.djinniUrl = null;
      user.seenJobIds = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatDashboard(user), f.buildMainMenuKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Все настройки сброшены' });
    }

    // --- Sources ---
    if (data.startsWith('src:toggle:')) {
      const srcId = data.slice('src:toggle:'.length);
      if (user.enabledSources.includes(srcId)) {
        user.enabledSources = user.enabledSources.filter(id => id !== srcId);
      } else {
        user.enabledSources.push(srcId);
      }
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatSourcesMenu(user), f.buildSourcesKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data.startsWith('src:preset:')) {
      const p = data.slice('src:preset:'.length);
      if (p === 'all') user.enabledSources = [...ALL_SOURCE_IDS];
      if (p === 'ua') user.enabledSources = [...UA_SOURCE_IDS];
      if (p === 'global') user.enabledSources = [...GLOBAL_SOURCE_IDS];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatSourcesMenu(user), f.buildSourcesKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: `Выбрано: ${user.enabledSources.length}` });
    }

    // --- Actions ---
    if (data === 'action:pause' || data === 'action:resume') {
      user.active = data === 'action:resume';
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatDashboard(user), f.buildMainMenuKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: user.active ? '▶️ Включено' : '⏸ Пауза' });
    }

    if (data === 'action:check_now') {
      if (!hasCriteria(user)) {
        await editOrSend(chatId, messageId, f.formatWizardStep1(user), f.buildWizardStep1Keyboard(user));
        return bot.answerCallbackQuery(query.id, { text: 'Сначала выбери профессию!' });
      }
      await bot.answerCallbackQuery(query.id, { text: '🔄 Ищу...' });
      await runSearchNow(chatId, user, { isFresh: user.seenJobIds.length === 0 });
      return;
    }

    // --- Saved ---
    if (data.startsWith('save:')) {
      const job = getJobByCallbackKey(data.slice('save:'.length));
      if (!job) return bot.answerCallbackQuery(query.id, { text: 'Вакансия устарела' });
      if (!user.savedJobs.some(s => s.id === job.id)) {
        user.savedJobs.push(job);
        db.saveUser(user);
        return bot.answerCallbackQuery(query.id, { text: '⭐ Сохранено!' });
      }
      return bot.answerCallbackQuery(query.id, { text: 'Уже в Избранном ⭐' });
    }
    if (data === 'saved:clear') {
      user.savedJobs = [];
      db.saveUser(user);
      await sendSavedJobs(chatId, messageId);
      return bot.answerCallbackQuery(query.id, { text: 'Очищено' });
    }

    await bot.answerCallbackQuery(query.id);
  } catch (err) {
    console.error('Callback error:', err.message);
    await bot.answerCallbackQuery(query.id, { text: 'Ошибка, попробуй ещё раз' }).catch(() => {});
  }
});

// Optional fallback: if user pastes a Djinni URL or writes keywords directly, handle smoothly
bot.on('message', async (msg) => {
  const text = msg.text;
  if (!text || text.startsWith('/')) return;

  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  const djinniNormalized = djinni.normalizeDjinniUrl(text);

  if (djinniNormalized) {
    user.djinniUrl = djinniNormalized;
  } else {
    user.queries = parseKeywords(text);
  }
  user.active = true;
  user.seenJobIds = [];
  db.saveUser(user);

  await editOrSend(chatId, null, f.formatDashboard(user), f.buildMainMenuKeyboard(user));
  await runSearchNow(chatId, user, { isFresh: true });
});

// ==================== BACKGROUND POLLER ====================

setTimeout(() => pollAllUsers(bot), 15000);
setInterval(() => pollAllUsers(bot), pollIntervalMs);
console.log(`Background poller started (interval: ${Math.round(pollIntervalMs / 1000)}s)`);
