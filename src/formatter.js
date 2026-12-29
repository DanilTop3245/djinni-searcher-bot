const { escapeHtml } = require('./utils');
const { SOURCES } = require('./sources');

const CATEGORY_OPTIONS = [
  { id: 'frontend', label: '🎨 Frontend' },
  { id: 'backend', label: '⚙️ Backend' },
  { id: 'fullstack', label: '🧩 Fullstack' },
  { id: 'mobile', label: '📱 Mobile' },
  { id: 'qa', label: '🧪 QA / Testing' },
  { id: 'devops', label: '☁️ DevOps / SRE' },
  { id: 'data', label: '🤖 Data / AI / ML' },
  { id: 'design', label: '✏️ Design / UI-UX' },
  { id: 'pm', label: '📋 Product / PM' },
  { id: 'marketing', label: '📣 Marketing' },
  { id: 'sales', label: '🤝 Sales / Support' },
  { id: 'gamedev', label: '🎮 GameDev' }
];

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

const EXPERIENCE_OPTIONS = [
  { id: '0', label: 'Без опыта (0 лет)' },
  { id: '1', label: 'До 1 года' },
  { id: '2', label: '1–2 года' },
  { id: '3', label: '2–4 года' },
  { id: '5', label: '5+ лет' }
];

const ENGLISH_OPTIONS = [
  { id: 'none', label: 'Не требуется' },
  { id: 'a2', label: 'A2 (Basic / Pre-Int)' },
  { id: 'b1', label: 'B1 (Intermediate)' },
  { id: 'b2', label: 'B2 (Upper-Int)' },
  { id: 'c1', label: 'C1+ (Advanced / Fluent)' }
];

const WORK_MODE_OPTIONS = [
  { id: 'remote', label: '🏠 Remote (удалённо)' },
  { id: 'hybrid', label: '🔄 Hybrid (гибрид)' },
  { id: 'office', label: '🏢 Office (офис)' }
];

const EMPLOYMENT_OPTIONS = [
  { id: 'full_time', label: '💼 Full-time' },
  { id: 'part_time', label: '⏱ Part-time' },
  { id: 'contract', label: '📝 Contract / B2B' },
  { id: 'internship', label: '🎓 Internship' }
];

const SALARY_OPTIONS = [0, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7000];

const REGION_OPTIONS = [
  { id: 'ua', label: '🇺🇦 Украина' },
  { id: 'eu', label: '🇪🇺 Европа' },
  { id: 'us', label: '🇺🇸 США / Канада' },
  { id: 'worldwide', label: '🌍 Worldwide' }
];

const AGE_OPTIONS = [
  { id: 0, label: 'Любая' },
  { id: 1, label: 'За 24 часа' },
  { id: 3, label: 'За 3 дня' },
  { id: 7, label: 'За 7 дней' },
  { id: 14, label: 'За 14 дней' }
];

const LANG_OPTIONS = [
  { id: 'any', label: '🌐 Любой язык' },
  { id: 'ua_ru', label: '🇺🇦 Укр / Рус' },
  { id: 'en', label: '🇬🇧 English' }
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

function labelFromList(ids, options, fallback = 'Любой') {
  if (!ids || ids.length === 0) return fallback;
  return ids.map(id => options.find(o => o.id === id)?.label || id).join(', ');
}

function labelFromSingle(id, options, fallback = 'Любой') {
  if (id === null || id === undefined || id === '' || id === 0) return fallback;
  return options.find(o => String(o.id) === String(id))?.label || String(id);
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
  if (meta.length > 0) lines.push(meta.join('\n'));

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
    : '<i>не заданы</i>';

  const enabledCount = user.enabledSources.length;
  const totalCount = SOURCES.length;

  const lines = [
    `🤖 <b>JobRadar — Панель управления</b>`,
    ``,
    `📡 Статус: <b>${statusBadge}</b>`
  ];

  if (user.categories && user.categories.length > 0) {
    lines.push(`📂 Категория: <b>${escapeHtml(labelFromList(user.categories, CATEGORY_OPTIONS, 'Любая'))}</b>`);
  }
  lines.push(`🏷 Ключевые слова: ${queryText}`);

  const activeFilters = [];
  if (user.levels?.length) activeFilters.push(`🎯 ${labelFromList(user.levels, LEVEL_OPTIONS)}`);
  if (user.experience !== null && user.experience !== undefined) activeFilters.push(`📅 ${labelFromSingle(user.experience, EXPERIENCE_OPTIONS)}`);
  if (user.minSalary > 0 || user.onlyWithSalary) activeFilters.push(`💰 ${formatSalaryLabel(user.minSalary, user.onlyWithSalary)}`);
  if (user.workModes?.length) activeFilters.push(labelFromList(user.workModes, WORK_MODE_OPTIONS));
  if (user.regions?.length) activeFilters.push(labelFromList(user.regions, REGION_OPTIONS));
  if (user.englishLevel) activeFilters.push(`🗣 ${labelFromSingle(user.englishLevel, ENGLISH_OPTIONS)}`);
  if (user.employmentTypes?.length) activeFilters.push(labelFromList(user.employmentTypes, EMPLOYMENT_OPTIONS));
  if (user.maxAgeDays > 0) activeFilters.push(`📆 ${labelFromSingle(user.maxAgeDays, AGE_OPTIONS)}`);
  if (user.jobLanguage && user.jobLanguage !== 'any') activeFilters.push(labelFromSingle(user.jobLanguage, LANG_OPTIONS));
  if (user.titleOnly) activeFilters.push(`🔍 Только заголовок`);

  if (activeFilters.length > 0) {
    lines.push(`⚙️ Фильтры: ${escapeHtml(activeFilters.join(' · '))}`);
  } else {
    lines.push(`⚙️ Фильтры: <i>не заданы (все вакансии по запросу)</i>`);
  }

  if (user.excludeWords.length > 0) {
    lines.push(`🚫 Минус-слова: ${user.excludeWords.map(w => `<code>-${escapeHtml(w)}</code>`).join(' ')}`);
  }

  lines.push(`🌐 Источники: <b>${enabledCount} / ${totalCount}</b>${user.djinniUrl ? ' · 🧞 Djinni URL ✅' : ''}`);

  if (user.stats?.lastCheckedAt) {
    lines.push(`🕒 Проверка: <i>${formatRelativeTime(user.stats.lastCheckedAt)}</i>  ·  📬 Отправлено: <b>${user.stats.totalSent || 0}</b>`);
  }

  const unhealthy = Object.entries(sourceHealth)
    .filter(([id, h]) => user.enabledSources.includes(id) && h && !h.ok)
    .map(([id]) => id);
  if (unhealthy.length > 0) {
    lines.push(`⚠️ Временные ошибки: <code>${escapeHtml(unhealthy.join(', '))}</code>`);
  }

  lines.push(`\n<i>Открой «⚙️ Фильтры», чтобы настроить критерии как на сайте поиска работы, или напиши ключевые слова в чат:</i>`);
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

// ==================== FULL JOB-BOARD FILTERS HUB ====================

function formatFiltersMenu(user) {
  const queryText = user.queries.length > 0
    ? user.queries.map(q => `<code>${escapeHtml(q)}</code>`).join(', ')
    : '<i>не заданы</i>';
  const excludeText = user.excludeWords.length > 0
    ? user.excludeWords.map(w => `<code>-${escapeHtml(w)}</code>`).join(' ')
    : '<i>нет</i>';

  return [
    `⚙️ <b>Фильтры вакансий</b>`,
    ``,
    `📂 <b>Категория:</b> <b>${escapeHtml(labelFromList(user.categories, CATEGORY_OPTIONS, 'Любая'))}</b>`,
    `🏷 <b>Ключевые слова:</b> ${queryText}`,
    `🎯 <b>Грейд:</b> <b>${escapeHtml(labelFromList(user.levels, LEVEL_OPTIONS, 'Любой'))}</b>`,
    `📅 <b>Опыт работы:</b> <b>${escapeHtml(labelFromSingle(user.experience, EXPERIENCE_OPTIONS, 'Любой'))}</b>`,
    `💰 <b>Зарплата:</b> <b>${escapeHtml(formatSalaryLabel(user.minSalary, user.onlyWithSalary))}</b>`,
    `🏢 <b>Формат работы:</b> <b>${escapeHtml(labelFromList(user.workModes, WORK_MODE_OPTIONS, 'Любой'))}</b>`,
    `🌍 <b>Регион:</b> <b>${escapeHtml(labelFromList(user.regions, REGION_OPTIONS, 'Любой'))}</b>`,
    `🗣 <b>Английский:</b> <b>${escapeHtml(labelFromSingle(user.englishLevel, ENGLISH_OPTIONS, 'Любой'))}</b>`,
    `💼 <b>Занятость:</b> <b>${escapeHtml(labelFromList(user.employmentTypes, EMPLOYMENT_OPTIONS, 'Любая'))}</b>`,
    `📆 <b>Свежесть:</b> <b>${escapeHtml(labelFromSingle(user.maxAgeDays, AGE_OPTIONS, 'Любая'))}</b>`,
    `🌐 <b>Язык вакансии:</b> <b>${escapeHtml(labelFromSingle(user.jobLanguage, LANG_OPTIONS, 'Любой'))}</b>`,
    `🔍 <b>Где искать слова:</b> <b>${user.titleOnly ? 'Только заголовок и теги' : 'Везде (заголовок + описание)'}</b>`,
    `🚫 <b>Минус-слова:</b> ${excludeText}`,
    `🧞 <b>Djinni URL:</b> <i>${user.djinniUrl ? 'подключена ✅' : 'авто по фильтрам выше'}</i>`,
    ``,
    `<i>Выбери любой параметр ниже — все настройки сохраняются сразу:</i>`
  ].join('\n');
}

function buildFiltersKeyboard(user) {
  const catN = (user.categories || []).length;
  const kwN = user.queries.length;
  const lvlN = (user.levels || []).length;
  const wmN = (user.workModes || []).length;
  const regN = (user.regions || []).length;
  const empN = (user.employmentTypes || []).length;
  const exN = user.excludeWords.length;

  const expShort = { '0': '0 лет', '1': 'до 1г', '2': '1–2г', '3': '2–4г', '5': '5+л' };
  const engShort = { none: 'Нет', a2: 'A2', b1: 'B1', b2: 'B2', c1: 'C1+' };
  const langShort = { any: '', ua_ru: 'Укр/Рус', en: 'EN' };

  return {
    inline_keyboard: [
      [
        { text: `📂 Категория${catN ? ` (${catN})` : ''}`, callback_data: 'fmenu:categories' },
        { text: `🏷 Слова${kwN ? ` (${kwN})` : ''}`, callback_data: 'fmenu:keywords' }
      ],
      [
        { text: `🎯 Грейд${lvlN ? ` (${lvlN})` : ''}`, callback_data: 'fmenu:levels' },
        { text: `📅 Опыт${user.experience !== null && user.experience !== undefined ? `: ${expShort[String(user.experience)] || user.experience}` : ''}`, callback_data: 'fmenu:experience' }
      ],
      [
        { text: `💰 ЗП${user.minSalary ? `: $${user.minSalary}+` : ''}${user.onlyWithSalary ? ' 🔒' : ''}`, callback_data: 'fmenu:salary' },
        { text: `🏢 Формат${wmN ? ` (${wmN})` : ''}`, callback_data: 'fmenu:workmode' }
      ],
      [
        { text: `🌍 Регион${regN ? ` (${regN})` : ''}`, callback_data: 'fmenu:regions' },
        { text: `🗣 Англ${user.englishLevel ? `: ${engShort[user.englishLevel]}` : ''}`, callback_data: 'fmenu:english' }
      ],
      [
        { text: `💼 Занятость${empN ? ` (${empN})` : ''}`, callback_data: 'fmenu:employment' },
        { text: `📆 Свежесть${user.maxAgeDays ? `: ${user.maxAgeDays}д` : ''}`, callback_data: 'fmenu:freshness' }
      ],
      [
        { text: `🌐 Язык${langShort[user.jobLanguage] ? `: ${langShort[user.jobLanguage]}` : ''}`, callback_data: 'fmenu:lang' },
        { text: `🚫 Минус-слова${exN ? ` (${exN})` : ''}`, callback_data: 'fmenu:exclude' }
      ],
      [
        { text: user.titleOnly ? '🔍 Поиск: Заголовок ✅' : '🔍 Поиск: Везде', callback_data: 'filter:toggle_title_only' },
        { text: user.djinniUrl ? '🧞 Djinni URL ✅' : '🧞 Djinni URL', callback_data: 'fmenu:djinni' }
      ],
      [
        { text: '✅ Применить и найти вакансии', callback_data: 'action:check_now' }
      ],
      [
        { text: '🗑 Сбросить всё', callback_data: 'filter:reset_all' },
        { text: '⬅️ Главное меню', callback_data: 'menu:main' }
      ]
    ]
  };
}

// ==================== SUB-SCREENS FOR EVERY FILTER ====================

function formatCategoriesMenu(user) {
  return [
    `📂 <b>Категория / Профессия</b>`,
    ``,
    `Выбрано: <b>${escapeHtml(labelFromList(user.categories, CATEGORY_OPTIONS, 'Любая'))}</b>`,
    ``,
    `<i>Можно выбрать одну или несколько категорий. Если выбрать категорию, искать можно даже без ключевых слов!</i>`
  ].join('\n');
}

function buildCategoriesKeyboard(user) {
  const active = new Set(user.categories || []);
  const rows = [];
  for (let i = 0; i < CATEGORY_OPTIONS.length; i += 2) {
    rows.push(
      CATEGORY_OPTIONS.slice(i, i + 2).map(opt => ({
        text: `${active.has(opt.id) ? '✅' : '⬜'} ${opt.label}`,
        callback_data: `cat:toggle:${opt.id}`
      }))
    );
  }
  rows.push([
    { text: '🌐 Любая категория', callback_data: 'cat:clear' },
    { text: '⬅️ К фильтрам', callback_data: 'menu:filters' }
  ]);
  return { inline_keyboard: rows };
}

function formatKeywordsMenu(user) {
  const active = user.queries.length > 0
    ? user.queries.map(q => `<code>${escapeHtml(q)}</code>`).join(', ')
    : '<i>пока не выбраны</i>';

  return [
    `🏷 <b>Ключевые слова поиска</b>`,
    ``,
    `Выбрано: ${active}`,
    ``,
    `<i>Нажимай на популярные технологии ниже или добавь своё слово кнопкой снизу.</i>`
  ].join('\n');
}

function buildKeywordsKeyboard(user) {
  const lowerActive = new Set(user.queries.map(q => q.toLowerCase()));
  const rows = [];

  const presetLower = new Set(KEYWORD_PRESETS.map(p => p.toLowerCase()));
  const customWords = user.queries.filter(q => !presetLower.has(q.toLowerCase()));
  for (let i = 0; i < customWords.length; i += 2) {
    const row = customWords.slice(i, i + 2).map((word) => {
      const idx = user.queries.indexOf(word);
      return { text: `❌ ${word}`, callback_data: `kw:rm:${idx}` };
    });
    rows.push(row);
  }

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
    `🎯 <b>Грейд (Уровень)</b>`,
    ``,
    `Сейчас: <b>${escapeHtml(labelFromList(user.levels, LEVEL_OPTIONS, 'Любой'))}</b>`,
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
    { text: '🌐 Любой грейд', callback_data: 'lvl:clear' },
    { text: '⬅️ К фильтрам', callback_data: 'menu:filters' }
  ]);
  return { inline_keyboard: rows };
}

function formatExperienceMenu(user) {
  return [
    `📅 <b>Опыт работы</b>`,
    ``,
    `Сейчас: <b>${escapeHtml(labelFromSingle(user.experience, EXPERIENCE_OPTIONS, 'Любой'))}</b>`,
    ``,
    `<i>Вакансии, требующие заметно больше лет опыта, будут автоматически скрываться (на Djinni и DOU фильтр передаётся прямо на сайт).</i>`
  ].join('\n');
}

function buildExperienceKeyboard(user) {
  const rows = [];
  for (let i = 0; i < EXPERIENCE_OPTIONS.length; i += 2) {
    rows.push(
      EXPERIENCE_OPTIONS.slice(i, i + 2).map(opt => ({
        text: `${String(user.experience) === opt.id ? '✅ ' : ''}${opt.label}`,
        callback_data: `exp:set:${opt.id}`
      }))
    );
  }
  rows.push([
    { text: `${user.experience === null || user.experience === undefined ? '✅ ' : ''}Любой опыт`, callback_data: 'exp:clear' },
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
    `<i>Годовые зарплаты ($60,000/yr), евро и гривны автоматически переводятся в месячные USD для точного сравнения.</i>`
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
    { text: '✏️ Ввести свою сумму', callback_data: 'action:custom_salary' },
    {
      text: user.onlyWithSalary ? '✅ Только с ЗП' : '⬜ Только с ЗП',
      callback_data: 'sal:toggle_only'
    }
  ]);
  rows.push([{ text: '⬅️ К фильтрам', callback_data: 'menu:filters' }]);

  return { inline_keyboard: rows };
}

function formatWorkModeMenu(user) {
  return [
    `🏢 <b>Формат работы</b>`,
    ``,
    `Сейчас: <b>${escapeHtml(labelFromList(user.workModes, WORK_MODE_OPTIONS, 'Любой'))}</b>`,
    ``,
    `<i>Можно выбрать один или несколько форматов (например, Remote + Hybrid).</i>`
  ].join('\n');
}

function buildWorkModeKeyboard(user) {
  const active = new Set(user.workModes || []);
  return {
    inline_keyboard: [
      ...WORK_MODE_OPTIONS.map(opt => ([{
        text: `${active.has(opt.id) ? '✅' : '⬜'} ${opt.label}`,
        callback_data: `wm:toggle:${opt.id}`
      }])),
      [
        { text: '🌐 Любой формат', callback_data: 'wm:clear' },
        { text: '⬅️ К фильтрам', callback_data: 'menu:filters' }
      ]
    ]
  };
}

function formatRegionsMenu(user) {
  return [
    `🌍 <b>Регион / Локация</b>`,
    ``,
    `Сейчас: <b>${escapeHtml(labelFromList(user.regions, REGION_OPTIONS, 'Любой'))}</b>`,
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

function formatEnglishMenu(user) {
  return [
    `🗣 <b>Уровень английского</b>`,
    ``,
    `Твой уровень: <b>${escapeHtml(labelFromSingle(user.englishLevel, ENGLISH_OPTIONS, 'Любой'))}</b>`,
    ``,
    `<i>Вакансии, требующие более высокий уровень английского, будут автоматически отфильтрованы (на Djinni фильтр передаётся прямо в поиск).</i>`
  ].join('\n');
}

function buildEnglishKeyboard(user) {
  return {
    inline_keyboard: [
      ...ENGLISH_OPTIONS.map(opt => ([{
        text: `${user.englishLevel === opt.id ? '✅ ' : ''}${opt.label}`,
        callback_data: `eng:set:${opt.id}`
      }])),
      [
        { text: `${!user.englishLevel ? '✅ ' : ''}Любой уровень`, callback_data: 'eng:clear' },
        { text: '⬅️ К фильтрам', callback_data: 'menu:filters' }
      ]
    ]
  };
}

function formatEmploymentMenu(user) {
  return [
    `💼 <b>Тип занятости</b>`,
    ``,
    `Сейчас: <b>${escapeHtml(labelFromList(user.employmentTypes, EMPLOYMENT_OPTIONS, 'Любая'))}</b>`,
    ``,
    `<i>Выбери подходящие типы занятости (можно несколько).</i>`
  ].join('\n');
}

function buildEmploymentKeyboard(user) {
  const active = new Set(user.employmentTypes || []);
  const rows = [];
  for (let i = 0; i < EMPLOYMENT_OPTIONS.length; i += 2) {
    rows.push(
      EMPLOYMENT_OPTIONS.slice(i, i + 2).map(opt => ({
        text: `${active.has(opt.id) ? '✅' : '⬜'} ${opt.label}`,
        callback_data: `emp:toggle:${opt.id}`
      }))
    );
  }
  rows.push([
    { text: '🌐 Любая занятость', callback_data: 'emp:clear' },
    { text: '⬅️ К фильтрам', callback_data: 'menu:filters' }
  ]);
  return { inline_keyboard: rows };
}

function formatFreshnessMenu(user) {
  return [
    `📆 <b>Свежесть вакансий</b>`,
    ``,
    `Показывать опубликованные: <b>${escapeHtml(labelFromSingle(user.maxAgeDays, AGE_OPTIONS, 'За всё время'))}</b>`,
    ``,
    `<i>Отсеивает старые вакансии, чтобы ты откликался среди первых.</i>`
  ].join('\n');
}

function buildFreshnessKeyboard(user) {
  const btns = AGE_OPTIONS.map(opt => ({
    text: `${(user.maxAgeDays || 0) === opt.id ? '✅ ' : ''}${opt.label}`,
    callback_data: `age:set:${opt.id}`
  }));
  return {
    inline_keyboard: [
      btns.slice(0, 3),
      btns.slice(3),
      [{ text: '⬅️ К фильтрам', callback_data: 'menu:filters' }]
    ]
  };
}

function formatJobLanguageMenu(user) {
  return [
    `🌐 <b>Язык описания вакансии</b>`,
    ``,
    `Сейчас: <b>${escapeHtml(labelFromSingle(user.jobLanguage, LANG_OPTIONS, 'Любой язык'))}</b>`,
    ``,
    `<i>Удобно, если хочешь видеть только локальные вакансии на украинском/русском или только англоязычные.</i>`
  ].join('\n');
}

function buildJobLanguageKeyboard(user) {
  return {
    inline_keyboard: [
      LANG_OPTIONS.map(opt => ({
        text: `${(user.jobLanguage || 'any') === opt.id ? '✅ ' : ''}${opt.label}`,
        callback_data: `lang:set:${opt.id}`
      })),
      [{ text: '⬅️ К фильтрам', callback_data: 'menu:filters' }]
    ]
  };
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

  const customEx = user.excludeWords.filter(w => !presetLower.has(w.toLowerCase()));
  for (let i = 0; i < customEx.length; i += 2) {
    rows.push(
      customEx.slice(i, i + 2).map((word) => {
        const idx = user.excludeWords.indexOf(word);
        return { text: `❌ ${word}`, callback_data: `ex:rm:${idx}` };
      })
    );
  }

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
      : `Сейчас Djinni ищет автоматически по всем твоим фильтрам выше (слова, опыт, английский, зарплата, формат).`,
    ``,
    `<i>При желании можно вставить свою ссылку поиска с djinni.co/jobs/.</i>`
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
  CATEGORY_OPTIONS,
  KEYWORD_PRESETS,
  EXCLUDE_PRESETS,
  LEVEL_OPTIONS,
  EXPERIENCE_OPTIONS,
  ENGLISH_OPTIONS,
  WORK_MODE_OPTIONS,
  EMPLOYMENT_OPTIONS,
  SALARY_OPTIONS,
  REGION_OPTIONS,
  AGE_OPTIONS,
  LANG_OPTIONS,
  formatJobCard,
  buildJobKeyboard,
  formatDashboard,
  buildMainMenuKeyboard,
  formatSourcesMenu,
  buildSourcesKeyboard,
  formatFiltersMenu,
  buildFiltersKeyboard,
  formatCategoriesMenu,
  buildCategoriesKeyboard,
  formatKeywordsMenu,
  buildKeywordsKeyboard,
  formatLevelsMenu,
  buildLevelsKeyboard,
  formatExperienceMenu,
  buildExperienceKeyboard,
  formatSalaryMenu,
  buildSalaryKeyboard,
  formatWorkModeMenu,
  buildWorkModeKeyboard,
  formatRegionsMenu,
  buildRegionsKeyboard,
  formatEnglishMenu,
  buildEnglishKeyboard,
  formatEmploymentMenu,
  buildEmploymentKeyboard,
  formatFreshnessMenu,
  buildFreshnessKeyboard,
  formatJobLanguageMenu,
  buildJobLanguageKeyboard,
  formatExcludeMenu,
  buildExcludeKeyboard,
  formatDjinniFilterMenu,
  buildDjinniFilterKeyboard,
  formatHealthReport,
  buildWorkUaUrl,
  buildRobotaUaUrl
};
