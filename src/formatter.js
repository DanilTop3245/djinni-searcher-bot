const { escapeHtml } = require('./utils');
const { SOURCES } = require('./sources');

const KEYWORD_PRESETS = [
  'React', 'Next.js', 'TypeScript', 'Node.js',
  'Frontend', 'Backend', 'Fullstack', 'Python',
  'Java', '.NET', 'Go', 'PHP',
  'QA', 'DevOps', 'UI/UX', 'AI'
];

const EXCLUDE_PRESETS = [
  'Senior', 'Lead', 'Staff', 'PHP',
  '1C', 'Gambling', 'Crypto', 'Sales',
  'Manager', 'Office'
];

const LEVEL_OPTIONS = [
  { id: 'intern', label: 'Intern / Trainee' },
  { id: 'junior', label: 'Junior' },
  { id: 'middle', label: 'Middle' },
  { id: 'senior', label: 'Senior' },
  { id: 'lead', label: 'Lead / Staff' }
];

const SALARY_OPTIONS = [0, 500, 1000, 2000, 3000, 4000, 5000];

const REGION_OPTIONS = [
  { id: 'ua', label: '🇺🇦 Украина' },
  { id: 'eu', label: '🇪🇺 Европа' },
  { id: 'us', label: '🇺🇸 США / Канада' },
  { id: 'worldwide', label: '🌍 Worldwide' }
];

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

function formatLevelsLabel(levels) {
  if (!levels || levels.length === 0) return 'Любой';
  return levels
    .map(id => LEVEL_OPTIONS.find(o => o.id === id)?.label || id)
    .join(', ');
}

function formatRegionsLabel(regions) {
  if (!regions || regions.length === 0) return 'Любой';
  return regions
    .map(id => REGION_OPTIONS.find(o => o.id === id)?.label || id)
    .join(', ');
}

function formatSalaryLabel(minSalary, onlyWithSalary) {
  const base = minSalary > 0 ? `от $${minSalary}/мес` : 'Любая';
  return onlyWithSalary ? `${base} (скрыть без ЗП)` : base;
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

  const enabledCount = user.enabledSources.length;
  const totalCount = SOURCES.length;

  const lines = [
    `🤖 <b>JobRadar — Панель управления</b>`,
    ``,
    `📡 Статус: <b>${statusBadge}</b>`,
    `🏷 Запрос: ${queryText}`,
    `🎯 Уровень: <b>${escapeHtml(formatLevelsLabel(user.levels))}</b>`,
    `💰 Зарплата: <b>${escapeHtml(formatSalaryLabel(user.minSalary, user.onlyWithSalary))}</b>`,
    `🏠 Remote: <b>${user.remoteOnly ? 'Только Remote ✅' : 'Любой формат'}</b>`
  ];

  if (user.regions && user.regions.length > 0) {
    lines.push(`🌍 Регион: <b>${escapeHtml(formatRegionsLabel(user.regions))}</b>`);
  }
  if (user.excludeWords.length > 0) {
    lines.push(`🚫 Минус-слова: ${user.excludeWords.map(w => `<code>-${escapeHtml(w)}</code>`).join(' ')}`);
  }
  if (user.titleOnly) {
    lines.push(`🎯 Точность: <b>Только в заголовке и тегах</b>`);
  }
  lines.push(`🌐 Источники: <b>${enabledCount} / ${totalCount}</b>`);

  if (user.djinniUrl) {
    lines.push(`🧞 Своя ссылка Djinni: <b>подключена ✅</b>`);
  }

  if (user.stats?.lastCheckedAt) {
    lines.push(`🕒 Проверка: <i>${formatRelativeTime(user.stats.lastCheckedAt)}</i>  ·  📬 Отправлено: <b>${user.stats.totalSent || 0}</b>`);
  }

  const unhealthy = Object.entries(sourceHealth)
    .filter(([id, h]) => user.enabledSources.includes(id) && h && !h.ok)
    .map(([id]) => id);
  if (unhealthy.length > 0) {
    lines.push(`⚠️ Временные ошибки: <code>${escapeHtml(unhealthy.join(', '))}</code>`);
  }

  lines.push(`\n<i>Настрой всё в пару кликов через «⚙️ Фильтры» или просто напиши ключевые слова в чат:</i>`);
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
        { text: '⚙️ Фильтры', callback_data: 'menu:filters' },
        { text: '🔄 Проверить сейчас', callback_data: 'action:check_now' }
      ],
      [
        { text: `🌐 Источники (${enabledCount}/${totalCount})`, callback_data: 'menu:sources' },
        { text: `⭐ Избранное (${user.savedJobs.length})`, callback_data: 'menu:saved' }
      ],
      [
        { text: '🔎 Work.ua', url: buildWorkUaUrl(user.queries) },
        { text: '🔎 Robota.ua', url: buildRobotaUaUrl(user.queries) }
      ],
      [
        toggleBtn,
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

// ==================== FILTERS HUB ====================

function formatFiltersMenu(user) {
  const queryText = user.queries.length > 0
    ? user.queries.map(q => `<code>${escapeHtml(q)}</code>`).join(', ')
    : '<i>не заданы</i>';
  const excludeText = user.excludeWords.length > 0
    ? user.excludeWords.map(w => `<code>-${escapeHtml(w)}</code>`).join(' ')
    : '<i>нет</i>';

  return [
    `⚙️ <b>Конструктор фильтров</b>`,
    ``,
    `🏷 <b>Ключевые слова:</b> ${queryText}`,
    `🎯 <b>Уровень:</b> <b>${escapeHtml(formatLevelsLabel(user.levels))}</b>`,
    `💰 <b>Зарплата:</b> <b>${escapeHtml(formatSalaryLabel(user.minSalary, user.onlyWithSalary))}</b>`,
    `🌍 <b>Регион:</b> <b>${escapeHtml(formatRegionsLabel(user.regions))}</b>`,
    `🏠 <b>Только Remote:</b> <b>${user.remoteOnly ? 'ВКЛ ✅' : 'ВЫКЛ'}</b>`,
    `🔍 <b>Где искать:</b> <b>${user.titleOnly ? 'Только заголовок и теги' : 'Везде (заголовок + описание)'}</b>`,
    `🚫 <b>Минус-слова:</b> ${excludeText}`,
    `🧞 <b>Ссылка Djinni:</b> <i>${user.djinniUrl ? 'подключена ✅' : 'авто по ключевым словам'}</i>`,
    ``,
    `<i>Выбирай любой раздел ниже — всё настраивается в 1 клик:</i>`
  ].join('\n');
}

function buildFiltersKeyboard(user) {
  const kwCount = user.queries.length;
  const exCount = user.excludeWords.length;
  const lvlCount = (user.levels || []).length;
  const regCount = (user.regions || []).length;

  const rows = [
    [
      { text: `🏷 Слова (${kwCount})`, callback_data: 'fmenu:keywords' },
      { text: `🎯 Уровень${lvlCount ? ` (${lvlCount})` : ''}`, callback_data: 'fmenu:levels' }
    ],
    [
      { text: `💰 Зарплата${user.minSalary ? ` ($${user.minSalary}+)` : ''}`, callback_data: 'fmenu:salary' },
      { text: `🌍 Регион${regCount ? ` (${regCount})` : ''}`, callback_data: 'fmenu:regions' }
    ],
    [
      { text: `🚫 Минус-слова (${exCount})`, callback_data: 'fmenu:exclude' },
      {
        text: user.remoteOnly ? '🏠 Remote: ВКЛ ✅' : '🏠 Remote: ВСЕ',
        callback_data: 'filter:toggle_remote'
      }
    ],
    [
      {
        text: user.titleOnly ? '🔍 Поиск: Заголовок ✅' : '🔍 Поиск: Везде',
        callback_data: 'filter:toggle_title_only'
      },
      {
        text: user.djinniUrl ? '🧞 Djinni URL ✅' : '🧞 Djinni URL',
        callback_data: 'fmenu:djinni'
      }
    ],
    [
      { text: '🔄 Применить и проверить', callback_data: 'action:check_now' }
    ],
    [
      { text: '🗑 Сбросить фильтры', callback_data: 'filter:reset_all' },
      { text: '⬅️ Главное меню', callback_data: 'menu:main' }
    ]
  ];

  return { inline_keyboard: rows };
}

// ==================== SUB-SCREENS FOR FILTERS ====================

function formatKeywordsMenu(user) {
  const active = user.queries.length > 0
    ? user.queries.map(q => `<code>${escapeHtml(q)}</code>`).join(', ')
    : '<i>пока не выбраны</i>';

  return [
    `🏷 <b>Ключевые слова поиска</b>`,
    ``,
    `Выбрано: ${active}`,
    ``,
    `<i>Нажимай на популярные теги ниже, чтобы быстро добавить/убрать, или добавь своё слово кнопкой снизу.</i>`
  ].join('\n');
}

function buildKeywordsKeyboard(user) {
  const lowerActive = new Set(user.queries.map(q => q.toLowerCase()));
  const rows = [];

  // Custom keywords not in presets — show as removable ❌ chips
  const presetLower = new Set(KEYWORD_PRESETS.map(p => p.toLowerCase()));
  const customWords = user.queries.filter(q => !presetLower.has(q.toLowerCase()));
  for (let i = 0; i < customWords.length; i += 2) {
    const row = customWords.slice(i, i + 2).map((word) => {
      const idx = user.queries.indexOf(word);
      return { text: `❌ ${word}`, callback_data: `kw:rm:${idx}` };
    });
    rows.push(row);
  }

  // Popular preset toggle chips (4 per row for compact, clean grid)
  for (let i = 0; i < KEYWORD_PRESETS.length; i += 4) {
    const row = KEYWORD_PRESETS.slice(i, i + 4).map((preset) => {
      const on = lowerActive.has(preset.toLowerCase());
      return {
        text: `${on ? '✅' : '➕'} ${preset}`,
        callback_data: `kw:toggle:${preset}`
      };
    });
    rows.push(row);
  }

  rows.push([
    { text: '➕ Добавить своё слово', callback_data: 'action:add_query' },
    { text: '🗑 Очистить', callback_data: 'kw:clear' }
  ]);
  rows.push([
    { text: '⬅️ К фильтрам', callback_data: 'menu:filters' },
    { text: '🔄 Проверить', callback_data: 'action:check_now' }
  ]);

  return { inline_keyboard: rows };
}

function formatLevelsMenu(user) {
  return [
    `🎯 <b>Уровень (Seniority)</b>`,
    ``,
    `Сейчас: <b>${escapeHtml(formatLevelsLabel(user.levels))}</b>`,
    ``,
    `<i>Выбери нужные грейды (можно несколько). Если ничего не выбрано — показываются все уровни.</i>`
  ].join('\n');
}

function buildLevelsKeyboard(user) {
  const active = new Set(user.levels || []);
  const rows = [];

  for (let i = 0; i < LEVEL_OPTIONS.length; i += 2) {
    rows.push(
      LEVEL_OPTIONS.slice(i, i + 2).map(opt => ({
        text: `${active.has(opt.id) ? '✅' : '⬜'} ${opt.label}`,
        callback_data: `lvl:toggle:${opt.id}`
      }))
    );
  }

  rows.push([
    { text: '🌐 Любой уровень', callback_data: 'lvl:clear' },
    { text: '⬅️ К фильтрам', callback_data: 'menu:filters' }
  ]);
  return { inline_keyboard: rows };
}

function formatSalaryMenu(user) {
  return [
    `💰 <b>Фильтр по зарплате</b>`,
    ``,
    `Минимум: <b>${user.minSalary > 0 ? `$${user.minSalary}/мес` : 'Любая'}</b>`,
    `Вакансии без указанной ЗП: <b>${user.onlyWithSalary ? 'Скрывать 🚫' : 'Показывать ✅'}</b>`,
    ``,
    `<i>Годовые зарплаты (например $60,000/yr) автоматически переводятся в месячные для сравнения.</i>`
  ].join('\n');
}

function buildSalaryKeyboard(user) {
  const rows = [];
  const salaryBtns = SALARY_OPTIONS.map(val => ({
    text: `${user.minSalary === val ? '✅ ' : ''}${val === 0 ? 'Любая' : `$${val}+`}`,
    callback_data: `sal:set:${val}`
  }));

  for (let i = 0; i < salaryBtns.length; i += 3) {
    rows.push(salaryBtns.slice(i, i + 3));
  }

  rows.push([
    {
      text: user.onlyWithSalary ? '✅ Скрывать вакансии без ЗП' : '⬜ Скрывать вакансии без ЗП',
      callback_data: 'sal:toggle_only'
    }
  ]);
  rows.push([{ text: '⬅️ К фильтрам', callback_data: 'menu:filters' }]);

  return { inline_keyboard: rows };
}

function formatRegionsMenu(user) {
  return [
    `🌍 <b>Регион / Локация</b>`,
    ``,
    `Сейчас: <b>${escapeHtml(formatRegionsLabel(user.regions))}</b>`,
    ``,
    `<i>Выбери один или несколько регионов. Если ничего не выбрано — показываются вакансии со всего мира.</i>`
  ].join('\n');
}

function buildRegionsKeyboard(user) {
  const active = new Set(user.regions || []);
  const rows = [];

  for (let i = 0; i < REGION_OPTIONS.length; i += 2) {
    rows.push(
      REGION_OPTIONS.slice(i, i + 2).map(opt => ({
        text: `${active.has(opt.id) ? '✅' : '⬜'} ${opt.label}`,
        callback_data: `reg:toggle:${opt.id}`
      }))
    );
  }

  rows.push([
    { text: '🌐 Любой регион', callback_data: 'reg:clear' },
    { text: '⬅️ К фильтрам', callback_data: 'menu:filters' }
  ]);
  return { inline_keyboard: rows };
}

function formatExcludeMenu(user) {
  const active = user.excludeWords.length > 0
    ? user.excludeWords.map(w => `<code>-${escapeHtml(w)}</code>`).join(' ')
    : '<i>нет</i>';

  return [
    `🚫 <b>Минус-слова</b>`,
    ``,
    `Скрывать вакансии, где в заголовке или тегах есть: ${active}`,
    ``,
    `<i>Нажимай на готовые кнопки ниже или добавь свои минус-слова.</i>`
  ].join('\n');
}

function buildExcludeKeyboard(user) {
  const lowerActive = new Set(user.excludeWords.map(w => w.toLowerCase()));
  const presetLower = new Set(EXCLUDE_PRESETS.map(p => p.toLowerCase()));
  const rows = [];

  // Custom exclude words not in presets
  const customEx = user.excludeWords.filter(w => !presetLower.has(w.toLowerCase()));
  for (let i = 0; i < customEx.length; i += 2) {
    rows.push(
      customEx.slice(i, i + 2).map((word) => {
        const idx = user.excludeWords.indexOf(word);
        return { text: `❌ ${word}`, callback_data: `ex:rm:${idx}` };
      })
    );
  }

  // Preset exclude chips (3 per row)
  for (let i = 0; i < EXCLUDE_PRESETS.length; i += 3) {
    rows.push(
      EXCLUDE_PRESETS.slice(i, i + 3).map((preset) => {
        const on = lowerActive.has(preset.toLowerCase());
        return {
          text: `${on ? '🚫' : '➕'} ${preset}`,
          callback_data: `ex:toggle:${preset}`
        };
      })
    );
  }

  rows.push([
    { text: '➕ Своё минус-слово', callback_data: 'action:add_exclude' },
    { text: '🗑 Очистить', callback_data: 'ex:clear' }
  ]);
  rows.push([{ text: '⬅️ К фильтрам', callback_data: 'menu:filters' }]);

  return { inline_keyboard: rows };
}

function formatDjinniFilterMenu(user) {
  return [
    `🧞 <b>Кастомная ссылка Djinni</b>`,
    ``,
    user.djinniUrl
      ? `Текущая ссылка:\n<code>${escapeHtml(user.djinniUrl)}</code>`
      : `Сейчас Djinni ищет автоматически по твоим ключевым словам.`,
    ``,
    `<i>Если хочешь использовать точные фильтры сайта Djinni (опыт, английский, домен и т.д.), настрой их на djinni.co/jobs/ и вставь ссылку сюда.</i>`
  ].join('\n');
}

function buildDjinniFilterKeyboard(user) {
  const rows = [
    [{ text: '🔗 Вставить ссылку Djinni', callback_data: 'action:set_djinni_url' }]
  ];
  if (user.djinniUrl) {
    rows.push([{ text: '🗑 Сбросить ссылку Djinni', callback_data: 'filter:clear_djinni' }]);
  }
  rows.push([{ text: '⬅️ К фильтрам', callback_data: 'menu:filters' }]);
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
  KEYWORD_PRESETS,
  EXCLUDE_PRESETS,
  LEVEL_OPTIONS,
  SALARY_OPTIONS,
  REGION_OPTIONS,
  formatJobCard,
  buildJobKeyboard,
  formatDashboard,
  buildMainMenuKeyboard,
  formatSourcesMenu,
  buildSourcesKeyboard,
  formatFiltersMenu,
  buildFiltersKeyboard,
  formatKeywordsMenu,
  buildKeywordsKeyboard,
  formatLevelsMenu,
  buildLevelsKeyboard,
  formatSalaryMenu,
  buildSalaryKeyboard,
  formatRegionsMenu,
  buildRegionsKeyboard,
  formatExcludeMenu,
  buildExcludeKeyboard,
  formatDjinniFilterMenu,
  buildDjinniFilterKeyboard,
  formatHealthReport,
  buildWorkUaUrl,
  buildRobotaUaUrl
};
