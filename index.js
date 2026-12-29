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
    res.end(JSON.stringify({
      status: 'ok',
      startedAt,
      sources: SOURCES.length,
      health: sourceHealth
    }));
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

// Conversational input state per chatId: 'add_query' | 'add_exclude' | 'djinni_url' | 'custom_salary'
const pendingInput = new Map();

bot.setMyCommands([
  { command: 'start', description: '🚀 Главное меню и настройка' },
  { command: 'filters', description: '⚙️ Полные фильтры поиска вакансий' },
  { command: 'sources', description: '🌐 Выбрать источники (12 площадок)' },
  { command: 'search', description: '🔎 Быстро задать ключевые слова' },
  { command: 'check', description: '🔄 Проверить вакансии прямо сейчас' },
  { command: 'saved', description: '⭐ Избранные вакансии' },
  { command: 'status', description: '📊 Статус и диагностика источников' },
  { command: 'pause', description: '⏸ Поставить уведомления на паузу' },
  { command: 'resume', description: '▶️ Возобновить уведомления' }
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

function hasAnySearchCriteria(user) {
  return (user.queries && user.queries.length > 0) ||
    (user.categories && user.categories.length > 0) ||
    Boolean(user.djinniUrl);
}

async function sendMainMenu(chatId) {
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await editOrSend(chatId, null, f.formatDashboard(user, sourceHealth), f.buildMainMenuKeyboard(user));
}

async function applyQueryAndSearch(chatId, rawInput) {
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  const trimmed = (rawInput || '').trim();

  if (!trimmed) {
    return bot.sendMessage(
      chatId,
      `Пожалуйста, укажи ключевые слова или ссылку Djinni.\nПример: <code>React, Next.js, Frontend</code>`,
      { parse_mode: 'HTML' }
    );
  }

  const djinniNormalized = djinni.normalizeDjinniUrl(trimmed);
  if (djinniNormalized) {
    user.djinniUrl = djinniNormalized;
    try {
      const u = new URL(djinniNormalized);
      const kw = u.searchParams.get('all_keywords') || u.searchParams.get('keywords') || u.searchParams.get('primary_keyword');
      if (kw && user.queries.length === 0) {
        user.queries = parseKeywords(kw);
      }
    } catch {}
  } else {
    user.queries = parseKeywords(trimmed);
    user.djinniUrl = null;
  }

  user.active = true;
  user.seenJobIds = [];
  db.saveUser(user);

  const statusMsg = await bot.sendMessage(
    chatId,
    `⏳ Ищу свежие вакансии по запросу <b>${escapeHtml(user.queries.join(', ') || 'Djinni URL')}</b> по ${user.enabledSources.length} источникам...`,
    { parse_mode: 'HTML' }
  );

  try {
    const res = await checkUserAndNotify(bot, user, { maxToSend: 8, isInitial: true });
    const summary = res.totalFound > 0
      ? `✅ Готово! Найдено <b>${res.totalFound}</b> подходящих вакансий (ответили ${res.succeededSources}/${res.checkedSources} источников).\nОтправлено <b>${res.sentCount}</b> самых свежих. Новые будут приходить автоматически!`
      : `✅ Фильтр сохранён! Проверено ${res.succeededSources}/${res.checkedSources} источников, пока точных совпадений нет.\nПопробуй смягчить часть критериев в «⚙️ Фильтры» или просто жди — как только появится подходящая вакансия, я сразу пришлю её!`;

    await bot.editMessageText(summary, {
      chat_id: chatId,
      message_id: statusMsg.message_id,
      parse_mode: 'HTML'
    }).catch(() => bot.sendMessage(chatId, summary, { parse_mode: 'HTML' }));

    await sendMainMenu(chatId);
  } catch (err) {
    console.error(`Error running initial search for ${chatId}:`, err.message);
    await bot.sendMessage(
      chatId,
      `⚠️ Фильтр сохранён, но при первой проверке возникла ошибка: <code>${escapeHtml(err.message)}</code>`,
      { parse_mode: 'HTML' }
    );
  }
}

// ==================== COMMANDS ====================

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  pendingInput.delete(chatId);
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  const name = escapeHtml(msg.from.first_name || 'друг');

  if (!hasAnySearchCriteria(user)) {
    await bot.sendMessage(
      chatId,
      `Привет, <b>${name}</b>! 👋\n\n` +
      `Добро пожаловать в <b>JobRadar</b> — поиск свежих вакансий сразу по <b>${SOURCES.length} площадкам</b>:\n` +
      `🇺🇦 <b>Djinni, DOU, Happy Monday</b>\n` +
      `🌍 <b>Freehire.me, Remotive, RemoteOK, Himalayas, Jobicy, Arbeitnow, WeWorkRemotely, WorkingNomads, Jobspresso</b>\n\n` +
      `Нажми <b>«⚙️ Фильтры»</b>, чтобы настроить категорию, грейд, опыт, зарплату, английский и формат работы как на полноценном сайте поиска работы!`,
      {
        parse_mode: 'HTML',
        reply_markup: f.buildMainMenuKeyboard(user)
      }
    );
  } else {
    await sendMainMenu(chatId);
  }
});

bot.onText(/\/(?:search|set_filter)(?: (.+))?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const input = match[1];
  if (!input) {
    const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
    return editOrSend(chatId, null, f.formatKeywordsMenu(user), f.buildKeywordsKeyboard(user));
  }
  pendingInput.delete(chatId);
  await applyQueryAndSearch(chatId, input);
});

bot.onText(/\/sources/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await editOrSend(chatId, null, f.formatSourcesMenu(user), f.buildSourcesKeyboard(user));
});

bot.onText(/\/filters/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await editOrSend(chatId, null, f.formatFiltersMenu(user), f.buildFiltersKeyboard(user));
});

bot.onText(/\/check/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  if (!hasAnySearchCriteria(user)) {
    return bot.sendMessage(chatId, `Сначала выбери категорию или ключевые слова в «⚙️ Фильтры».`);
  }
  const waitMsg = await bot.sendMessage(chatId, `🔄 Проверяю ${user.enabledSources.length} источников по твоим фильтрам...`);
  try {
    const isFresh = user.seenJobIds.length === 0;
    const res = await checkUserAndNotify(bot, user, { maxToSend: isFresh ? 8 : 10, isInitial: isFresh });
    const text = res.sentCount > 0
      ? `✅ Найдено и отправлено <b>${res.sentCount}</b> вакансий (ответили ${res.succeededSources}/${res.checkedSources} источников).`
      : `✨ Новых вакансий по твоим критериям пока нет (подходит сейчас: ${res.totalFound}, проверено ${res.succeededSources}/${res.checkedSources} источников).`;
    await bot.editMessageText(text, {
      chat_id: chatId,
      message_id: waitMsg.message_id,
      parse_mode: 'HTML'
    }).catch(() => bot.sendMessage(chatId, text, { parse_mode: 'HTML' }));
  } catch (err) {
    await bot.sendMessage(chatId, `❌ Ошибка при проверке: <code>${escapeHtml(err.message)}</code>`, { parse_mode: 'HTML' });
  }
});

bot.onText(/\/saved/, async (msg) => {
  await sendSavedJobs(msg.chat.id);
});

bot.onText(/\/status/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await editOrSend(chatId, null, f.formatHealthReport(user, sourceHealth), {
    inline_keyboard: [[{ text: '⬅️ Главное меню', callback_data: 'menu:main' }]]
  });
});

bot.onText(/\/(?:pause|stop)/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  user.active = false;
  db.saveUser(user);
  await bot.sendMessage(chatId, `⏸ Уведомления поставлены на паузу. Настройки сохранены — вернуть можно командой /resume или в меню.`, {
    reply_markup: f.buildMainMenuKeyboard(user)
  });
});

bot.onText(/\/resume/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  user.active = true;
  db.saveUser(user);
  await bot.sendMessage(chatId, `▶️ Уведомления возобновлены!`, {
    reply_markup: f.buildMainMenuKeyboard(user)
  });
});

async function sendSavedJobs(chatId, editMsgId = null) {
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  let text;
  if (user.savedJobs.length === 0) {
    text = `⭐ <b>Избранное пусто</b>\n\nНажимай <b>«⭐ Сохранить»</b> под любой вакансией, чтобы добавить её сюда.`;
  } else {
    const items = user.savedJobs.slice(-15).reverse().map((j, i) => {
      const company = j.company ? ` — ${escapeHtml(j.company)}` : '';
      const salary = j.salary ? ` (${escapeHtml(j.salary)})` : '';
      return `${i + 1}. ${j.sourceEmoji || '📌'} <a href="${j.url}">${escapeHtml(j.title)}</a>${company}${salary}`;
    });
    text = `⭐ <b>Избранные вакансии (${user.savedJobs.length}):</b>\n\n${items.join('\n\n')}`;
  }

  const keyboard = {
    inline_keyboard: [
      ...(user.savedJobs.length > 0 ? [[{ text: '🗑 Очистить избранное', callback_data: 'saved:clear' }]] : []),
      [{ text: '⬅️ Назад в меню', callback_data: 'menu:main' }]
    ]
  };

  await editOrSend(chatId, editMsgId, text, keyboard);
}

// ==================== CALLBACK QUERIES (INLINE BUTTONS) ====================

bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const messageId = query.message.message_id;
  const data = query.data || '';
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);

  try {
    // --- Main menus ---
    if (data === 'menu:main') {
      pendingInput.delete(chatId);
      await editOrSend(chatId, messageId, f.formatDashboard(user, sourceHealth), f.buildMainMenuKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'menu:sources') {
      await editOrSend(chatId, messageId, f.formatSourcesMenu(user), f.buildSourcesKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'menu:filters') {
      pendingInput.delete(chatId);
      await editOrSend(chatId, messageId, f.formatFiltersMenu(user), f.buildFiltersKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'menu:saved') {
      await sendSavedJobs(chatId, messageId);
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'menu:health') {
      await editOrSend(chatId, messageId, f.formatHealthReport(user, sourceHealth), {
        inline_keyboard: [[{ text: '⬅️ Назад в меню', callback_data: 'menu:main' }]]
      });
      return bot.answerCallbackQuery(query.id);
    }

    // --- Filter sub-screens ---
    if (data === 'fmenu:categories') {
      await editOrSend(chatId, messageId, f.formatCategoriesMenu(user), f.buildCategoriesKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:keywords') {
      await editOrSend(chatId, messageId, f.formatKeywordsMenu(user), f.buildKeywordsKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:levels') {
      await editOrSend(chatId, messageId, f.formatLevelsMenu(user), f.buildLevelsKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:experience') {
      await editOrSend(chatId, messageId, f.formatExperienceMenu(user), f.buildExperienceKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:salary') {
      await editOrSend(chatId, messageId, f.formatSalaryMenu(user), f.buildSalaryKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:workmode') {
      await editOrSend(chatId, messageId, f.formatWorkModeMenu(user), f.buildWorkModeKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:regions') {
      await editOrSend(chatId, messageId, f.formatRegionsMenu(user), f.buildRegionsKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:english') {
      await editOrSend(chatId, messageId, f.formatEnglishMenu(user), f.buildEnglishKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:employment') {
      await editOrSend(chatId, messageId, f.formatEmploymentMenu(user), f.buildEmploymentKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:freshness') {
      await editOrSend(chatId, messageId, f.formatFreshnessMenu(user), f.buildFreshnessKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:lang') {
      await editOrSend(chatId, messageId, f.formatJobLanguageMenu(user), f.buildJobLanguageKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:exclude') {
      await editOrSend(chatId, messageId, f.formatExcludeMenu(user), f.buildExcludeKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'fmenu:djinni') {
      await editOrSend(chatId, messageId, f.formatDjinniFilterMenu(user), f.buildDjinniFilterKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }

    // --- Categories ---
    if (data.startsWith('cat:toggle:')) {
      const id = data.slice('cat:toggle:'.length);
      const list = user.categories || [];
      user.categories = list.includes(id) ? list.filter(x => x !== id) : [...list, id];
      user.seenJobIds = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatCategoriesMenu(user), f.buildCategoriesKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'cat:clear') {
      user.categories = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatCategoriesMenu(user), f.buildCategoriesKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Выбрана любая категория' });
    }

    // --- Keywords ---
    if (data.startsWith('kw:toggle:')) {
      const word = data.slice('kw:toggle:'.length);
      const existingIdx = user.queries.findIndex(q => q.toLowerCase() === word.toLowerCase());
      if (existingIdx >= 0) {
        user.queries.splice(existingIdx, 1);
      } else {
        user.queries.push(word);
        user.seenJobIds = [];
      }
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatKeywordsMenu(user), f.buildKeywordsKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: existingIdx >= 0 ? `Убрано: ${word}` : `Добавлено: ${word}` });
    }
    if (data.startsWith('kw:rm:')) {
      const idx = Number(data.slice('kw:rm:'.length));
      if (idx >= 0 && idx < user.queries.length) {
        const removed = user.queries.splice(idx, 1)[0];
        db.saveUser(user);
        await editOrSend(chatId, messageId, f.formatKeywordsMenu(user), f.buildKeywordsKeyboard(user));
        return bot.answerCallbackQuery(query.id, { text: `Убрано: ${removed}` });
      }
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'kw:clear') {
      user.queries = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatKeywordsMenu(user), f.buildKeywordsKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Ключевые слова очищены' });
    }

    // --- Levels ---
    if (data.startsWith('lvl:toggle:')) {
      const lvl = data.slice('lvl:toggle:'.length);
      const list = user.levels || [];
      user.levels = list.includes(lvl) ? list.filter(x => x !== lvl) : [...list, lvl];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatLevelsMenu(user), f.buildLevelsKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'lvl:clear') {
      user.levels = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatLevelsMenu(user), f.buildLevelsKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Любой грейд' });
    }

    // --- Experience ---
    if (data.startsWith('exp:set:')) {
      user.experience = data.slice('exp:set:'.length);
      user.seenJobIds = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatExperienceMenu(user), f.buildExperienceKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'exp:clear') {
      user.experience = null;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatExperienceMenu(user), f.buildExperienceKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Любой опыт' });
    }

    // --- Salary ---
    if (data.startsWith('sal:set:')) {
      const val = Number(data.slice('sal:set:'.length)) || 0;
      user.minSalary = val;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatSalaryMenu(user), f.buildSalaryKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: val > 0 ? `От $${val}/мес` : 'Любая зарплата' });
    }
    if (data === 'sal:toggle_only') {
      user.onlyWithSalary = !user.onlyWithSalary;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatSalaryMenu(user), f.buildSalaryKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: user.onlyWithSalary ? 'Скрываем без ЗП' : 'Показываем все' });
    }

    // --- Work mode ---
    if (data.startsWith('wm:toggle:')) {
      const mode = data.slice('wm:toggle:'.length);
      const list = user.workModes || [];
      user.workModes = list.includes(mode) ? list.filter(x => x !== mode) : [...list, mode];
      user.remoteOnly = user.workModes.length === 1 && user.workModes[0] === 'remote';
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatWorkModeMenu(user), f.buildWorkModeKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'wm:clear') {
      user.workModes = [];
      user.remoteOnly = false;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatWorkModeMenu(user), f.buildWorkModeKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Любой формат' });
    }

    // --- Regions ---
    if (data.startsWith('reg:toggle:')) {
      const reg = data.slice('reg:toggle:'.length);
      const list = user.regions || [];
      user.regions = list.includes(reg) ? list.filter(x => x !== reg) : [...list, reg];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatRegionsMenu(user), f.buildRegionsKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'reg:clear') {
      user.regions = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatRegionsMenu(user), f.buildRegionsKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Любой регион' });
    }

    // --- English level ---
    if (data.startsWith('eng:set:')) {
      user.englishLevel = data.slice('eng:set:'.length);
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatEnglishMenu(user), f.buildEnglishKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'eng:clear') {
      user.englishLevel = null;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatEnglishMenu(user), f.buildEnglishKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Любой уровень английского' });
    }

    // --- Employment types ---
    if (data.startsWith('emp:toggle:')) {
      const emp = data.slice('emp:toggle:'.length);
      const list = user.employmentTypes || [];
      user.employmentTypes = list.includes(emp) ? list.filter(x => x !== emp) : [...list, emp];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatEmploymentMenu(user), f.buildEmploymentKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'emp:clear') {
      user.employmentTypes = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatEmploymentMenu(user), f.buildEmploymentKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Любая занятость' });
    }

    // --- Freshness ---
    if (data.startsWith('age:set:')) {
      user.maxAgeDays = Number(data.slice('age:set:'.length)) || 0;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatFreshnessMenu(user), f.buildFreshnessKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }

    // --- Job language ---
    if (data.startsWith('lang:set:')) {
      user.jobLanguage = data.slice('lang:set:'.length) || 'any';
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatJobLanguageMenu(user), f.buildJobLanguageKeyboard(user));
      return bot.answerCallbackQuery(query.id);
    }

    // --- Exclude words ---
    if (data.startsWith('ex:toggle:')) {
      const word = data.slice('ex:toggle:'.length);
      const existingIdx = user.excludeWords.findIndex(w => w.toLowerCase() === word.toLowerCase());
      if (existingIdx >= 0) {
        user.excludeWords.splice(existingIdx, 1);
      } else {
        user.excludeWords.push(word);
      }
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatExcludeMenu(user), f.buildExcludeKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: existingIdx >= 0 ? `Убрано: ${word}` : `Скрываем: ${word}` });
    }
    if (data.startsWith('ex:rm:')) {
      const idx = Number(data.slice('ex:rm:'.length));
      if (idx >= 0 && idx < user.excludeWords.length) {
        const removed = user.excludeWords.splice(idx, 1)[0];
        db.saveUser(user);
        await editOrSend(chatId, messageId, f.formatExcludeMenu(user), f.buildExcludeKeyboard(user));
        return bot.answerCallbackQuery(query.id, { text: `Убрано: ${removed}` });
      }
      return bot.answerCallbackQuery(query.id);
    }
    if (data === 'ex:clear') {
      user.excludeWords = [];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatExcludeMenu(user), f.buildExcludeKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Минус-слова очищены' });
    }

    // --- Misc filter actions ---
    if (data === 'filter:toggle_title_only') {
      user.titleOnly = !user.titleOnly;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatFiltersMenu(user), f.buildFiltersKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: user.titleOnly ? 'Поиск только в заголовке' : 'Поиск везде' });
    }
    if (data === 'filter:clear_djinni') {
      user.djinniUrl = null;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatDjinniFilterMenu(user), f.buildDjinniFilterKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Ссылка Djinni сброшена' });
    }
    if (data === 'filter:reset_all') {
      user.categories = [];
      user.excludeWords = [];
      user.levels = [];
      user.experience = null;
      user.englishLevel = null;
      user.workModes = [];
      user.employmentTypes = [];
      user.regions = [];
      user.minSalary = 0;
      user.onlyWithSalary = false;
      user.maxAgeDays = 0;
      user.jobLanguage = 'any';
      user.remoteOnly = false;
      user.titleOnly = false;
      user.djinniUrl = null;
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatFiltersMenu(user), f.buildFiltersKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: 'Все фильтры сброшены (ключевые слова сохранены)' });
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
      const preset = data.slice('src:preset:'.length);
      if (preset === 'all') user.enabledSources = [...ALL_SOURCE_IDS];
      if (preset === 'ua') user.enabledSources = [...UA_SOURCE_IDS];
      if (preset === 'global') user.enabledSources = [...GLOBAL_SOURCE_IDS];
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatSourcesMenu(user), f.buildSourcesKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: `Выбрано источников: ${user.enabledSources.length}` });
    }

    // --- Actions ---
    if (data === 'action:pause' || data === 'action:resume') {
      user.active = data === 'action:resume';
      db.saveUser(user);
      await editOrSend(chatId, messageId, f.formatDashboard(user, sourceHealth), f.buildMainMenuKeyboard(user));
      return bot.answerCallbackQuery(query.id, { text: user.active ? '▶️ Возобновлено' : '⏸ На паузе' });
    }

    if (data === 'action:add_query') {
      pendingInput.set(chatId, 'add_query');
      await bot.answerCallbackQuery(query.id);
      return bot.sendMessage(
        chatId,
        `➕ Напиши одно или несколько ключевых слов через запятую — я <b>добавлю</b> их к текущим:\nНапример: <code>Vue, Angular, Three.js</code>`,
        { parse_mode: 'HTML' }
      );
    }

    if (data === 'action:add_exclude') {
      pendingInput.set(chatId, 'add_exclude');
      await bot.answerCallbackQuery(query.id);
      return bot.sendMessage(
        chatId,
        `🚫 Напиши минус-слова через запятую — я <b>добавлю</b> их к списку скрытых:\nНапример: <code>WordPress, Drupal, Intern</code>`,
        { parse_mode: 'HTML' }
      );
    }

    if (data === 'action:custom_salary') {
      pendingInput.set(chatId, 'custom_salary');
      await bot.answerCallbackQuery(query.id);
      return bot.sendMessage(
        chatId,
        `💰 Напиши минимальную зарплату в <b>USD в месяц</b> (только число, например: <code>2500</code>).\nЧтобы убрать ограничение, отправь <code>0</code>.`,
        { parse_mode: 'HTML' }
      );
    }

    if (data === 'action:set_djinni_url') {
      pendingInput.set(chatId, 'djinni_url');
      await bot.answerCallbackQuery(query.id);
      return bot.sendMessage(
        chatId,
        `🧞 Настрой нужные фильтры на <a href="https://djinni.co/jobs/">djinni.co/jobs/</a>, скопируй URL из браузера и отправь сюда:`,
        { parse_mode: 'HTML', disable_web_page_preview: true }
      );
    }

    if (data === 'action:check_now') {
      if (!hasAnySearchCriteria(user)) {
        return bot.answerCallbackQuery(query.id, { text: 'Сначала выбери категорию или ключевые слова!', show_alert: true });
      }
      await bot.answerCallbackQuery(query.id, { text: '🔄 Запускаю проверку...' });
      const waitMsg = await bot.sendMessage(chatId, `🔄 Проверяю ${user.enabledSources.length} источников по твоим критериям...`);
      const isFresh = user.seenJobIds.length === 0;
      const res = await checkUserAndNotify(bot, user, { maxToSend: isFresh ? 8 : 10, isInitial: isFresh });
      const text = res.sentCount > 0
        ? `✅ Найдено и отправлено <b>${res.sentCount}</b> подходящих вакансий (ответили ${res.succeededSources}/${res.checkedSources} источников).`
        : `✨ Новых вакансий по текущим критериям пока нет (всего подходит сейчас: ${res.totalFound}, проверено ${res.succeededSources}/${res.checkedSources} источников).`;
      await bot.editMessageText(text, {
        chat_id: chatId,
        message_id: waitMsg.message_id,
        parse_mode: 'HTML'
      }).catch(() => bot.sendMessage(chatId, text, { parse_mode: 'HTML' }));
      return;
    }

    // --- Saved jobs ---
    if (data.startsWith('save:')) {
      const shortKey = data.slice('save:'.length);
      const job = getJobByCallbackKey(shortKey);
      if (!job) {
        return bot.answerCallbackQuery(query.id, { text: 'Вакансия устарела в кэше' });
      }
      if (!user.savedJobs.some(s => s.id === job.id)) {
        user.savedJobs.push(job);
        db.saveUser(user);
        return bot.answerCallbackQuery(query.id, { text: '⭐ Сохранено в Избранное!' });
      }
      return bot.answerCallbackQuery(query.id, { text: 'Уже в Избранном ⭐' });
    }

    if (data === 'saved:clear') {
      user.savedJobs = [];
      db.saveUser(user);
      await sendSavedJobs(chatId, messageId);
      return bot.answerCallbackQuery(query.id, { text: 'Избранное очищено' });
    }

    await bot.answerCallbackQuery(query.id);
  } catch (err) {
    console.error('Callback error:', err.message);
    await bot.answerCallbackQuery(query.id, { text: 'Ошибка, попробуй ещё раз' }).catch(() => {});
  }
});

// ==================== FREE-TEXT MESSAGE HANDLER ====================

bot.on('message', async (msg) => {
  const text = msg.text;
  if (!text || text.startsWith('/')) return;

  const chatId = msg.chat.id;
  const mode = pendingInput.get(chatId);
  pendingInput.delete(chatId);

  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);

  if (mode === 'add_query') {
    const newWords = parseKeywords(text);
    const existingLower = new Set(user.queries.map(q => q.toLowerCase()));
    let added = 0;
    for (const w of newWords) {
      if (!existingLower.has(w.toLowerCase())) {
        user.queries.push(w);
        existingLower.add(w.toLowerCase());
        added++;
      }
    }
    if (added > 0) user.seenJobIds = [];
    db.saveUser(user);
    return editOrSend(chatId, null, f.formatKeywordsMenu(user), f.buildKeywordsKeyboard(user));
  }

  if (mode === 'add_exclude') {
    const newWords = parseKeywords(text);
    const existingLower = new Set(user.excludeWords.map(w => w.toLowerCase()));
    for (const w of newWords) {
      if (!existingLower.has(w.toLowerCase())) {
        user.excludeWords.push(w);
        existingLower.add(w.toLowerCase());
      }
    }
    db.saveUser(user);
    return editOrSend(chatId, null, f.formatExcludeMenu(user), f.buildExcludeKeyboard(user));
  }

  if (mode === 'custom_salary') {
    const num = parseInt(text.replace(/[^\d]/g, ''), 10);
    if (Number.isNaN(num) || num < 0 || num > 100000) {
      return bot.sendMessage(chatId, `❌ Укажи корректную сумму в USD/мес (например <code>2500</code> или <code>0</code>).`, { parse_mode: 'HTML' });
    }
    user.minSalary = num;
    db.saveUser(user);
    return editOrSend(chatId, null, f.formatSalaryMenu(user), f.buildSalaryKeyboard(user));
  }

  if (mode === 'djinni_url') {
    const normalized = djinni.normalizeDjinniUrl(text);
    if (!normalized) {
      return bot.sendMessage(
        chatId,
        `❌ Это не похоже на ссылку поиска Djinni (должна быть вида <code>https://djinni.co/jobs/?...</code>).`,
        { parse_mode: 'HTML' }
      );
    }
    user.djinniUrl = normalized;
    user.seenJobIds = [];
    db.saveUser(user);
    return editOrSend(chatId, null, f.formatDjinniFilterMenu(user), f.buildDjinniFilterKeyboard(user));
  }

  await applyQueryAndSearch(chatId, text);
});

// ==================== BACKGROUND POLLER ====================

setTimeout(() => pollAllUsers(bot), 15000);
setInterval(() => pollAllUsers(bot), pollIntervalMs);
console.log(`Background poller started (interval: ${Math.round(pollIntervalMs / 1000)}s)`);
