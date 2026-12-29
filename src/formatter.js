const { escapeHtml } = require('./utils');
const { SOURCES } = require('./sources');

const CATEGORY_OPTIONS = [
  { id: 'frontend', label: '🎨 Frontend' },
  { id: 'backend', label: '⚙️ Backend' },
  { id: 'fullstack', label: '🧩 Fullstack' },
  { id: 'mobile', label: '📱 Mobile' },
  { id: 'qa', label: '🧪 QA / Тестер' },
  { id: 'devops', label: '☁️ DevOps' },
  { id: 'data', label: '🤖 Data / AI' },
  { id: 'design', label: '✏️ Дизайн UI/UX' },
  { id: 'pm', label: '📋 PM / Product' },
  { id: 'marketing', label: '📣 Маркетинг' },
  { id: 'sales', label: '🤝 Sales / Support' },
  { id: 'gamedev', label: '🎮 GameDev' }
];

// Smart role-specific tech tags so the user never has to type keywords manually
const ROLE_TECH_PRESETS = {
  frontend: ['React', 'Next.js', 'Vue', 'Angular', 'TypeScript', 'JavaScript', 'HTML', 'Tailwind'],
  backend: ['Node.js', 'Python', 'Java', '.NET', 'Go', 'PHP', 'Laravel', 'NestJS'],
  fullstack: ['React', 'Node.js', 'TypeScript', 'Next.js', 'Python', 'PostgreSQL', 'Vue', 'Laravel'],
  mobile: ['iOS', 'Android', 'Swift', 'Kotlin', 'Flutter', 'React Native'],
  qa: ['QA', 'Manual', 'Automation', 'Playwright', 'Selenium', 'Cypress'],
  devops: ['DevOps', 'AWS', 'Docker', 'Kubernetes', 'Terraform', 'Linux', 'CI/CD', 'Azure'],
  data: ['Python', 'Data', 'AI', 'ML', 'SQL', 'LLM', 'Analytics', 'PyTorch'],
  design: ['UI/UX', 'Figma', 'Product Design', 'Web Design', 'Motion', 'Graphic'],
  pm: ['Product Manager', 'Project Manager', 'Scrum', 'Business Analyst', 'Agile', 'Delivery'],
  marketing: ['Marketing', 'SEO', 'SMM', 'PPC', 'Target', 'Copywriting', 'Growth', 'Content'],
  sales: ['Sales', 'Support', 'Account Manager', 'Lead Generation', 'Customer Success', 'BDM'],
  gamedev: ['Unity', 'Unreal', 'C++', 'C#', 'Game Designer', '3D']
};

const DEFAULT_TECH_PRESETS = [
  'React', 'Node.js', 'TypeScript', 'Python',
  'Java', 'QA', 'DevOps', 'UI/UX',
  'Frontend', 'Backend', 'Fullstack', 'AI'
];

const EXCLUDE_PRESETS = [
  'Senior', 'Lead', 'PHP', '1C',
  'Gambling', 'Crypto', 'Sales', 'Office'
];

const WIZARD_LEVEL_PRESETS = [
  { id: 'intern', label: '🌱 Без опыта / Intern', levels: ['intern'], experience: '0' },
  { id: 'junior', label: '🐣 Junior (до 1 года)', levels: ['junior'], experience: '1' },
  { id: 'middle', label: '💼 Middle (1–3 года)', levels: ['middle'], experience: '2' },
  { id: 'senior', label: '🔥 Senior (3–5+ лет)', levels: ['senior'], experience: '3' },
  { id: 'lead', label: '👑 Lead / Staff (5+)', levels: ['lead'], experience: '5' },
  { id: 'any', label: '🌐 Любой уровень', levels: [], experience: null }
];

const WIZARD_FORMAT_PRESETS = [
  { id: 'remote_all', label: '🏠 Только удалёнка (весь мир)', workModes: ['remote'], regions: [] },
  { id: 'remote_ua_eu', label: '🏠 Удалёнка (Украина / Европа)', workModes: ['remote'], regions: ['ua', 'eu'] },
  { id: 'ua_any', label: '🇺🇦 Украина (любой формат)', workModes: [], regions: ['ua'] },
  { id: 'eu_any', label: '🇪🇺 Европа (любой формат)', workModes: [], regions: ['eu'] },
  { id: 'any', label: '🌍 Не важно — показывай всё', workModes: [], regions: [] }
];

const WIZARD_SALARY_OPTIONS = [0, 500, 1000, 2000, 3000, 4000];

const ENGLISH_OPTIONS = [
  { id: 'none', label: 'Не требуется' },
  { id: 'a2', label: 'A2 (Basic)' },
  { id: 'b1', label: 'B1 (Intermediate)' },
  { id: 'b2', label: 'B2 (Upper-Int)' },
  { id: 'c1', label: 'C1+ (Fluent)' }
];

const AGE_OPTIONS = [
  { id: 0, label: 'Любая' },
  { id: 1, label: 'За 24 часа' },
  { id: 3, label: 'За 3 дня' },
  { id: 7, label: 'За 7 дней' }
];

function getTechPresetsForUser(user) {
  const cats = user.categories || [];
  if (cats.length === 0) return DEFAULT_TECH_PRESETS;
  const set = new Set();
  for (const c of cats) {
    for (const tag of ROLE_TECH_PRESETS[c] || []) {
      set.add(tag);
    }
  }
  const list = [...set];
  return list.length > 0 ? list.slice(0, 12) : DEFAULT_TECH_PRESETS;
}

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

function buildWorkUaUrl(queries, categories) {
  const first = (queries && queries[0]) || (categories && categories[0]) || '';
  if (!first) return 'https://www.work.ua/jobs/';
  const slug = encodeURIComponent(String(first).trim().toLowerCase().replace(/\s+/g, '+'));
  return `https://www.work.ua/jobs-${slug}/`;
}

function buildRobotaUaUrl(queries, categories) {
  const first = (queries && queries[0]) || (categories && categories[0]) || '';
  if (!first) return 'https://robota.ua/zapros/ukraine';
  return `https://robota.ua/zapros/${encodeURIComponent(String(first).trim())}/ukraine`;
}

function summarizeUserProfile(user) {
  const parts = [];

  if (user.categories?.length) {
    const names = user.categories.map(id => CATEGORY_OPTIONS.find(c => c.id === id)?.label || id);
    parts.push(`📂 <b>Профессия:</b> ${escapeHtml(names.join(', '))}`);
  }
  if (user.queries?.length) {
    parts.push(`🏷 <b>Стек:</b> ${user.queries.map(q => `<code>${escapeHtml(q)}</code>`).join(' ')}`);
  }

  const lvlPreset = WIZARD_LEVEL_PRESETS.find(
    p => p.id !== 'any' && user.levels?.includes(p.id)
  );
  if (lvlPreset) {
    parts.push(`🎯 <b>Уровень:</b> ${escapeHtml(lvlPreset.label)}`);
  }

  const formatBits = [];
  if (user.workModes?.includes('remote')) formatBits.push('Удалёнка');
  if (user.workModes?.includes('hybrid')) formatBits.push('Гибрид');
  if (user.workModes?.includes('office')) formatBits.push('Офис');
  if (user.regions?.includes('ua')) formatBits.push('Украина');
  if (user.regions?.includes('eu')) formatBits.push('Европа');
  if (user.regions?.includes('us')) formatBits.push('США');
  if (formatBits.length > 0) {
    parts.push(`📍 <b>Формат:</b> ${escapeHtml(formatBits.join(' · '))}`);
  }

  if (user.minSalary > 0) {
    parts.push(`💰 <b>Зарплата:</b> от $${user.minSalary}/мес`);
  }

  if (user.englishLevel) {
    const eng = ENGLISH_OPTIONS.find(e => e.id === user.englishLevel)?.label || user.englishLevel;
    parts.push(`🗣 <b>Английский:</b> ${escapeHtml(eng)}`);
  }

  if (user.maxAgeDays > 0) {
    const age = AGE_OPTIONS.find(a => a.id === user.maxAgeDays)?.label || `${user.maxAgeDays} дн`;
    parts.push(`📆 <b>Свежесть:</b> ${escapeHtml(age)}`);
  }

  if (user.excludeWords?.length) {
    parts.push(`🚫 <b>Скрыто:</b> ${user.excludeWords.map(w => `<code>-${escapeHtml(w)}</code>`).join(' ')}`);
  }

  return parts;
}

// ==================== JOB CARD ====================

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
      .slice(0, 5)
      .map(t => `#${String(t).replace(/[^a-zA-Z0-9а-яА-ЯіїєґІЇЄҐ_]+/g, '')}`)
      .filter(t => t.length > 1)
      .join(' ');
    if (tagLine) lines.push(`<code>${escapeHtml(tagLine)}</code>`);
  }

  if (job.description) {
    const clean = job.description.trim();
    const truncated = clean.length > 340 ? clean.slice(0, 337).trimEnd() + '...' : clean;
    lines.push(`\n${escapeHtml(truncated)}`);
  }

  return lines.join('\n');
}

function buildJobKeyboard(job, shortId) {
  const row = [];
  if (job.url && /^https?:\/\//i.test(job.url)) {
    row.push({ text: '🔗 Откликнуться', url: job.url });
  }
  if (shortId) {
    row.push({ text: '⭐ Сохранить', callback_data: `save:${shortId}` });
  }
  return { inline_keyboard: row.length > 0 ? [row] : [] };
}

// ==================== CLEAN MAIN DASHBOARD (ONLY 6 BUTTONS) ====================

function formatDashboard(user) {
  const status = user.active ? '🟢 Поиск активен' : '⏸ На паузе';
  const summary = summarizeUserProfile(user);

  const lines = [
    `🤖 <b>JobRadar</b>  ·  ${status}`,
    ``
  ];

  if (summary.length > 0) {
    lines.push(...summary);
  } else {
    lines.push(`<i>Поиск ещё не настроен. Нажми кнопку ниже — займёт 15 секунд, писать ничего не придётся!</i>`);
  }

  lines.push(``);
  lines.push(`🌐 Площадки: <b>${user.enabledSources.length} из ${SOURCES.length}</b>`);
  if (user.stats?.lastCheckedAt) {
    lines.push(`🕒 Проверка: <i>${formatRelativeTime(user.stats.lastCheckedAt)}</i>  ·  📬 Прислано: <b>${user.stats.totalSent || 0}</b>`);
  }

  return lines.join('\n');
}

function buildMainMenuKeyboard(user) {
  const toggleBtn = user.active
    ? { text: '⏸ Пауза', callback_data: 'action:pause' }
    : { text: '▶️ Включить', callback_data: 'action:resume' };

  return {
    inline_keyboard: [
      [
        { text: '✨ Настроить поиск', callback_data: 'wiz:1' },
        { text: '🔄 Найти сейчас', callback_data: 'action:check_now' }
      ],
      [
        { text: `🌐 Площадки (${user.enabledSources.length})`, callback_data: 'menu:sources' },
        { text: `⭐ Избранное (${user.savedJobs.length})`, callback_data: 'menu:saved' }
      ],
      [
        toggleBtn,
        { text: '⚙️ Ещё...', callback_data: 'menu:more' }
      ]
    ]
  };
}

// ==================== 5-STEP GUIDED WIZARD (ZERO TYPING) ====================

function formatWizardStep1(user) {
  const selected = (user.categories || [])
    .map(id => CATEGORY_OPTIONS.find(c => c.id === id)?.label || id);

  return [
    `<b>Шаг 1 из 5 · Кем хочешь работать?</b>`,
    ``,
    selected.length > 0
      ? `Выбрано: <b>${escapeHtml(selected.join(', '))}</b>`
      : `Выбери одно или несколько направлений:`,
    ``,
    `<i>Нажимай на кнопки и потом жми «Далее ➡️».</i>`
  ].join('\n');
}

function buildWizardStep1Keyboard(user) {
  const active = new Set(user.categories || []);
  const rows = [];
  for (let i = 0; i < CATEGORY_OPTIONS.length; i += 2) {
    rows.push(
      CATEGORY_OPTIONS.slice(i, i + 2).map(opt => ({
        text: `${active.has(opt.id) ? '✅ ' : ''}${opt.label}`,
        callback_data: `wiz1:cat:${opt.id}`
      }))
    );
  }
  rows.push([
    { text: '⬅️ Меню', callback_data: 'menu:main' },
    { text: 'Далее ➡️', callback_data: 'wiz:2' }
  ]);
  return { inline_keyboard: rows };
}

function formatWizardStep2(user) {
  const selected = user.queries || [];
  return [
    `<b>Шаг 2 из 5 · Какие технологии / навыки?</b>`,
    ``,
    selected.length > 0
      ? `Выбрано: ${selected.map(q => `<code>${escapeHtml(q)}</code>`).join(' ')}`
      : `Выбери нужные теги (или просто пропусти):`,
    ``,
    `<i>Список подобран под твою профессию — писать вручную не нужно.</i>`
  ].join('\n');
}

function buildWizardStep2Keyboard(user) {
  const presets = getTechPresetsForUser(user);
  const activeLower = new Set((user.queries || []).map(q => q.toLowerCase()));
  const rows = [];

  for (let i = 0; i < presets.length; i += 3) {
    rows.push(
      presets.slice(i, i + 3).map(tag => ({
        text: `${activeLower.has(tag.toLowerCase()) ? '✅ ' : ''}${tag}`,
        callback_data: `wiz2:tag:${tag}`
      }))
    );
  }

  rows.push([
    { text: '⬅️ Назад', callback_data: 'wiz:1' },
    { text: (user.queries || []).length > 0 ? 'Далее ➡️' : 'Пропустить ➡️', callback_data: 'wiz:3' }
  ]);
  return { inline_keyboard: rows };
}

function formatWizardStep3() {
  return [
    `<b>Шаг 3 из 5 · Твой уровень и опыт?</b>`,
    ``,
    `Нажми один вариант — бот сам настроит и грейд, и опыт:`
  ].join('\n');
}

function buildWizardStep3Keyboard(user) {
  const rows = WIZARD_LEVEL_PRESETS.map(p => {
    const isSelected = p.id === 'any'
      ? (user.levels || []).length === 0
      : (user.levels || []).includes(p.id);
    return [{
      text: `${isSelected ? '✅ ' : ''}${p.label}`,
      callback_data: `wiz3:lvl:${p.id}`
    }];
  });
  rows.push([{ text: '⬅️ Назад', callback_data: 'wiz:2' }]);
  return { inline_keyboard: rows };
}

function formatWizardStep4() {
  return [
    `<b>Шаг 4 из 5 · Формат работы и регион?</b>`,
    ``,
    `Выбери, как и где тебе удобно работать:`
  ].join('\n');
}

function buildWizardStep4Keyboard() {
  const rows = WIZARD_FORMAT_PRESETS.map(p => ([{
    text: p.label,
    callback_data: `wiz4:fmt:${p.id}`
  }]));
  rows.push([{ text: '⬅️ Назад', callback_data: 'wiz:3' }]);
  return { inline_keyboard: rows };
}

function formatWizardStep5() {
  return [
    `<b>Шаг 5 из 5 · Минимальная зарплата?</b>`,
    ``,
    `Последний шаг! Выбери минимум в месяц (вакансии без указанной ЗП тоже останутся видны):`
  ].join('\n');
}

function buildWizardStep5Keyboard(user) {
  const rows = [];
  const btns = WIZARD_SALARY_OPTIONS.map(val => ({
    text: `${user.minSalary === val ? '✅ ' : ''}${val === 0 ? 'Любая' : `От $${val}`}`,
    callback_data: `wiz5:sal:${val}`
  }));
  for (let i = 0; i < btns.length; i += 2) {
    rows.push(btns.slice(i, i + 2));
  }
  rows.push([{ text: '⬅️ Назад', callback_data: 'wiz:4' }]);
  return { inline_keyboard: rows };
}

// ==================== OPTIONAL "MORE" MENU ====================

function formatMoreMenu(user) {
  const eng = ENGLISH_OPTIONS.find(e => e.id === user.englishLevel)?.label || 'Любой';
  const age = AGE_OPTIONS.find(a => a.id === user.maxAgeDays)?.label || 'Любая';
  const ex = user.excludeWords?.length ? user.excludeWords.join(', ') : 'нет';

  return [
    `⚙️ <b>Дополнительные настройки</b>`,
    ``,
    `🗣 Английский: <b>${escapeHtml(eng)}</b>`,
    `📆 Свежесть: <b>${escapeHtml(age)}</b>`,
    `🚫 Скрытые слова: <code>${escapeHtml(ex)}</code>`,
    `💰 Только с указанной ЗП: <b>${user.onlyWithSalary ? 'Да ✅' : 'Нет'}</b>`,
    ``,
    `<i>Эти параметры необязательны — меняй только если нужно.</i>`
  ].join('\n');
}

function buildMoreKeyboard(user) {
  return {
    inline_keyboard: [
      [
        { text: '🗣 Английский', callback_data: 'more:english' },
        { text: '📆 Свежесть', callback_data: 'more:age' }
      ],
      [
        { text: '🚫 Скрыть лишнее', callback_data: 'more:exclude' },
        { text: user.onlyWithSalary ? '💰 Только с ЗП ✅' : '💰 Только с ЗП', callback_data: 'more:toggle_only_sal' }
      ],
      [
        { text: '🔎 Work.ua', url: buildWorkUaUrl(user.queries, user.categories) },
        { text: '🔎 Robota.ua', url: buildRobotaUaUrl(user.queries, user.categories) }
      ],
      [
        { text: '📊 Статус площадок', callback_data: 'menu:health' },
        { text: '🗑 Сбросить всё', callback_data: 'more:reset' }
      ],
      [
        { text: '⬅️ Главное меню', callback_data: 'menu:main' }
      ]
    ]
  };
}

function buildEnglishKeyboard(user) {
  return {
    inline_keyboard: [
      ...ENGLISH_OPTIONS.map(opt => ([{
        text: `${user.englishLevel === opt.id ? '✅ ' : ''}${opt.label}`,
        callback_data: `eng:set:${opt.id}`
      }])),
      [
        { text: `${!user.englishLevel ? '✅ ' : ''}Любой`, callback_data: 'eng:clear' },
        { text: '⬅️ Назад', callback_data: 'menu:more' }
      ]
    ]
  };
}

function buildAgeKeyboard(user) {
  return {
    inline_keyboard: [
      AGE_OPTIONS.slice(0, 2).map(o => ({
        text: `${(user.maxAgeDays || 0) === o.id ? '✅ ' : ''}${o.label}`,
        callback_data: `age:set:${o.id}`
      })),
      AGE_OPTIONS.slice(2).map(o => ({
        text: `${(user.maxAgeDays || 0) === o.id ? '✅ ' : ''}${o.label}`,
        callback_data: `age:set:${o.id}`
      })),
      [{ text: '⬅️ Назад', callback_data: 'menu:more' }]
    ]
  };
}

function buildExcludeKeyboard(user) {
  const active = new Set((user.excludeWords || []).map(w => w.toLowerCase()));
  const rows = [];
  for (let i = 0; i < EXCLUDE_PRESETS.length; i += 2) {
    rows.push(
      EXCLUDE_PRESETS.slice(i, i + 2).map(word => ({
        text: `${active.has(word.toLowerCase()) ? '🚫 ' : ''}${word}`,
        callback_data: `ex:toggle:${word}`
      }))
    );
  }
  rows.push([
    { text: '🗑 Очистить', callback_data: 'ex:clear' },
    { text: '⬅️ Назад', callback_data: 'menu:more' }
  ]);
  return { inline_keyboard: rows };
}

// ==================== SOURCES & HEALTH ====================

function formatSourcesMenu(user) {
  return [
    `🌐 <b>Площадки (${user.enabledSources.length} из ${SOURCES.length})</b>`,
    ``,
    `Нажимай, чтобы включать или отключать нужные сайты:`
  ].join('\n');
}

function buildSourcesKeyboard(user) {
  const rows = [];
  for (let i = 0; i < SOURCES.length; i += 2) {
    rows.push(
      SOURCES.slice(i, i + 2).map(src => ({
        text: `${user.enabledSources.includes(src.id) ? '✅' : '⬜'} ${src.emoji} ${src.name}`,
        callback_data: `src:toggle:${src.id}`
      }))
    );
  }
  rows.push([
    { text: '✅ Все', callback_data: 'src:preset:all' },
    { text: '🇺🇦 Украина', callback_data: 'src:preset:ua' },
    { text: '🌍 Remote', callback_data: 'src:preset:global' }
  ]);
  rows.push([{ text: '⬅️ Главное меню', callback_data: 'menu:main' }]);
  return { inline_keyboard: rows };
}

function formatHealthReport(user, sourceHealth) {
  const lines = [`📊 <b>Статус площадок</b>\n`];
  for (const src of SOURCES) {
    const enabled = user.enabledSources.includes(src.id);
    const h = sourceHealth[src.id];
    let state = '⚪ ещё не проверялась';
    if (!enabled) state = '⏸ выключена';
    else if (h) state = h.ok ? `🟢 OK (${h.count} вак., ${h.ms}ms)` : `🔴 Ошибка`;
    lines.push(`${src.emoji} <b>${src.name}</b>: ${state}`);
  }
  lines.push(`\n<i>Work.ua и Robota.ua защищены Cloudflare — для них есть быстрые кнопки в «⚙️ Ещё...».</i>`);
  return lines.join('\n');
}

module.exports = {
  WIZARD_LEVEL_PRESETS,
  WIZARD_FORMAT_PRESETS,
  formatJobCard,
  buildJobKeyboard,
  formatDashboard,
  buildMainMenuKeyboard,
  formatWizardStep1,
  buildWizardStep1Keyboard,
  formatWizardStep2,
  buildWizardStep2Keyboard,
  formatWizardStep3,
  buildWizardStep3Keyboard,
  formatWizardStep4,
  buildWizardStep4Keyboard,
  formatWizardStep5,
  buildWizardStep5Keyboard,
  formatMoreMenu,
  buildMoreKeyboard,
  buildEnglishKeyboard,
  buildAgeKeyboard,
  buildExcludeKeyboard,
  formatSourcesMenu,
  buildSourcesKeyboard,
  formatHealthReport
};
