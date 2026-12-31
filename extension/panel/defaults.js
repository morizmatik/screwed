// Общие настройки для панели, фонового скрипта и content script (хранятся в chrome.storage.local)
const SCREWED_DEFAULTS = {
  speed: 0.8,    // базовая скорость (на шкале отмечена сердечком — так звучит удачнее всего)
  chewAmt: 0.15, // жевание плёнки, 0..1 (0 — выключено); 15% тоже отмечены сердечком
  tone: 0.4,     // «тёмный» lowpass, 0..1.5; 40% отмечены сердечком
  noise: 0,      // шум эфира — дополнительный эффект
  reverb: 0.1,   // реверб, 0..1 (0 — выключен); 10% — сердечко, как в пресете «по умолчанию» (решение автора)
  ambience: 'rain', ambienceVolume: 0,
  texture: 'vinyl', textureVolume: 0,
  warmth: 0,     // насыщение плёнки
  chorus: 0, radio: 0, phaser: 0, bitcrusher: 0, tremolo: 0,
  trunk: 0, highPass: 0, lofiTape: 0,
  bass: 0,       // −1..1, поправка к автоматической полке
  echo: 0,       // ритмическое эхо независимо от чопов
  orbit: 0,      // движение в наушниках (8D)
  wall: 0,       // «из-за стены», 0..1 (0 — выключен); по умолчанию выключен, пока автор не послушал
  glitch: 0,     // сбой: редкие микро-повторы, как у старой плёнки; кнопка в три ступени – 0, x1 (0.34), x2 (0.67), x3 (1), см. SCREWED_GLITCH_LEVELS; по умолчанию выключен, пока автор не послушал
  adSkip: false, // перемотка рекламы: пока в плеере идёт реклама, она крутится на максимальной скорости без звука; выключена, пока автор не проверил на живом YouTube
  chop: false,   // чопы и эхо в ритм: включены или нет
  drift: true,   // плавающий тон: тембр медленно и случайно гуляет, как скорость у жевания
  level: false,  // ровная громкость: мягкий компрессор выравнивает тихое и громкое; по умолчанию выключена (решение автора)
  videoFx: false,// видео-эффекты поверх играющего видео, по умолчанию выключены
  videoBlend: true,    // сглаживание кросс-фейдом между кадрами (заметно на замедлении)
  videoGrade: 0.6,     // тёплая плёночная градация
  videoGrain: 0.5,     // зерно
  videoVignette: 0.45, // виньетка
  videoWobble: 0.5,    // лёгкое дрожание
  videoPulse: 0.5,     // пульс под бит
  videoBass: 0.5,      // реакция на бас (яркость + лёгкий зум)
  videoMid: 0.3,       // реакция на середину (дрожание)
  videoHigh: 0.3,      // реакция на верхи (зерно)
  // ASCII-режим: видео превращается в светящиеся символы поверх затемнённого кадра.
  // По умолчанию выключен, пока автор не посмотрел, как это выглядит на клипах.
  videoAscii: false,
  videoAsciiRows: 36,      // символов по высоте кадра: больше — мельче и плотнее
  videoAsciiSet: 'dense',  // набор: dense (мелкая крупа), cinema (крупные знаки), data (цифры и знаки)
  videoAsciiGlow: 0.5,     // свечение вокруг символов
  videoAsciiBg: 0.4,      // сколько видно видео под символами (0 — чёрный фон)
  videoAsciiBgReact: 0.4, // насколько фон под символами выглядывает на бас/середину/верхи
  videoAsciiCool: 0.35,    // холодный оттенок символов: 0 — цвет только из кадра, 1 — циан
  videoAsciiScatter: 0.5, // разброс: символы гуляют внутри клеток, поле не выглядит решёткой
  videoAsciiContrast: 1.25, // контраст яркости: выше — больше пустого места в тенях, ниже — ровнее
  videoAsciiGamma: 1.4,   // гамма: выше — тени пустеют, светлое остаётся (для светлых клипов)
  videoAsciiFloor: 0.12,    // порог: ниже него клетка пустая, а не забита мелкими знаками
  sites: {},     // сайты, на которых эффект включён: { 'https://music.yandex.ru': true }
  lang: 'auto',  // язык интерфейса: auto — как у браузера
};

const SCREWED_AMBIENCES = Object.freeze(['rain', 'cafe', 'sea', 'train', 'city']);

const SCREWED_TEXTURES = Object.freeze(['vinyl', 'dusty', 'cassette', 'static', 'projector', 'pink', 'brown']);

// Начальная сила только при первом добавлении. Ноль на ручке не убирает строку.
const SCREWED_EXTRA_LEVELS = Object.freeze({
  noise: 0.3, warmth: 0.25, bass: 0.2, echo: 0.15, orbit: 0.35, wall: 0.25,
  chorus: 0.35, radio: 0.55, phaser: 0.35, bitcrusher: 0.3, tremolo: 0.35,
  trunk: 0.55, highPass: 0.5, lofiTape: 0.4,
});
const SCREWED_EXTRAS = Object.freeze(Object.keys(SCREWED_EXTRA_LEVELS));

// У тона сохраняем прежний ключ и его звучание. Остальные ручки изначально статичны.
const SCREWED_DRIFT_RANGES = Object.freeze(['chewAmt', 'tone', ...SCREWED_EXTRAS, 'reverb', 'ambienceVolume', 'textureVolume']);
const screwedDriftKey = id => id === 'tone' ? 'drift' : id + 'Drift';
const SCREWED_DRIFT_DEFAULTS = Object.freeze(Object.fromEntries(
  SCREWED_DRIFT_RANGES.filter(id => id !== 'tone').map(id => [screwedDriftKey(id), false])
));
Object.assign(SCREWED_DEFAULTS, SCREWED_DRIFT_DEFAULTS);

// В старых настройках и пресетах нет списка, но «Из-за стены» уже мог звучать.
function screwedEffectOrder(s) {
  const order = Array.isArray(s.effectOrder) ? s.effectOrder.filter(k => SCREWED_EXTRAS.includes(k)) : [];
  return [...new Set([...order, ...SCREWED_EXTRAS.filter(k => s[k])])];
}

// ---------- пресеты ----------
// Пресет – набор значений всех ручек эффекта (не трогает сайты и язык), применяется одним действием.
// i18n – ключ названия в i18n.js. Активным считается пресет, у которого все значения совпали с текущими.
const SCREWED_PRESETS = [
  { id: 'default', i18n: 'presetHeart', desc: 'presetDescHeart', icon: 'heart', values: { speed: 0.8, chewAmt: 0.15, tone: 0.4, noise: 0, reverb: 0.1, wall: 0, glitch: 0, chop: false, drift: true } },
  { id: 'slowed', i18n: 'presetSlowed', desc: 'presetDescSlowed', values: { speed: 0.8, chewAmt: 0, tone: 0.4, noise: 0, reverb: 0.4, wall: 0, glitch: 0, chop: false, drift: false } },
  { id: 'radio', i18n: 'presetRadio', desc: 'presetDescRadio', icon: 'radio', values: { speed: 1, chewAmt: 0.1, tone: 0.7, noise: 0.8, reverb: 0, wall: 0, glitch: 0, chop: false, drift: false } },
  { id: 'tape', i18n: 'presetTape', desc: 'presetDescTape', icon: 'tape', values: { speed: 0.9, chewAmt: 0.5, tone: 0.5, noise: 0.3, reverb: 0.15, wall: 0, glitch: 0, chop: false, drift: true } },
  { id: 'chopped', i18n: 'presetChop', desc: 'presetDescChop', values: { speed: 0.7, chewAmt: 0, tone: 0, noise: 0, reverb: 0, wall: 0, glitch: 0, chop: true, drift: false } },
  { id: 'glitch', i18n: 'presetGlitch', desc: 'presetDescGlitch', icon: 'glitch', values: { speed: 0.75, chewAmt: 0.1, tone: 0.8, noise: 0.6, reverb: 0, wall: 0, glitch: 0.67, chop: true, drift: false } },
  { id: 'background', i18n: 'presetBackground', desc: 'presetDescBg', values: { speed: 0.8, chewAmt: 0.2, tone: 1, noise: 0.5, reverb: 0.1, wall: 0, glitch: 0, chop: false, drift: true } },
  { id: 'dream', i18n: 'presetDream', desc: 'presetDescDream', values: { speed: 0.8, chewAmt: 0.05, tone: 0.9, noise: 0.3, reverb: 0.9, wall: 0, glitch: 0, chop: false, drift: true } },
];

// В старых настройках пустое имя отключало фон даже при ненулевой громкости.
// Винил был отдельным переключателем с фиксированным усилением 0.2.
function screwedLayers(s) {
  const hasAmbience = SCREWED_AMBIENCES.includes(s.ambience);
  const hasTexture = SCREWED_TEXTURES.includes(s.texture);
  return {
    ambience: hasAmbience ? s.ambience : SCREWED_DEFAULTS.ambience,
    ambienceVolume: hasAmbience ? s.ambienceVolume ?? 0.25 : 0,
    texture: hasTexture ? s.texture : SCREWED_DEFAULTS.texture,
    textureVolume: s.textureVolume ?? (s.vinyl ? 0.2 : 0),
  };
}

function screwedPresetSettings(preset) {
  const values = { ...SCREWED_DRIFT_DEFAULTS, ...preset.values, ...screwedLayers(preset.values) };
  delete values.vinyl;
  delete values.preservePitch;
  for (const key of SCREWED_EXTRAS) values[key] ??= 0;
  return { ...values, effectOrder: screwedEffectOrder(values) };
}

function screwedPresetActive(preset, s) {
  const values = screwedPresetSettings(preset);
  // Сравниваем звук. Выбор беззвучного слоя и порядок ручек не меняют его.
  return Object.entries(values).every(([k, v]) => {
    if (k === 'effectOrder' || ((k === 'ambience' || k === 'texture') && !values[k + 'Volume'])) return true;
    return typeof v === 'number' ? Math.abs(s[k] - v) < 0.005 : s[k] === v;
  });
}

// Свои пресеты: список { id, name, values } в chrome.storage.local под ключом userPresets.
// Не входят в SCREWED_DEFAULTS, чтобы «Сброс» их не стирал. Окружение, текстура и «стена» остаются локальными.
const SCREWED_USER_PRESETS_KEY = 'userPresets';
const SCREWED_USER_PRESETS_MAX = 6;
const SCREWED_USER_PRESET_NAME_MAX = 16;

// значения ручек из текущих настроек (без сайтов и языка)
function screwedPresetValues(s) {
  const out = screwedLayers(s);
  for (const k of [...Object.keys(SCREWED_PRESETS[0].values), ...SCREWED_EXTRAS]) out[k] = s[k];
  for (const key of Object.keys(SCREWED_DRIFT_DEFAULTS)) out[key] = !!s[key];
  out.effectOrder = screwedEffectOrder(s);
  return out;
}

// список с добавленным пресетом или null, если имя пустое или список полон (исходный не меняется)
function screwedUserPresetsWith(list, name, s) {
  const clean = String(name).trim().slice(0, SCREWED_USER_PRESET_NAME_MAX);
  if (!clean || list.length >= SCREWED_USER_PRESETS_MAX) return null;
  return [...list, { id: `u${Date.now().toString(36)}${list.length}`, name: clean, values: screwedPresetValues(s) }];
}

function screwedUserPresetsWithout(list, id) {
  return list.filter(p => p.id !== id);
}

// ---------- сайты ----------
// Эффект работает там, где сошлись два условия: на вкладке открыта панель (ключ tab:<номер вкладки>,
// его ведёт background.js) и сайт есть в sites — на нём пользователь эффект включил.
// Сайт — источник (origin) верхней страницы.
function screwedSite(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.origin : null;
  } catch (e) {
    return null;
  }
}

// тот же список с добавленным или убранным сайтом (исходный не меняется)
function screwedSitesWith(sites, site, on) {
  const out = { ...sites };
  if (on) out[site] = true;
  else delete out[site];
  return out;
}

// ---------- настройки в ссылке «Поделиться» ----------
// Короткий код: s70-c50-t20-w1-n60 — скорость 70%, жевание 50%, тёмный тон 20%,
// плавающий тон включён (w0 — выключен), шум 60%. Реверб (r40) и сбой (g30) дописываются, только если включены.
// Чопы (d1) дописываются, только если включены: версии до 0.12 незнакомую часть кода не понимают.
// Версии до 0.14 не понимают и w с n — у них ссылка откроет трек без настроек, пока Chrome их не обновит.
// Кладём его после # (браузер сохраняет эту часть даже при перенаправлениях сервера),
// а если у страницы уже есть своя часть после #, — обычным параметром ?screwed=.
const SCREWED_PARAM = 'screwed';

// Сбой – кнопка в три ступени, как таймер сна: выкл → x1 → x2 → x3 → выкл. В хранилище и в ссылке – доля 0..1
// с двумя знаками (ссылка пишет проценты, 0.34 и 0.67 возвращаются из неё точно). Любое старое значение
// (ползунок до 0.17, кнопка «вкл = 1» до этой версии) – ближайшая ступень: прежний включённый сбой – x3.
const SCREWED_GLITCH_LEVELS = [0, 0.34, 0.67, 1];
const screwedGlitchLevel = v => (!(v > 0) ? 0 : v < 0.5 ? 1 : v < 0.84 ? 2 : 3);
const screwedGlitchSnap = v => SCREWED_GLITCH_LEVELS[screwedGlitchLevel(v)];

function screwedShareCode(s) {
  const p = v => Math.round(v * 100);
  return `s${p(s.speed)}-c${p(s.chewAmt)}-t${p(s.tone)}-w${s.drift ? 1 : 0}-n${p(s.noise)}${s.reverb > 0 ? `-r${p(s.reverb)}` : ''}${s.glitch > 0 ? `-g${p(s.glitch)}` : ''}${s.chop ? '-d1' : ''}`;
}

function screwedParseCode(code) {
  // ссылка без чопов, реверба и сбоя выключает их и у получателя; плавающий тон и шум из старых ссылок,
  // где их нет, остаются такими, как у получателя
  const out = { chop: false, reverb: 0, glitch: 0 };
  for (const part of String(code).split('-')) {
    // незнакомые буквы пропускаем: так ссылки из будущих версий с новыми настройками не ломаются
    const m = part.match(/^([a-z])(\d{1,3})$/);
    if (!m) return null;
    const n = Number(m[2]);
    if (m[1] === 's') out.speed = Math.min(1.5, Math.max(0.3, n / 100));
    if (m[1] === 'c') out.chewAmt = Math.min(1, n / 100);
    if (m[1] === 't') out.tone = Math.min(1.5, n / 100);
    if (m[1] === 'd') out.chop = n > 0;
    if (m[1] === 'w') out.drift = n > 0;
    if (m[1] === 'n') out.noise = Math.min(1, n / 100);
    if (m[1] === 'r') out.reverb = Math.min(1, n / 100);
    if (m[1] === 'g') out.glitch = screwedGlitchSnap(n / 100);
  }
  return 'speed' in out ? out : null;
}

const SCREWED_HASH_RE = new RegExp(`(^#|&)${SCREWED_PARAM}=([^&]*)`);

// убрать наш параметр из адреса страницы
function screwedStripUrl(href) {
  const u = new URL(href);
  u.searchParams.delete(SCREWED_PARAM);
  const hash = u.hash.replace(SCREWED_HASH_RE, '$1').replace(/^#&/, '#').replace(/&$/, '');
  u.hash = hash === '#' ? '' : hash;
  return u.href;
}

function screwedShareUrl(pageUrl, s) {
  const u = new URL(screwedStripUrl(pageUrl));
  const code = screwedShareCode(s);
  if (u.hash) u.searchParams.set(SCREWED_PARAM, code);
  else u.hash = `${SCREWED_PARAM}=${code}`;
  return u.href;
}

// Сайт (папка apps/site/, публичный репозиторий morizmatik/screwed, GitHub Pages). Ссылка «Поделиться» ведёт
// на <сайт>/<язык>/#to=…: языковая страница даёт превью ссылки, корень перебрасывает на страницу расширения
// extension/. У кого расширения нет, тот увидит там трек, настройки и кнопку установки; у кого есть – сразу
// попадёт на трек. Адрес трека и название идут после #, то есть на сервер не отправляются.
// Старые ссылки без языка (<сайт>/#to=…) продолжают работать. С пустым адресом ссылка ведёт прямо на сайт.
const SCREWED_LANDING = 'https://screwify.space/';

// У каждого языка свой адрес (…/ru/, …/en/): превью ссылки в мессенджерах берётся из разметки
// страницы, и так оно выходит на языке отправителя (в корне сайта теперь главная со своим превью).
const SCREWED_LANDING_LANGS = ['en', 'ru', 'zh', 'es', 'ar', 'fr'];

function screwedLandingUrl(shareUrl, track, lang) {
  if (!SCREWED_LANDING) return shareUrl;
  const params = new URLSearchParams({ to: shareUrl });
  if (track) params.set('track', track);
  const dir = SCREWED_LANDING_LANGS.includes(lang) ? `${lang}/` : '';
  return `${SCREWED_LANDING}${dir}#${params}`;
}

// открыта ли сейчас страница сайта, которой нужна метка установленного расширения:
// корень (через него идут ссылки «Поделиться») или страница расширения extension/; ?… и #… не важны
function screwedIsLanding(href) {
  if (!SCREWED_LANDING) return false;
  let u;
  try { u = new URL(href); } catch (e) { return false; }
  const page = u.origin + u.pathname;
  return page === SCREWED_LANDING || page === SCREWED_LANDING + 'extension/';
}

// настройки из адреса или null
function screwedReadUrl(href) {
  const u = new URL(href);
  const fromHash = u.hash.match(SCREWED_HASH_RE);
  const code = u.searchParams.get(SCREWED_PARAM) || (fromHash && decodeURIComponent(fromHash[2]));
  return code ? screwedParseCode(code) : null;
}

// Раньше у тона, жевания и стиля сайта были отдельные выключатели. Переносим старые
// настройки: выключенное жевание — это сила 0; сами ключи больше не нужны.
function screwedMigrate() {
  // 'on' был общим выключателем для всех вкладок; с 0.13 расширение включается по вкладкам.
  const obsolete = ['chew', 'pitch', 'preservePitch', 'siteTheme', 'on', 'sweep', 'vinylMode', 'vinyl'];
  chrome.storage.local.get([...obsolete, 'ambience', 'ambienceVolume', 'texture', 'textureVolume'], old => {
    const patch = {};
    if (old.chew === false) patch.chewAmt = 0;
    const layers = screwedLayers(old);
    if (!old.ambience || old.ambienceVolume == null) {
      patch.ambience = layers.ambience;
      patch.ambienceVolume = layers.ambienceVolume;
    }
    if (old.vinyl && old.textureVolume == null) {
      patch.texture = layers.texture;
      patch.textureVolume = layers.textureVolume;
    }
    if (Object.keys(patch).length) chrome.storage.local.set(patch);
    const stale = obsolete.filter(key => key in old);
    if (stale.length) chrome.storage.local.remove(stale);
  });
}

// Протокол расширения. В MAIN нет доступа к defaults.js, строки там сверяет тест.
const SCREWED_MSG = Object.freeze({
  whoami: 'screwed:whoami', ping: 'screwed:ping', control: 'screwed:control',
  preview: 'screwed:preview', settings: 'screwed:settings', config: 'screwed:config',
  hello: 'screwed:hello', status: 'screwed:status', statusRequest: 'screwed:status-request',
  monitor: 'screwed:monitor', glitch: 'screwed:glitch', presence: 'screwed:presence',
  presenceRequest: 'screwed:presence-request', frameLeft: 'screwed:frame-left',
  panelClosed: 'screwed:panel-closed', ambience: 'screwed:ambience',
});
const SCREWED_RANGES = Object.freeze(['speed', ...SCREWED_DRIFT_RANGES]);

function screwedValidControl(cmd) {
  switch (cmd.action) {
    case 'seek': return Number.isFinite(cmd.time) && cmd.time >= 0;
    case 'scratch-move': return Number.isFinite(cmd.time) || Number.isFinite(cmd.delta);
    case 'toggle': case 'pause': case 'next': case 'prev':
    case 'scratch-start': case 'scratch-end': case 'subscribe': return true;
    default: return false;
  }
}

function screwedValidPreview(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return false;
  const keys = Object.keys(patch);
  return keys.length > 0 && keys.every(key => {
    const n = patch[key];
    return SCREWED_RANGES.includes(key) && Number.isFinite(n) &&
      (key === 'speed' ? n >= 0.3 && n <= 1.5 : n >= (key === 'bass' ? -1 : 0) && n <= (key === 'tone' ? 1.5 : 1));
  });
}

function screwedValidStatus(m) {
  return Number.isInteger(m.media) && m.media >= 0 &&
    Number.isInteger(m.playing) && m.playing >= 0 && m.playing <= m.media &&
    (m.rate === null || Number.isFinite(m.rate)) &&
    (m.meta == null || (typeof m.meta === 'object' &&
      ['title', 'artist', 'artwork'].every(k => m.meta[k] == null || typeof m.meta[k] === 'string')));
}

function screwedValidMonitor(m) {
  return typeof m.paused === 'boolean' && Number.isFinite(m.t) && Number.isFinite(m.rate) &&
    (m.d === null || Number.isFinite(m.d)) && (!m.scratching || Number.isFinite(m.shift)) &&
    (m.kick == null || Number.isFinite(m.kick)) &&
    (m.spectrum == null || (Array.isArray(m.spectrum) && m.spectrum.length === 10 &&
      m.spectrum.every(v => Number.isInteger(v) && v >= 0 && v <= 255))) &&
    Array.isArray(m.peaks) && m.peaks.every(Number.isFinite);
}

// Отладка включается только вручную. В журнал идут фиксированные коды без данных страницы.
function screwedDiagnostics(component, onChange) {
  let enabled = false;
  function set(value) {
    if (enabled === (value === true)) return;
    enabled = value === true;
    onChange?.(enabled);
  }
  chrome.storage.local.get({ debug: false }, saved => set(saved.debug));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.debug) set(changes.debug.newValue);
  });
  return code => { if (enabled) console.warn('[Screwify]', component, code); };
}
