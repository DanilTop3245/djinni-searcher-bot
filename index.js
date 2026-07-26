require('dotenv').config();
const { TelegramBot } = require('node-telegram-bot-api');
const Parser = require('rss-parser');
const axios = require('axios');
const db = require('./db');

const token = process.env.TELEGRAM_BOT_TOKEN;
const pollIntervalMs = parseInt(process.env.POLL_INTERVAL_MS, 10) || 60000;

const http = require('http');
const port = process.env.PORT || 3000;

http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.write('DjinniBot is alive!');
  res.end();
}).listen(port, () => {
  console.log(`Web server is running on port ${port}`);
});


if (!token) {
  console.error('CRITICAL ERROR: TELEGRAM_BOT_TOKEN is not set in .env file!');
  process.exit(1);
}

// Initialize the Telegram Bot
const bot = new TelegramBot(token, { polling: true });
const parser = new Parser();

console.log('Djinni Job Bot has been initialized successfully!');

// Utility: Normalize and convert standard Djinni search URL to RSS Feed URL
function normalizeToRssUrl(input) {
  let url = input.trim();
  
  // If the input doesn't start with http/https, check if it looks like a URL or just keywords
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    if (url.includes('djinni.co')) {
      url = 'https://' + url;
    } else {
      // Treat as keyword search
      return `https://djinni.co/jobs/rss/?primary_keyword=${encodeURIComponent(url)}`;
    }
  }

  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes('djinni.co')) {
      return null;
    }
    
    // Convert "/jobs" or "/jobs/" to "/jobs/rss/"
    const pathname = parsed.pathname;
    if (pathname === '/jobs' || pathname === '/jobs/') {
      parsed.pathname = '/jobs/rss/';
    } else if (pathname !== '/jobs/rss' && pathname !== '/jobs/rss/') {
      // If it's another page but on djinni, let's keep it if it is a feed, otherwise fail
      if (!pathname.includes('/jobs/rss')) {
        return null;
      }
    }
    
    return parsed.toString();
  } catch (error) {
    return null;
  }
}

// Utility: Clean HTML tags and parse entities to plain text
function cleanHtmlToPlainText(html) {
  if (!html) return '';
  
  let text = html.replace(/<!--[\s\S]*?-->/g, ''); // Remove comments
  
  // Format line breaks and list bullets
  text = text
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<\/li>/gi, '\n');
    
  // Strip all other HTML tags
  text = text.replace(/<[^>]+>/g, '');
  
  // Decode HTML entities
  text = text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&middot;/g, '•')
    .replace(/&bull;/g, '•');
    
  return text.trim();
}

// Utility: Escape HTML special characters to satisfy Telegram HTML parse mode
function escapeHtml(text) {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Utility: Format job RSS item to Telegram message
function formatJobMessage(item) {
  const safeTitle = escapeHtml(item.title || 'Без названия');
  
  // Djinni RSS items have description/summary inside item.content or item.description
  const descriptionHtml = item.content || item.description || '';
  const plainDescription = cleanHtmlToPlainText(descriptionHtml);
  
  // Limit description length to avoid hitting Telegram message size limits and keep it readable
  const truncatedDesc = plainDescription.length > 500 
    ? plainDescription.substring(0, 497) + '...' 
    : plainDescription;
    
  const safeDesc = escapeHtml(truncatedDesc);
  const jobLink = item.link || 'https://djinni.co/jobs/';

  return `🔥 <b>Новая вакансия на Djinni!</b>\n\n` +
         `📌 <b>${safeTitle}</b>\n\n` +
         `${safeDesc ? safeDesc + '\n\n' : ''}` +
         `🔗 <a href="${jobLink}">Откликнуться на вакансию</a>`;
}

// Fetch Djinni jobs RSS feed with browser headers to avoid Cloudflare/WAF block
async function fetchDjinniJobs(feedUrl) {
  const response = await axios.get(feedUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'application/rss+xml, application/xml, text/xml, */*',
      'Accept-Language': 'ru-RU,ru;q=0.9,uk-UA;q=0.8,uk;q=0.7,en-US;q=0.6,en;q=0.5'
    },
    timeout: 15000
  });
  
  const feed = await parser.parseString(response.data);
  return feed.items || [];
}

// Command: /start
bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.first_name || 'друг';
  
  const welcomeText = 
    `Привет, ${username}! 👋\n\n` +
    `Я помогу тебе первым узнавать о новых вакансиях на <b>Djinni.co</b>.\n\n` +
    `<b>Как начать:</b>\n` +
    `1. Перейди на сайт <a href="https://djinni.co/jobs/">Djinni Jobs</a>.\n` +
    `2. Настрой нужные фильтры (язык, опыт, локация, зарплата и т.д.).\n` +
    `3. Скопируй ссылку из адресной строки браузера.\n` +
    `4. Отправь мне команду:\n` +
    `<code>/set_filter скопированная_ссылка</code>\n` +
    `Или просто укажи ключевые слова:\n` +
    `<code>/set_filter Node.js</code>\n\n` +
    `<b>Дополнительные команды:</b>\n` +
    `/status - проверить текущий фильтр\n` +
    `/stop - приостановить уведомления`;
    
  bot.sendMessage(chatId, welcomeText, { parse_mode: 'HTML', disable_web_page_preview: true });
});

// Command: /set_filter
bot.onText(/\/set_filter(?: (.+))?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const input = match[1];
  
  if (!input) {
    return bot.sendMessage(
      chatId, 
      `Пожалуйста, укажите ссылку или ключевое слово.\nПример: <code>/set_filter Node.js</code>`, 
      { parse_mode: 'HTML' }
    );
  }
  
  const feedUrl = normalizeToRssUrl(input);
  if (!feedUrl) {
    return bot.sendMessage(
      chatId, 
      `❌ Не удалось распознать ссылку. Пожалуйста, отправьте ссылку на поиск Djinni (например, <code>https://djinni.co/jobs/?primary_keyword=JavaScript</code>) или просто ключевые слова.`,
      { parse_mode: 'HTML' }
    );
  }
  
  await bot.sendMessage(chatId, `⏳ Подключаюсь к Djinni и проверяю вакансии по вашему фильтру...`);
  
  try {
    const items = await fetchDjinniJobs(feedUrl);
    
    // Store user configuration
    const seenJobIds = items.map(item => item.guid || item.link);
    const user = {
      chatId,
      searchUrl: feedUrl,
      seenJobIds: seenJobIds
    };
    
    db.saveUser(user);
    
    // Send the last 10 jobs to the user as initial state
    const initialJobs = items.slice(0, 10);
    
    if (initialJobs.length === 0) {
      await bot.sendMessage(
        chatId, 
        `✅ Фильтр успешно установлен!\n\n` +
        `На данный момент вакансий не найдено. Я пришлю новые, как только они появятся.\n\n` +
        `🔎 Ссылка на RSS фид:\n${feedUrl}`,
        { disable_web_page_preview: true }
      );
    } else {
      await bot.sendMessage(chatId, `✅ Фильтр успешно установлен! Отправляю 10 последних вакансий:`);
      
      // Send oldest of the 10 first
      const jobsToSend = [...initialJobs].reverse();
      for (const item of jobsToSend) {
        const message = formatJobMessage(item);
        await bot.sendMessage(chatId, message, { parse_mode: 'HTML', disable_web_page_preview: true });
        // Introduce small delay to avoid hitting rate limits or flooding user interface
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      
      await bot.sendMessage(
        chatId,
        `🔔 Настройка завершена! Я буду присылать новые вакансии сразу после их публикации.\n\n` +
        `🔎 Ссылка на RSS фид:\n${feedUrl}`,
        { disable_web_page_preview: true }
      );
    }
    
    console.log(`User ${chatId} successfully configured filter: ${feedUrl}`);
  } catch (error) {
    console.error(`Error setting filter for user ${chatId}:`, error.message);
    bot.sendMessage(
      chatId,
      `❌ Не удалось получить вакансии с Djinni. Проверьте правильность фильтра или попробуйте позже.\n\nОшибка: <code>${escapeHtml(error.message)}</code>`,
      { parse_mode: 'HTML' }
    );
  }
});

// Command: /status
bot.onText(/\/status/, (msg) => {
  const chatId = msg.chat.id;
  const user = db.getUser(chatId);
  
  if (!user || !user.searchUrl) {
    return bot.sendMessage(
      chatId,
      `У вас нет настроенного фильтра. Отправьте <code>/set_filter ключевые_слова</code>, чтобы начать.`,
      { parse_mode: 'HTML' }
    );
  }
  
  bot.sendMessage(
    chatId,
    `⚙️ <b>Текущий статус:</b>\n` +
    `• Уведомления: <b>Активны</b>\n` +
    `• Количество отслеживаемых вакансий в базе: <b>${user.seenJobIds.length}</b>\n\n` +
    `🔎 <b>Ссылка фида:</b>\n${user.searchUrl}`,
    { parse_mode: 'HTML', disable_web_page_preview: true }
  );
});

// Command: /stop
bot.onText(/\/stop/, (msg) => {
  const chatId = msg.chat.id;
  const deleted = db.deleteUser(chatId);
  
  if (deleted) {
    bot.sendMessage(chatId, `🛑 Уведомления отключены. Чтобы настроить новый фильтр, используйте /set_filter.`);
    console.log(`User ${chatId} stopped notifications.`);
  } else {
    bot.sendMessage(chatId, `У вас не было активных подписок.`);
  }
});

// Message handler for unrecognized inputs (helping user configure the filter)
bot.on('message', (msg) => {
  const text = msg.text;
  if (!text) return;
  if (text.startsWith('/')) return; // Ignore commands
  
  const chatId = msg.chat.id;
  const user = db.getUser(chatId);
  
  // If user just paste a link or words without command, gently suggest setting it as a filter
  bot.sendMessage(
    chatId,
    `Вы прислали сообщение без команды. Если вы хотите установить этот поисковый запрос/ссылку в качестве фильтра, отправьте:\n\n` +
    `<code>/set_filter ${text}</code>`,
    { parse_mode: 'HTML', disable_web_page_preview: true }
  );
});

// Polling interval function to check for new jobs
async function pollFeeds() {
  const users = db.getUsers();
  if (users.length === 0) return;
  
  console.log(`[${new Date().toISOString()}] Polling Djinni RSS feeds for ${users.length} user(s)...`);
  
  for (const user of users) {
    try {
      const items = await fetchDjinniJobs(user.searchUrl);
      const newItems = [];
      
      for (const item of items) {
        const id = item.guid || item.link;
        if (!user.seenJobIds.includes(id)) {
          newItems.push(item);
        }
      }
      
      if (newItems.length > 0) {
        console.log(`Found ${newItems.length} new job(s) for user ${user.chatId}`);
        
        // Reverse so that oldest is sent first (chronological order)
        newItems.reverse();
        
        for (const item of newItems) {
          const message = formatJobMessage(item);
          await bot.sendMessage(user.chatId, message, { parse_mode: 'HTML', disable_web_page_preview: true });
          
          // Add to seen list
          user.seenJobIds.push(item.guid || item.link);
          await new Promise(resolve => setTimeout(resolve, 300));
        }
        
        db.saveUser(user);
      }
    } catch (error) {
      console.error(`Error polling feed for user ${user.chatId}:`, error.message);
    }
  }
}

// Start polling interval
setInterval(pollFeeds, pollIntervalMs);
console.log(`Polling daemon started (Interval: ${pollIntervalMs / 1000}s)`);
