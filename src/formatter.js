const { escapeHtml } = require('./utils');
const { SOURCES } = require('./sources');

function formatRelativeTime(date) {
  if (!date || Number.isNaN(new Date(date).getTime())) return '';
  const diffMs = Date.now() - new Date(date).getTime();
  if (diffMs < 0) return 'только что';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'только что';
  if (mins < 60) return `${mins} мин назад`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return `${days} дн назад`;
}

function buildWorkUaUrl(queries) {
  const first = (queries && queries[0]) ? queries[0].trim() : '';
  if (!first) return 'https://www.work.ua/jobs/';
  const slug = encodeURIComponent(first.toLowerCase().replace(/\s+/g, '+'));
  return `https://www.work.ua/jobs-${slug}/`;
}

function buildRobotaUaUrl(queries) {
  const first = (queries && queries[0]) ? queries[0].trim() : '';
  if (!first) return 'https://robota.ua/zapros/ukraine';
  return `https://robota.ua/zapros/${encodeURIComponent(first)}/ukraine`;
}

function formatJobCard(job) {
  const emoji = job.sourceEmoji || '📌';
  const sourceName = escapeHtml(job.sourceName || job.sourceId);
  const title = escapeHtml(job.title || 'Без названия');
  const company = escapeHtml(job.company || '');
  const location = escapeHtml(job.location || '');
  const salary = escapeHtml(job.salary || '');
  const ago = formatRelativeTime(job.publishedAt);

  const lines = [];
  lines.push(`${emoji} <b>${sourceName}</b>${ago ? `  ·  <i>${ago}</i>` : ''}`);
  lines.push(`<b>${title}</b>`);

  const meta = [];
  if (company) meta.push(`🏢 ${company}`);
  if (location) meta.push(`📍 ${location}`);
  if (salary) meta.push(`💰 <b>${salary}</b>`);
  if (meta.length > 0) {
    lines.push(meta.join('\n'));
  }

  if (Array.isArray(job.tags) && job.tags.length > 0) {
    const tagLine = job.tags
      .slice(0, 6)
      .map(t => `#${String(t).replace(/[^a-zA-Z0-9а-яА-ЯіїєґІЇЄҐ_]+/g, '')}`)
      .filter(t => t.length > 1)
      .join(' ');
    if (tagLine) lines.push(`<code>${escapeHtml(tagLine)}</code>`);
  }

  if (job.description) {
    const clean = job.description.trim();
    const truncated = clean.length > 360 ? clean.slice(0, 357).trimEnd() + '...' : clean;
    lines.push(`\n${escapeHtml(truncated)}`);
  }

  return lines.join('\n');
}

function buildJobKeyboard(job, shortId) {
  const rows = [];
  const primaryRow = [];
  if (job.url && /^https?:\/\//i.test(job.url)) {
    primaryRow.push({ text: '🔗 Откликнуться', url: job.url });
  }
  if (shortId) {
    primaryRow.push({ text: '⭐ Сохранить', callback_data: `save:${shortId}` });
  }
  if (primaryRow.length > 0) rows.push(primaryRow);
  return { inline_keyboard: rows };
}

function formatDashboard(user, sourceHealth = {}) {
  const statusBadge = user.active ? '🟢 Активен' : '⏸ На паузе';
  const queryText = user.queries.length > 0
    ? user.queries.map(q => `<code>${escapeHtml(q)}</code>`).join(', ')
    : '<i>не задан</i>';

  const excludeText = user.excludeWords.length > 0
    ? user.excludeWords.map(w => `<code>-${escapeHtml(w)}</code>`).join(', ')
    : '<i>нет</i>';

  const enabledCount = user.enabledSources.length;
  const totalCount = SOURCES.length;

  const lines = [
    `🤖 <b>JobRadar — Панель управления</b>`,
    ``,
    `📡 Статус: <b>${statusBadge}</b>`,
    `🔎 Запрос: ${queryText}`,
    `🚫 Минус-слова: ${excludeText}`,
    `🏠 Только Remote: <b>${user.remoteOnly ? 'Да ✅' : 'Нет'}</b>`,
    `🌐 Источники: <b>${enabledCount} / ${totalCount}</b>`
  ];

  if (user.djinniUrl) {
    lines.push(`🧞 Своя ссылка Djinni: <b>подключена ✅</b>`);
  }

  if (user.stats?.lastCheckedAt) {
    lines.push(`🕒 Последняя проверка: <i>${formatRelativeTime(user.stats.lastCheckedAt)}</i>`);
  }
  if (user.stats?.totalSent > 0) {
    lines.push(`📬 Отправлено вакансий: <b>${user.stats.totalSent}</b>`);
  }

  const unhealthy = Object.entries(sourceHealth)
    .filter(([id, h]) => user.enabledSources.includes(id) && h && !h.ok)
    .map(([id]) => id);
  if (unhealthy.length > 0) {
    lines.push(`⚠️ Временные ошибки: <code>${escapeHtml(unhealthy.join(', '))}</code>`);
  }

  lines.push(`\n<i>Просто отправь ключевые слова (например: React, Next.js) или выбери действие ниже:</i>`);
  return lines.join('\n');
}

function buildMainMenuKeyboard(user) {
  const enabledCount = user.enabledSources.length;
  const totalCount = SOURCES.length;
  const toggleBtn = user.active
    ? { text: '⏸ Пауза', callback_data: 'action:pause' }
    : { text: '▶️ Возобновить', callback_data: 'action:resume' };

  return {
    inline_keyboard: [
      [
        { text: '🔍 Задать запрос', callback_data: 'action:set_query' },
        { text: '🔄 Проверить сейчас', callback_data: 'action:check_now' }
      ],
      [
        { text: `🌐 Источники (${enabledCount}/${totalCount})`, callback_data: 'menu:sources' },
        { text: '⚙️ Фильтры', callback_data: 'menu:filters' }
      ],
      [
        { text: `⭐ Избранное (${user.savedJobs.length})`, callback_data: 'menu:saved' },
        toggleBtn
      ],
      [
        { text: '🔎 Work.ua', url: buildWorkUaUrl(user.queries) },
        { text: '🔎 Robota.ua', url: buildRobotaUaUrl(user.queries) }
      ],
      [
        { text: '📊 Статус источников', callback_data: 'menu:health' }
      ]
    ]
  };
}

function formatSourcesMenu(user) {
  const uaList = SOURCES.filter(s => s.region === 'UA');
  const globalList = SOURCES.filter(s => s.region !== 'UA');

  const lines = [
    `🌐 <b>Источники вакансий (${user.enabledSources.length}/${SOURCES.length})</b>`,
    ``,
    `<b>🇺🇦 Украина:</b>`,
    ...uaList.map(s => `${user.enabledSources.includes(s.id) ? '✅' : '⬜'} ${s.emoji} <b>${s.name}</b> — <i>${s.description}</i>`),
    ``,
    `<b>🌍 Remote &amp; International:</b>`,
    ...globalList.map(s => `${user.enabledSources.includes(s.id) ? '✅' : '⬜'} ${s.emoji} <b>${s.name}</b> — <i>${s.description}</i>`),
    ``,
    `<i>Нажимай на кнопки ниже, чтобы включать/выключать площадки.</i>`
  ];

  return lines.join('\n');
}

function buildSourcesKeyboard(user) {
  const rows = [];
  for (let i = 0; i < SOURCES.length; i += 2) {
    const row = [];
    for (const src of SOURCES.slice(i, i + 2)) {
      const on = user.enabledSources.includes(src.id);
      row.push({
        text: `${on ? '✅' : '⬜'} ${src.emoji} ${src.name}`,
        callback_data: `src:toggle:${src.id}`
      });
    }
    rows.push(row);
  }

  rows.push([
    { text: '✅ Все (12)', callback_data: 'src:preset:all' },
    { text: '🇺🇦 Только UA', callback_data: 'src:preset:ua' },
    { text: '🌍 Только Remote', callback_data: 'src:preset:global' }
  ]);
  rows.push([{ text: '⬅️ Назад в меню', callback_data: 'menu:main' }]);

  return { inline_keyboard: rows };
}

function formatFiltersMenu(user) {
  const queryText = user.queries.length > 0 ? escapeHtml(user.queries.join(', ')) : 'не задан';
  const excludeText = user.excludeWords.length > 0 ? escapeHtml(user.excludeWords.join(', ')) : 'нет';
  const djinniText = user.djinniUrl ? escapeHtml(user.djinniUrl) : 'не задана (используется общий запрос)';

  return [
    `⚙️ <b>Настройка фильтров</b>`,
    ``,
    `🔎 <b>Ключевые слова:</b> <code>${queryText}</code>`,
    `🚫 <b>Минус-слова:</b> <code>${excludeText}</code>`,
    `🏠 <b>Только Remote:</b> <b>${user.remoteOnly ? 'Вкл ✅' : 'Выкл ❌'}</b>`,
    `🧞 <b>Ссылка Djinni:</b> <i>${djinniText}</i>`,
    ``,
    `<i>Совет: можно указать несколько запросов через запятую, например:</i>`,
    `<code>React, Next.js, Frontend</code>`
  ].join('\n');
}

function buildFiltersKeyboard(user) {
  const rows = [
    [
      { text: '🔍 Изменить запрос', callback_data: 'action:set_query' },
      { text: '🚫 Минус-слова', callback_data: 'action:set_exclude' }
    ],
    [
      {
        text: user.remoteOnly ? '🏠 Только Remote: ВКЛ ✅' : '🏠 Только Remote: ВЫКЛ',
        callback_data: 'filter:toggle_remote'
      }
    ],
    [
      { text: '🧞 Вставить ссылку Djinni', callback_data: 'action:set_djinni_url' }
    ]
  ];

  if (user.djinniUrl) {
    rows.push([{ text: '🗑 Сбросить ссылку Djinni', callback_data: 'filter:clear_djinni' }]);
  }

  rows.push([{ text: '⬅️ Назад в меню', callback_data: 'menu:main' }]);
  return { inline_keyboard: rows };
}

function formatHealthReport(user, sourceHealth) {
  const lines = [`📊 <b>Состояние источников</b>\n`];
  for (const src of SOURCES) {
    const enabled = user.enabledSources.includes(src.id);
    const h = sourceHealth[src.id];
    let state = '⚪ ещё не проверялся';
    if (!enabled) {
      state = '⏸ выключен';
    } else if (h) {
      if (h.ok) {
        state = `🟢 OK (${h.count} вак., ${h.ms}ms)`;
      } else {
        state = `🔴 Ошибка: ${escapeHtml(String(h.error || 'unknown').slice(0, 50))}`;
      }
    }
    lines.push(`${src.emoji} <b>${src.name}</b>: ${state}`);
  }

  lines.push(
    `\n<i>ℹ️ Work.ua и Robota.ua защищены Cloudflare anti-bot challenge, поэтому для них в главном меню добавлены быстрые кнопки перехода с вашим запросом.</i>`
  );
  return lines.join('\n');
}

module.exports = {
  formatJobCard,
  buildJobKeyboard,
  formatDashboard,
  buildMainMenuKeyboard,
  formatSourcesMenu,
  buildSourcesKeyboard,
  formatFiltersMenu,
  buildFiltersKeyboard,
  formatHealthReport,
  buildWorkUaUrl,
  buildRobotaUaUrl
};
