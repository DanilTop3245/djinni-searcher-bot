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
const {
  formatDashboard,
  buildMainMenuKeyboard,
  formatSourcesMenu,
  buildSourcesKeyboard,
  formatFiltersMenu,
  buildFiltersKeyboard,
  formatHealthReport
} = require('./src/formatter');
const {
  sourceHealth,
  checkUserAndNotify,
  pollAllUsers,
  getJobByCallbackKey
} = require('./src/poller');

const token = process.env.TELEGRAM_BOT_TOKEN;
const pollIntervalMs = parseInt(process.env.POLL_INTERVAL_MS, 10) || 180000; // Default 3 min
const port = process.env.PORT || 3000;

// Keep-alive & health HTTP server (for Render / Railway / Fly.io)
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

// Track conversational input state per chatId: 'query' | 'exclude' | 'djinni_url'
const pendingInput = new Map();

// Register clean Telegram slash menu
bot.setMyCommands([
  { command: 'start', description: '🚀 Главное меню и настройка' },
  { command: 'search', description: '🔎 Задать ключевые слова поиска' },
  { command: 'sources', description: '🌐 Выбрать источники (12 площадок)' },
  { command: 'filters', description: '⚙️ Фильтры (Remote, минус-слова, Djinni URL)' },
  { command: 'check', description: '🔄 Проверить вакансии прямо сейчас' },
  { command: 'saved', description: '⭐ Избранные вакансии' },
  { command: 'status', description: '📊 Статус и диагностика источников' },
  { command: 'pause', description: '⏸ Поставить уведомления на паузу' },
  { command: 'resume', description: '▶️ Возобновить уведомления' }
]).catch(err => console.warn('Could not set bot commands:', err.message));

console.log(`JobRadar Bot initialized with ${SOURCES.length} sources!`);

async function sendMainMenu(chatId) {
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await bot.sendMessage(chatId, formatDashboard(user, sourceHealth), {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: buildMainMenuKeyboard(user)
  });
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

  // Check if user pasted a Djinni URL directly
  const djinniNormalized = djinni.normalizeDjinniUrl(trimmed);
  if (djinniNormalized) {
    user.djinniUrl = djinniNormalized;
    // Also try to extract keyword for the other 11 sources if user has no queries yet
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
      ? `✅ Готово! Найдено <b>${res.totalFound}</b> вакансий (ответили ${res.succeededSources}/${res.checkedSources} источников).\nОтправлено <b>${res.sentCount}</b> самых свежих. Новые будут приходить автоматически!`
      : `✅ Фильтр сохранён! Проверено ${res.succeededSources}/${res.checkedSources} источников, пока точных совпадений нет.\nПопробуй более короткие ключевые слова (например <code>React</code> вместо длинной фразы) или просто жди — как только появится вакансия, я сразу пришлю её!`;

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

  if (user.queries.length === 0 && !user.djinniUrl) {
    await bot.sendMessage(
      chatId,
      `Привет, <b>${name}</b>! 👋\n\n` +
      `Добро пожаловать в <b>JobRadar</b> — агрегатор свежих вакансий сразу с <b>${SOURCES.length} площадок</b>:\n` +
      `🇺🇦 <b>Djinni, DOU, Happy Monday</b>\n` +
      `🌍 <b>Freehire.me, Remotive, RemoteOK, Himalayas, Jobicy, Arbeitnow, WeWorkRemotely, WorkingNomads, Jobspresso</b>\n\n` +
      `Нажми <b>«🔍 Задать запрос»</b> или просто напиши ключевые слова в чат (например: <code>React, TypeScript</code>).`,
      {
        parse_mode: 'HTML',
        reply_markup: buildMainMenuKeyboard(user)
      }
    );
  } else {
    await sendMainMenu(chatId);
  }
});

// Support both /search and legacy /set_filter
bot.onText(/\/(?:search|set_filter)(?: (.+))?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const input = match[1];
  if (!input) {
    pendingInput.set(chatId, 'query');
    return bot.sendMessage(
      chatId,
      `🔎 Напиши ключевые слова через запятую (например: <code>React, Next.js, Frontend</code>) или вставь ссылку поиска Djinni:`,
      { parse_mode: 'HTML' }
    );
  }
  pendingInput.delete(chatId);
  await applyQueryAndSearch(chatId, input);
});

bot.onText(/\/sources/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await bot.sendMessage(chatId, formatSourcesMenu(user), {
    parse_mode: 'HTML',
    reply_markup: buildSourcesKeyboard(user)
  });
});

bot.onText(/\/filters/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await bot.sendMessage(chatId, formatFiltersMenu(user), {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: buildFiltersKeyboard(user)
  });
});

bot.onText(/\/check/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  if (user.queries.length === 0 && !user.djinniUrl) {
    return bot.sendMessage(chatId, `Сначала задай поисковый запрос через /search или кнопку «🔍 Задать запрос».`);
  }
  const waitMsg = await bot.sendMessage(chatId, `🔄 Проверяю ${user.enabledSources.length} источников...`);
  try {
    const res = await checkUserAndNotify(bot, user, { maxToSend: 10, isInitial: false });
    const text = res.sentCount > 0
      ? `✅ Найдено и отправлено <b>${res.sentCount}</b> новых вакансий (ответили ${res.succeededSources}/${res.checkedSources} источников).`
      : `✨ Новых вакансий пока нет (всего актуальных по запросу: ${res.totalFound}, проверено ${res.succeededSources}/${res.checkedSources} источников).`;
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
  const chatId = msg.chat.id;
  await sendSavedJobs(chatId);
});

bot.onText(/\/status/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  await bot.sendMessage(chatId, formatHealthReport(user, sourceHealth), {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '⬅️ Главное меню', callback_data: 'menu:main' }]] }
  });
});

bot.onText(/\/(?:pause|stop)/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  user.active = false;
  db.saveUser(user);
  await bot.sendMessage(chatId, `⏸ Уведомления поставлены на паузу. Настройки сохранены — вернуть можно командой /resume или в меню.`, {
    reply_markup: buildMainMenuKeyboard(user)
  });
});

bot.onText(/\/resume/, async (msg) => {
  const chatId = msg.chat.id;
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);
  user.active = true;
  db.saveUser(user);
  await bot.sendMessage(chatId, `▶️ Уведомления возобновлены!`, {
    reply_markup: buildMainMenuKeyboard(user)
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

  if (editMsgId) {
    await bot.editMessageText(text, {
      chat_id: chatId,
      message_id: editMsgId,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: keyboard
    }).catch(() => {});
  } else {
    await bot.sendMessage(chatId, text, {
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: keyboard
    });
  }
}

// ==================== CALLBACK QUERIES (INLINE BUTTONS) ====================

bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const messageId = query.message.message_id;
  const data = query.data || '';
  const user = db.ensureUser(chatId, ALL_SOURCE_IDS);

  try {
    if (data === 'menu:main') {
      pendingInput.delete(chatId);
      await bot.editMessageText(formatDashboard(user, sourceHealth), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: buildMainMenuKeyboard(user)
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id);
    }

    if (data === 'menu:sources') {
      await bot.editMessageText(formatSourcesMenu(user), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        reply_markup: buildSourcesKeyboard(user)
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id);
    }

    if (data === 'menu:filters') {
      await bot.editMessageText(formatFiltersMenu(user), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: buildFiltersKeyboard(user)
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id);
    }

    if (data === 'menu:saved') {
      await sendSavedJobs(chatId, messageId);
      return bot.answerCallbackQuery(query.id);
    }

    if (data === 'menu:health') {
      await bot.editMessageText(formatHealthReport(user, sourceHealth), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '⬅️ Назад в меню', callback_data: 'menu:main' }]] }
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id);
    }

    if (data.startsWith('src:toggle:')) {
      const srcId = data.replace('src:toggle:', '');
      if (user.enabledSources.includes(srcId)) {
        user.enabledSources = user.enabledSources.filter(id => id !== srcId);
      } else {
        user.enabledSources.push(srcId);
      }
      db.saveUser(user);
      await bot.editMessageText(formatSourcesMenu(user), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        reply_markup: buildSourcesKeyboard(user)
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id);
    }

    if (data.startsWith('src:preset:')) {
      const preset = data.replace('src:preset:', '');
      if (preset === 'all') user.enabledSources = [...ALL_SOURCE_IDS];
      if (preset === 'ua') user.enabledSources = [...UA_SOURCE_IDS];
      if (preset === 'global') user.enabledSources = [...GLOBAL_SOURCE_IDS];
      db.saveUser(user);
      await bot.editMessageText(formatSourcesMenu(user), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        reply_markup: buildSourcesKeyboard(user)
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id, { text: `Выбрано источников: ${user.enabledSources.length}` });
    }

    if (data === 'filter:toggle_remote') {
      user.remoteOnly = !user.remoteOnly;
      db.saveUser(user);
      await bot.editMessageText(formatFiltersMenu(user), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: buildFiltersKeyboard(user)
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id, { text: user.remoteOnly ? 'Только Remote: ВКЛ' : 'Только Remote: ВЫКЛ' });
    }

    if (data === 'filter:clear_djinni') {
      user.djinniUrl = null;
      db.saveUser(user);
      await bot.editMessageText(formatFiltersMenu(user), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: buildFiltersKeyboard(user)
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id, { text: 'Ссылка Djinni сброшена' });
    }

    if (data === 'action:pause' || data === 'action:resume') {
      user.active = data === 'action:resume';
      db.saveUser(user);
      await bot.editMessageText(formatDashboard(user, sourceHealth), {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: buildMainMenuKeyboard(user)
      }).catch(() => {});
      return bot.answerCallbackQuery(query.id, { text: user.active ? '▶️ Возобновлено' : '⏸ На паузе' });
    }

    if (data === 'action:set_query') {
      pendingInput.set(chatId, 'query');
      await bot.answerCallbackQuery(query.id);
      return bot.sendMessage(
        chatId,
        `🔎 Отправь в чат ключевые слова через запятую:\nНапример: <code>React, Next.js, TypeScript</code>\n\nИли вставь готовую ссылку с фильтрами <b>Djinni.co</b>.`,
        { parse_mode: 'HTML' }
      );
    }

    if (data === 'action:set_exclude') {
      pendingInput.set(chatId, 'exclude');
      await bot.answerCallbackQuery(query.id);
      return bot.sendMessage(
        chatId,
        `🚫 Отправь минус-слова через запятую (вакансии с ними в заголовке/тегах будут скрыты).\nНапример: <code>Senior, Lead, PHP</code>\n\nЧтобы очистить, отправь <code>-</code>`,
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
      if (user.queries.length === 0 && !user.djinniUrl) {
        return bot.answerCallbackQuery(query.id, { text: 'Сначала задай поисковый запрос!', show_alert: true });
      }
      await bot.answerCallbackQuery(query.id, { text: '🔄 Запускаю проверку...' });
      const waitMsg = await bot.sendMessage(chatId, `🔄 Проверяю ${user.enabledSources.length} источников...`);
      const res = await checkUserAndNotify(bot, user, { maxToSend: 10, isInitial: false });
      const text = res.sentCount > 0
        ? `✅ Найдено и отправлено <b>${res.sentCount}</b> новых вакансий (ответили ${res.succeededSources}/${res.checkedSources} источников).`
        : `✨ Новых вакансий пока нет (всего найдено по запросу: ${res.totalFound}, проверено ${res.succeededSources}/${res.checkedSources} источников).`;
      await bot.editMessageText(text, {
        chat_id: chatId,
        message_id: waitMsg.message_id,
        parse_mode: 'HTML'
      }).catch(() => bot.sendMessage(chatId, text, { parse_mode: 'HTML' }));
      return;
    }

    if (data.startsWith('save:')) {
      const shortKey = data.replace('save:', '');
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

  if (mode === 'exclude') {
    user.excludeWords = text.trim() === '-' ? [] : parseKeywords(text);
    db.saveUser(user);
    await bot.sendMessage(
      chatId,
      user.excludeWords.length > 0
        ? `🚫 Минус-слова обновлены: <code>${escapeHtml(user.excludeWords.join(', '))}</code>`
        : `✅ Минус-слова очищены.`,
      { parse_mode: 'HTML' }
    );
    return sendMainMenu(chatId);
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
    db.saveUser(user);
    await bot.sendMessage(chatId, `✅ Ссылка Djinni сохранена!`);
    return sendMainMenu(chatId);
  }

  // Default or mode === 'query': treat plain text directly as new search query!
  await applyQueryAndSearch(chatId, text);
});

// ==================== BACKGROUND POLLER ====================

// Run first poll shortly after startup, then on interval
setTimeout(() => pollAllUsers(bot), 15000);
setInterval(() => pollAllUsers(bot), pollIntervalMs);
console.log(`Background poller started (interval: ${Math.round(pollIntervalMs / 1000)}s)`);
