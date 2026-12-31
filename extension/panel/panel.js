// Интерфейс живёт в #app и может переезжать в окно поверх всех окон,
// поэтому элементы ищем один раз и дальше держим ссылки на них.
const app = document.getElementById('app');

// panel.html открывается в боковой панели своей вкладки (?tab=<вкладка>) и обычной
// вкладкой-запускателем (?pip&win=<окно браузера>&tab=<вкладка с музыкой>): Chrome открывает
// окно поверх всех окон только из вкладки, а из боковой панели — нет.
// В обоих случаях панель привязана к одной вкладке и за другими не следит.
const params = new URLSearchParams(location.search);
const isLauncher = params.has('pip');
if (isLauncher) document.body.classList.add('launcher');
// ?lite – панель внутри студии (studio/): там нужны только кнопки и ручки, а волна, пластинка и зерно
// отнимали кадры у записи – страница студии и панель живут в одном процессе
const isLite = params.has('lite');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches || isLite;
if (isLite) document.body.classList.add('lite');
let selfTabId = null;
const els = {};
for (const el of app.querySelectorAll('[id]')) els[el.id] = el;
const $ = id => els[id];
const offTargets = [
  app.querySelector('.logo'), app.querySelector('.now'), app.querySelector('.deck'),
  els.controls, app.querySelector('footer'), els.share, els.popout,
];
const pct = v => `${Math.round(v * 100)}%`;
const RPM = 100 / 3; // 33⅓

const CHECKS = ['chop', 'level', 'adSkip'];
const RANGES = SCREWED_RANGES;
const diagnose = screwedDiagnostics('panel');

// Только для панели. Порядок и запомненные уровни не передаём в страницу.
const panelDefaults = { ...SCREWED_DEFAULTS, effectOrder: [], effectMemory: {}, presetId: 'default' };
// «Сброс» не стирает последний ручной звук.
const s = { ...panelDefaults, presetDraft: null };
const presetKeys = new Set(Object.keys(screwedPresetValues(SCREWED_DEFAULTS)));
let t = translator(s.lang);

const effectPicker = createEffectPicker();
const ambiencePicker = createLayerPicker('ambience', SCREWED_AMBIENCES);
const texturePicker = createLayerPicker('texture', SCREWED_TEXTURES);
const ranges = createRanges();
const presets = createPresets();
const visuals = createVisuals();
const { requestSpin, setCover } = visuals;
const { waveColors, rgba, fallbackTheme, onSiteTheme, copyFonts } = createTheme();
const { view, raf, roots, renderPopout, popOut, toast } = createMiniPlayer();
const dismissTip = bindTooltips();

function setTip(el, text) {
  if (el.getAttribute('aria-description') !== text) el.setAttribute('aria-description', text);
}

// Нативный title появляется с задержкой браузера. Делегирование работает и в мини-плеере.
function bindTooltips() {
  const tip = $('panel-tooltip');
  const hoverDelay = 550, focusDelay = 160;
  let anchor, timer, win, pointerX, pointerY;
  function waitForPointer(e) {
    // Небольшое дрожание мыши не мешает дождаться подсказки.
    if (Math.abs(e.clientX - pointerX) < 5 && Math.abs(e.clientY - pointerY) < 5) return;
    pointerX = e.clientX;
    pointerY = e.clientY;
    clearTimeout(timer);
    timer = setTimeout(show, hoverDelay);
  }
  function hide() {
    if (!anchor) return;
    clearTimeout(timer);
    app.removeEventListener('pointermove', waitForPointer);
    anchor = null;
    if (tip.matches(':popover-open')) tip.hidePopover();
    win.removeEventListener('scroll', hide, true);
    win.removeEventListener('resize', hide);
    win.removeEventListener('blur', hide);
  }
  function schedule(target, pointer) {
    // Не наследуем описание строки внутри меню выбора записи.
    const el = target.closest('[aria-description], #preset-picker, [role="menu"]');
    if (el === anchor) return;
    hide();
    if (el === $('preset-picker')) {
      if (el.getAttribute('aria-expanded') === 'true') return;
      if ($('preset-prefix').hidden && !el.hasAttribute('aria-description')) return;
    } else if (!el?.hasAttribute('aria-description')) return;
    anchor = el;
    win = view();
    win.addEventListener('scroll', hide, true);
    win.addEventListener('resize', hide);
    win.addEventListener('blur', hide);
    if (pointer) {
      pointerX = pointer.clientX;
      pointerY = pointer.clientY;
      app.addEventListener('pointermove', waitForPointer);
    }
    timer = setTimeout(show, pointer ? hoverDelay : focusDelay);
  }
  function show() {
    app.removeEventListener('pointermove', waitForPointer);
    const el = anchor;
    if (!el.isConnected || !el.getClientRects().length || win !== view()) return hide();
    const rect = el.getBoundingClientRect();
    const description = el.getAttribute('aria-description');
    if (el === $('preset-picker')) {
      const value = $('preset-value');
      if (el.getAttribute('aria-expanded') === 'true' || (!description && value.scrollWidth <= value.clientWidth)) return hide();
      const title = document.createElement('strong');
      title.textContent = value.textContent;
      tip.replaceChildren(title, description || '');
    } else {
      tip.textContent = description;
    }
    tip.showPopover();
    const x = rect.left + (rect.width - tip.offsetWidth) / 2;
    const above = rect.top - tip.offsetHeight - 6;
    tip.style.left = Math.max(8, Math.min(x, win.innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(4, above >= 4 ? above : Math.min(rect.bottom + 6, win.innerHeight - tip.offsetHeight - 4)) + 'px';
  }
  app.addEventListener('pointerover', e => {
    if (!e.buttons && e.pointerType !== 'touch') schedule(e.target, e);
  });
  app.addEventListener('pointerout', e => {
    if (anchor && !anchor.contains(e.relatedTarget)) hide();
  });
  app.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) schedule(e.target); });
  app.addEventListener('focusout', hide);
  app.addEventListener('pointerdown', hide);
  app.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  return hide;
}

// ---------- настройки ----------
function renderDrift(id, label, force = false) {
  const button = $(id + '-out'), moving = !!s[screwedDriftKey(id)];
  if (!force && button.textContent === label && button.getAttribute('aria-pressed') === String(moving)) return;
  setText(button, label);
  button.setAttribute('aria-pressed', moving);
  const name = t(id === 'chewAmt' ? 'chew' : id);
  button.ariaLabel = t('driftValue', { name, value: label });
  setTip(button, t(moving ? 'driftStop' : 'driftStart', { name }));
}

function renderControls() {
  for (const id of CHECKS) $(id).checked = s[id];
  renderGlitch();
  effectPicker.render();
  ambiencePicker.render();
  texturePicker.render();
  const on = active();
  lastActive = on;
  $('on').checked = on;
  $('on').disabled = !canToggle();
  for (const id of RANGES) {
    const el = $(id);
    el.value = s[id];
    const label = (id === 'bass' && s[id] > 0 ? '+' : '') + pct(s[id]);
    if (id === 'speed') setText($('speed-out'), label);
    else renderDrift(id, label);
    el.setAttribute('aria-valuetext', label);
    // акцентная заливка дорожки до ручки
    el.style.setProperty('--fill', `${((s[id] - el.min) / (el.max - el.min)) * 100}%`);
  }
  presets.highlight();
  for (const el of favs) el.classList.toggle('on', Math.abs(s[el.dataset.fav] - Number(el.dataset.value)) < 0.005);
  // выключено — работает только кнопка «Вкл», остальное затемнено и не реагирует
  for (const el of offTargets) el.inert = !on;
  if (!on) visuals.reset();
  renderProgress();
  app.classList.toggle('on', on);
  renderLive();
}

// Ручную правку и снимок сохраняем одной записью. Применение пресета и сброс
// всегда передают presetId и не должны затирать «Мои настройки».
function persist(patch) {
  if (!('presetId' in patch) && Object.keys(patch).some(key => presetKeys.has(key))) {
    s.presetDraft = screwedPresetValues(s);
    chrome.storage.local.set({ ...patch, presetDraft: s.presetDraft });
  } else {
    chrome.storage.local.set(patch);
  }
}

function update(patch) {
  ranges.commit();
  Object.assign(s, patch);
  persist(patch);
  renderControls();
}

for (const id of SCREWED_DRIFT_RANGES) {
  const key = screwedDriftKey(id);
  $(id + '-out').addEventListener('click', () => update({ [key]: !s[key] }));
}

for (const id of CHECKS) {
  $(id).addEventListener('change', e => update({ [id]: e.target.checked }));
}
// главный выключатель включает эффект на сайте открытой вкладки и запоминает это
$('on').addEventListener('change', e => {
  if (!tabSite) return;
  update({ sites: screwedSitesWith(s.sites, tabSite, e.target.checked) });
});
// сбой – кнопка в три ступени, как таймер сна: выкл → x1 → x2 → x3 → выкл; на значке – x1, x2, x3
function renderGlitch() {
  const lv = screwedGlitchLevel(s.glitch), btn = $('glitch'), n = $('glitch-n');
  btn.classList.toggle('on', lv > 0);
  btn.setAttribute('aria-pressed', lv > 0);
  n.hidden = !lv;
  n.textContent = lv ? `x${lv}` : '';
  setTip(btn, `${t('glitch')}${lv ? ` x${lv}` : ''} – ${t('glitchTip')}`);
}
$('glitch').addEventListener('click', () => update({ glitch: SCREWED_GLITCH_LEVELS[(screwedGlitchLevel(s.glitch) + 1) % SCREWED_GLITCH_LEVELS.length] }));

// Меню в верхнем слое остаётся рядом с кнопкой и в маленьком окне PiP.
function bindPicker(picker, menu, choices, { end = false, preferred, width = 164, anchor = picker, columns = 1 } = {}) {
  const rtl = () => app.ownerDocument.documentElement.dir === 'rtl';
  function position() {
    const r = anchor.getBoundingClientRect(), win = view();
    const available = win.innerHeight - r.bottom;
    const rows = Math.ceil(choices().length / columns);
    const above = available < rows * 30 + (anchor === picker ? 18 : 88) && r.top > available;
    const w = Math.min(width, win.innerWidth - 8, anchor === picker ? width : r.width + 10);
    menu.style.width = w + 'px';
    const inset = anchor === picker ? 0 : 5;
    menu.style.left = Math.max(4, Math.min(win.innerWidth - w - 4, end !== rtl() ? r.right + inset - w : r.left - inset)) + 'px';
    menu.style.top = above ? 'auto' : r.bottom + 4 + 'px';
    menu.style.bottom = above ? win.innerHeight - r.top + 4 + 'px' : 'auto';
    menu.style.maxHeight = Math.max(0, (above ? r.top : available) - 8) + 'px';
  }
  menu.addEventListener('beforetoggle', e => {
    if (e.newState === 'open') position();
  });
  let listening;
  menu.addEventListener('toggle', e => {
    const open = e.newState === 'open';
    picker.setAttribute('aria-expanded', open);
    listening?.removeEventListener('resize', position);
    listening?.removeEventListener('scroll', position);
    listening = open ? view() : null;
    if (open) {
      listening.addEventListener('resize', position);
      listening.addEventListener('scroll', position);
      if (preferred) preferred();
      else choices()[0]?.focus({ preventScroll: true });
    }
  });
  menu.addEventListener('keydown', e => {
    const moves = { ArrowDown: columns, ArrowUp: -columns };
    if (columns > 1) {
      moves.ArrowLeft = rtl() ? 1 : -1;
      moves.ArrowRight = -moves.ArrowLeft;
    }
    if (!Object.hasOwn(moves, e.key)) return;
    const items = choices(), i = items.indexOf(e.target);
    if (!items.length) return;
    e.preventDefault();
    const delta = moves[e.key];
    const next = i < 0 ? (delta > 0 ? 0 : items.length - 1) : (i + delta + items.length * columns) % items.length;
    items[next].focus();
  });
}

function createEffectPicker() {
  const picker = $('effect-add'), menu = $('effect-menu'), notice = $('effect-notice');
  const choices = SCREWED_EXTRAS.map(k => $('add-' + k));
  bindPicker(picker, menu, () => choices.filter(item => !item.hidden), {
    end: true, anchor: $('effect-heading'), width: 306, columns: 2,
  });
  let order = [], removed = null, timer;

  function dismiss() {
    clearTimeout(timer);
    removed = null;
    notice.hidden = true;
  }

  function render() {
    const next = screwedEffectOrder(s);
    if (next.join() !== order.join()) {
      order = next;
      // Меняем и порядок Tab, но не перемещаем ползунок под рукой во время жеста.
      for (const k of order) $('extra-effects').append($('row-' + k));
    }
    for (const k of SCREWED_EXTRAS) {
      const shown = order.includes(k);
      $('row-' + k).hidden = !shown;
      $('add-' + k).hidden = shown;
      const btn = $('remove-' + k);
      btn.ariaLabel = t('removeEffect', { name: t(k) });
      setTip(btn, btn.ariaLabel);
    }
    picker.hidden = order.length === SCREWED_EXTRAS.length;
    if ((picker.hidden || !active()) && picker.getAttribute('aria-expanded') === 'true') menu.hidePopover();
    if (removed && (order.includes(removed.key) || !active())) dismiss();
    if (removed) $('effect-message').textContent = t('effectRemoved', { name: t(removed.key) });
  }

  function add(key, index = order.length) {
    if (order.includes(key)) return;
    const next = [...order];
    next.splice(index, 0, key);
    const drift = screwedDriftKey(key);
    update({ effectOrder: next, [key]: s.effectMemory[key] ?? SCREWED_EXTRA_LEVELS[key],
      [drift]: s.effectMemory[drift] ?? false });
    $(key).focus();
  }

  for (const key of SCREWED_EXTRAS) {
    $('add-' + key).addEventListener('click', () => {
      menu.hidePopover();
      add(key);
    });
    $('remove-' + key).addEventListener('click', () => {
      const index = order.indexOf(key);
      if (index < 0) return;
      const drift = screwedDriftKey(key);
      update({ effectOrder: order.filter(k => k !== key), [key]: 0, [drift]: false,
        effectMemory: { ...s.effectMemory, [key]: s[key], [drift]: s[drift] } });
      removed = { key, index };
      notice.hidden = false;
      $('effect-message').textContent = t('effectRemoved', { name: t(key) });
      clearTimeout(timer);
      timer = setTimeout(dismiss, 3000);
      picker.focus({ preventScroll: true });
    });
  }
  $('effect-undo').addEventListener('click', () => {
    if (removed) add(removed.key, removed.index);
  });
  return { render, dismiss };
}

// В меню только выбор записи. Уровень меняется обычным ползунком панели.
function createLayerPicker(key, names) {
  const picker = $(key + '-picker'), menu = $(key + '-menu');
  const choices = [...menu.querySelectorAll('[data-scene]')];

  function render() {
    const name = names.includes(s[key]) ? s[key] : SCREWED_DEFAULTS[key];
    const label = t(key) + (resolveLang(s.lang) === 'zh' ? '，' : ' – ') + t(name);
    picker.classList.toggle('on', s[key + 'Volume'] > 0);
    setTip(picker, label + '. ' + t(key + 'Tip'));
    picker.setAttribute('aria-label', label);
    $(key + '-name').textContent = key === 'texture' ? t(name + 'Short') : t(name);
    $(key + '-icon').setAttribute('href', '#scene-' + name);
    for (const item of choices) item.setAttribute('aria-checked', item.dataset.scene === name);
    if (!active() && picker.getAttribute('aria-expanded') === 'true') menu.hidePopover();
  }

  bindPicker(picker, menu, () => choices, {
    preferred: () => menu.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true }),
    width: key === 'texture' ? 204 : 164,
  });
  for (const item of choices) {
    item.addEventListener('click', () => {
      const name = item.dataset.scene;
      menu.hidePopover();
      if (name !== s[key]) update({ [key]: name });
      picker.focus({ preventScroll: true });
    });
  }
  return { render };
}

function createRanges() {
  // Во время жеста меняем звук только на текущей вкладке. Остальные получают итог через storage.
  let pendingRanges = null, previewFrame = null, previewWindow = null, saveTimer = null;
  function previewRanges() {
    previewFrame = previewWindow = null;
    if (!pendingRanges) return;
    renderControls();
    if (activeTabId === null) return;
    chrome.tabs.sendMessage(activeTabId, { type: SCREWED_MSG.preview, patch: { ...pendingRanges } }).catch(() => {});
  }
  function commitRanges() {
    if (!pendingRanges) return;
    clearTimeout(saveTimer);
    // Даже если ручка вернулась к исходному значению, последнее превью нужно отменить.
    if (previewFrame !== null) {
      previewWindow.cancelAnimationFrame(previewFrame);
      previewRanges();
    }
    persist(pendingRanges);
    pendingRanges = null;
  }
  for (const id of RANGES) {
    $(id).addEventListener('input', e => {
      pendingRanges ??= {};
      pendingRanges[id] = s[id] = Number(e.target.value);
      if (previewFrame === null) {
        previewWindow = view();
        previewFrame = previewWindow.requestAnimationFrame(previewRanges);
      }
      clearTimeout(saveTimer);
      saveTimer = setTimeout(commitRanges, 250);
    });
    $(id).addEventListener('change', commitRanges);
  }
  addEventListener('pagehide', commitRanges);

  return { commit: commitRanges, pending: key => pendingRanges && key in pendingRanges };
}

function createPresets() {
  const picker = $('preset-picker'), menu = $('preset-menu'), list = $('preset-list');
  const form = $('preset-form'), input = $('preset-name'), add = $('preset-add');
  const confirm = $('preset-confirm'), scroll = $('preset-scroll');
  const draft = { id: 'draft', i18n: 'presetDraft', desc: 'presetDraftTip' };
  const draftButton = $('preset-draft');
  let userPresets = [], entries = [], deleting = null;
  const current = () => entries.find(item => item.preset.id === s.presetId);
  const nameOf = preset => preset.i18n ? t(preset.i18n) : preset.name;

  function apply(preset) {
    menu.hidePopover();
    effectPicker.dismiss();
    // Последнее движение ползунка может ещё ждать отложенной записи.
    ranges.commit();
    const source = preset === draft ? { values: s.presetDraft ?? screwedPresetValues(s) } : preset;
    const values = screwedPresetSettings(source);
    // Раскладка общая: оставляем даже нулевые ручки, новые дописываем в конец.
    values.effectOrder = [...new Set([...screwedEffectOrder(s), ...values.effectOrder])];
    update({ ...values, presetId: preset.id });
  }

  function step(delta) {
    const i = entries.indexOf(current());
    const from = i < 0 && delta < 0 ? 0 : i;
    apply(entries[(from + delta + entries.length) % entries.length].preset);
  }
  $('preset-prev').addEventListener('click', () => step(-1));
  $('preset-next').addEventListener('click', () => step(1));
  $('preset-browser').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    step((e.key === 'ArrowRight') !== (app.ownerDocument.documentElement.dir === 'rtl') ? 1 : -1);
  });
  draftButton.addEventListener('click', () => apply(draft));
  $('preset-restore').addEventListener('click', () => {
    const item = current();
    if (item) apply(item.preset);
  });

  function show(page) {
    list.hidden = page !== list;
    form.hidden = page !== form;
    confirm.hidden = page !== confirm;
    if (page !== confirm) deleting = null;
  }
  function focusList() {
    show(list);
    const item = current();
    scroll.scrollTop = item && item.preset !== draft ? item.button.offsetTop - scroll.clientHeight / 2 : 0;
    (add.hidden ? item?.button || entries[0].button : add).focus({ preventScroll: true });
  }
  bindPicker(picker, menu, () => list.hidden ? [] : entries.map(item => item.button), {
    anchor: $('effect-heading'), preferred: focusList, width: 398,
  });
  menu.addEventListener('beforetoggle', e => {
    if (e.newState === 'closed') show(list);
  });
  menu.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.isComposing || !list.hidden) return;
    e.preventDefault();
    focusList();
  });

  function editName() {
    $('preset-submit').disabled = !input.value.trim();
    $('preset-length').textContent = input.value.length + ' / ' + SCREWED_USER_PRESET_NAME_MAX;
  }
  input.addEventListener('input', editName);
  add.addEventListener('click', () => {
    if (userPresets.length >= SCREWED_USER_PRESETS_MAX) return;
    show(form);
    editName();
    input.focus();
    input.select();
  });
  $('preset-cancel').addEventListener('click', () => {
    input.value = '';
    focusList();
  });
  function save(list, presetId) {
    s.presetId = presetId;
    replace(list);
    chrome.storage.local.set({ [SCREWED_USER_PRESETS_KEY]: list, presetId });
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    const next = screwedUserPresetsWith(userPresets, input.value, s);
    if (!next) return;
    ranges.commit();
    input.value = '';
    menu.hidePopover();
    save(next, next.at(-1).id);
  });
  $('preset-keep').addEventListener('click', focusList);
  $('preset-delete').addEventListener('click', () => {
    if (!deleting) return;
    save(screwedUserPresetsWithout(userPresets, deleting.id), s.presetId === deleting.id ? '' : s.presetId);
  });

  function entry(preset, user) {
    const row = document.createElement('div'), button = document.createElement('button');
    const name = nameOf(preset);
    row.className = 'preset-item';
    button.type = 'button';
    const label = document.createElement('bdi');
    label.textContent = name;
    button.append(label);
    if (preset.desc) setTip(button, t(preset.desc));
    button.addEventListener('click', () => apply(preset));
    row.append(button);
    if (user) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'preset-remove';
      del.ariaLabel = t('presetDelete') + ' «' + name + '»';
      setTip(del, t('presetDelete'));
      del.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M7 7v4m2-4v4"/></svg>';
      del.addEventListener('click', () => {
        deleting = preset;
        $('preset-question').textContent = t('presetQuestion', { name });
        show(confirm);
        $('preset-keep').focus();
      });
      row.append(del);
    }
    $(user ? 'user-presets' : 'presets').append(row);
    return { preset, button };
  }

  function translate() {
    $('user-presets').textContent = $('presets').textContent = '';
    const n = userPresets.length, max = SCREWED_USER_PRESETS_MAX;
    $('preset-mine').hidden = !n;
    $('preset-count').textContent = n + ' / ' + max;
    add.hidden = n >= max;
    $('preset-limit').hidden = !add.hidden;
    $('preset-limit').textContent = t('presetLimit', { n: max });
    entries = [
      { preset: draft, button: draftButton },
      ...[...userPresets].reverse().map(p => entry(p, true)),
      ...SCREWED_PRESETS.map(p => entry(p, false)),
    ];
    if (deleting) $('preset-question').textContent = t('presetQuestion', { name: deleting.name });
    highlight(true);
  }

  function replace(next) {
    userPresets = next;
    translate();
    if ((deleting && !next.some(p => p.id === deleting.id)) || (add.hidden && !form.hidden)) focusList();
  }

  // Сравниваем только выбранный пресет, даже когда несколько записей звучат одинаково.
  let previous, changed;
  function highlight(force = false) {
    if (!active() && picker.getAttribute('aria-expanded') === 'true') menu.hidePopover();
    const item = current(), preset = item?.preset;
    const dirty = !!preset && preset !== draft && !screwedPresetActive(preset, s);
    if (!force && previous === item && changed === dirty) return;
    if (previous !== item || force) dismissTip();
    previous = item;
    changed = dirty;
    const name = preset ? nameOf(preset) : t('presets');
    $('preset-prefix').hidden = !preset || preset === draft;
    $('preset-value').textContent = name;
    picker.classList.toggle('dirty', dirty);
    picker.ariaLabel = preset ? t('presetLabel') + ' ' + name + (dirty ? ', ' + t('presetChanged') : '') : t('presetChoose');
    if (preset?.desc) setTip(picker, t(preset.desc));
    else picker.removeAttribute('aria-description');
    $('preset-actions').hidden = !dirty;
    $('preset-restore').hidden = !dirty;
    for (const option of entries) {
      const selected = option === item;
      option.button.setAttribute('aria-current', selected && !dirty);
      if (selected && dirty) option.button.dataset.changed = t('presetChanged');
      else delete option.button.dataset.changed;
    }
  }

  function init(list, id) {
    userPresets = list;
    // До появления переключателя сохранялись только значения. Явно снятый выбор не восстанавливаем.
    s.presetId = id ?? [...SCREWED_PRESETS, ...list].find(p => screwedPresetActive(p, s))?.id ?? '';
    // После обновления первым снимком становятся текущие значения, включая ручные правки.
    const initial = {};
    if (id == null) initial.presetId = s.presetId;
    if (!s.presetDraft) initial.presetDraft = s.presetDraft = screwedPresetValues(s);
    if (Object.keys(initial).length) chrome.storage.local.set(initial);
  }
  return { highlight, translate, replace, init };
}

// сердечки у ползунков ставят рекомендуемое значение
const favs = app.querySelectorAll('.fav');
for (const el of favs) {
  el.addEventListener('click', () => update({ [el.dataset.fav]: Number(el.dataset.value) }));
}

$('restart').addEventListener('click', () => {
  if (activeTabId !== null) chrome.tabs.reload(activeTabId).catch(() => {});
});

$('reset').addEventListener('click', () => {
  // Язык и запомненные сайты не относятся к параметрам эффектов.
  effectPicker.dismiss();
  const { sites, lang, ...rest } = panelDefaults;
  update(rest);
});

// горячие клавиши и стрелки на панели меняют настройки в обход формы
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (SCREWED_USER_PRESETS_KEY in changes) {
    presets.replace(changes[SCREWED_USER_PRESETS_KEY].newValue || []);
  }
  let dirty = false;
  for (const key in changes) {
    if (!(key in s) || ranges.pending(key)) continue;
    const value = changes[key].newValue ?? panelDefaults[key];
    if (s[key] === value) continue;
    s[key] = value;
    dirty = true;
  }
  if (dirty || SCREWED_USER_PRESETS_KEY in changes) renderControls();
  if ('lang' in changes) applyLang();
});

// ---------- язык ----------
function applyLang() {
  t = translator(s.lang);
  const code = resolveLang(s.lang);
  for (const root of roots()) {
    root.lang = code;
    root.dir = code === 'ar' ? 'rtl' : 'ltr';
  }
  for (const el of app.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of app.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  presets.translate();
  for (const id of SCREWED_DRIFT_RANGES) renderDrift(id, $(id + '-out').textContent, true);
  for (const el of app.querySelectorAll('[data-i18n-title]')) setTip(el, el.dataset.i18nName ? `${t(el.dataset.i18nName)} – ${t(el.dataset.i18nTitle)}` : t(el.dataset.i18nTitle));
  for (const el of app.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
  renderPopout();
  renderSleep();
  renderGlitch();
  ambiencePicker.render();
  texturePicker.render();
  effectPicker.render();

  const select = $('lang');
  select.textContent = '';
  // «Авто (Русский)» — видно, какой язык выбран автоматически
  select.append(new Option(`${t('langAuto')} (${SCREWED_LANGS[resolveLang('auto')]})`, 'auto'));
  for (const [value, name] of Object.entries(SCREWED_LANGS)) select.append(new Option(name, value));
  select.value = s.lang;

  renderKeys();
  renderLive();
  renderProgress();
}

$('lang').addEventListener('change', e => update({ lang: e.target.value }));

// ---------- что играет на активной вкладке ----------
let activeTabId = null;   // вкладка, к которой привязана панель
let tabSite = null;       // её сайт (origin) или null на служебных страницах
let tabUrl = null;        // её адрес — по нему берём иконку сайта, когда страница не отвечает
let reachable = true;

// Работает ли эффект на вкладке панели: страница отвечает и пользователь включал эффект
// на этом сайте. Сама открытая панель и значит, что расширение на вкладке работает.
const active = () => reachable && !!tabSite && !!s.sites[tabSite];
// Можно ли нажать «Вкл»: настройки прочитаны, страница отвечает и это не служебная страница
let loaded = false;
const canToggle = () => loaded && reachable && !!tabSite;
let lastActive = null;
// состояние вкладки изменилось: если от этого включился или выключился эффект
// либо кнопку «Вкл» стало можно (нельзя) нажать — перерисовываем всё
function refresh() {
  if (active() !== lastActive || $('on').disabled === canToggle()) renderControls();
  else renderLive();
}

const sources = createSources();
const { live, resetTab } = sources;
let mon = null;           // последние данные о волне и прогрессе: { frameId, at, t, d, paused, rate, wave, bpm }

// На паузе снимок приходит с каждым опросом, во время игры – каждые 100 мс.
const monFresh = () => mon && performance.now() - mon.at < (mon.paused ? 4000 : 1500);

function createSources() {
  const retired = new Set();
  const frames = new Map(); // frameId -> последний статус
  function live() {
    let playing = 0, media = 0, fallback = null;
    for (const f of frames.values()) {
      playing += f.playing;
      media += f.media || 0;
      if (!fallback || (!fallback.media && f.media) || (!fallback.playing && f.playing)) fallback = f;
    }
    const top = frames.get(0);
    const source = (mon && frames.get(mon.frameId)) || fallback;
    const rate = monFresh() && !mon.paused ? mon.rate : source?.rate ?? null;
    return { playing, rate, media, title: top?.title, host: top?.host || source?.host,
      meta: source?.meta ?? null };
  }

  function forgetFrame(frameId, replaced = false) {
    const doc = frames.get(frameId)?.doc;
    if (replaced && doc) {
      retired.add(doc);
      if (retired.size > 64) retired.delete(retired.values().next().value);
    }
    frames.delete(frameId);
    if (mon?.frameId === frameId) clearMonitor();
  }

  function resetTab() {
    frames.clear();
    retired.clear();
    clearMonitor();
  }

  function clearMonitor() {
    mon = null;
    visuals.reset();
    renderProgress();
  }

  function expire() {
    // Если фрейм исчез без pagehide, даём ему пропустить несколько опросов.
    const size = frames.size;
    for (const [id, frame] of frames) {
      if (id !== 0 && performance.now() - frame.seen > 6500) forgetFrame(id);
    }
    if (frames.size !== size) refresh();
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || !sender.tab || sender.tab.id !== activeTabId) return;
    if (sender.documentLifecycle && sender.documentLifecycle !== 'active') return;
    if (retired.has(sender.documentId)) return;
    if (msg.type === SCREWED_MSG.status) {
      if (!screwedValidStatus(msg)) { diagnose('invalid-status'); return; }
      const prev = frames.get(sender.frameId);
      if (prev && prev.doc !== sender.documentId) forgetFrame(sender.frameId, true);
      frames.set(sender.frameId, { ...msg, doc: sender.documentId, seen: performance.now() });
      if (msg.media === 0 && mon?.frameId === sender.frameId) clearMonitor();
      reachable = true;
      refresh();
      if (sender.frameId === 0 && msg.theme) onSiteTheme(msg.theme);
      return;
    }
    const frame = frames.get(sender.frameId);
    if (!frame || frame.doc !== sender.documentId) return;
    if (msg.type === SCREWED_MSG.frameLeft) {
      forgetFrame(sender.frameId);
      refresh();
    }
    if (msg.type === SCREWED_MSG.monitor) {
      if (!screwedValidMonitor(msg)) { diagnose('invalid-monitor'); return; }
      frame.seen = performance.now();
      onMonitor(msg, sender.frameId);
    }
  });

  function target() {
    const doc = frames.get(mon.frameId)?.doc;
    return doc ? { documentId: doc } : { frameId: mon.frameId };
  }

  return { live, resetTab, expire, target, hasStatus: () => frames.size > 0, pageUrl: () => frames.get(0)?.url };
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function renderLive() {
  if (view().document.hidden) return;
  const n = live();
  const playing = n.playing > 0 && n.rate !== null;
  if (!mon) renderProgress(n);

  const scratching = monFresh() && mon.scratching;
  const braking = monFresh() && mon.braking;
  // страница ответила, а медиа-элементов на ней нет
  const noMedia = reachable && sources.hasStatus() && n.media === 0;
  // Расширение не видит звук: вкладку открыли раньше, чем оно загрузилось, или плеер
  // спрятан так, что движок его не нашёл. Перезагрузка вкладки подключает всё заново.
  const lost = !reachable && !!tabSite;
  $('rescue').hidden = !lost && !(noMedia && tabSite);
  app.classList.toggle('lost', lost);
  setText($('rescue-text'), lost ? t('rescueLost') : t('rescueNoMedia'));
  const pill = $('now-state');
  setText(pill, !reachable ? t('unavailable') : scratching ? t('scratch') : braking ? t('stop')
    : playing ? (n.playing > 1 ? t('playingN', { n: n.playing }) : t('playing'))
    : noMedia ? t('noMedia') : t('silent'));
  pill.classList.toggle('playing', reachable && (playing || scratching));
  setText($('now-host'), reachable ? n.host || '' : '');
  $('now-note').hidden = !noMedia;
  app.classList.toggle('no-media', noMedia || !reachable);

  const track = n.meta && n.meta.title ? [n.meta.artist, n.meta.title].filter(Boolean).join(' – ') : '';
  const title = $('now-title');
  const text = !reachable ? t('unreachable')
    : track || n.title || (playing ? t('untitled') : t('nothingPlaying'));
  setText(title, text);
  setTip(title, text);
  title.classList.toggle('empty', !reachable || !(track || n.title));
  setCover(reachable && n.meta ? n.meta.artwork : null);

  // во время воспроизведения табло показывает реальную скорость, включая жевание
  const showLive = active() && playing;
  const shown = showLive ? n.rate : s.speed;
  setText($('speed-out'), pct(shown));
  // пластинка крутится, только когда что-то играет и расширение включено
  const target = playing && active() ? n.rate * RPM * 6 : 0;
  visuals.setSpeed(target, scratching);
}

let pingSequence = 0;
function ping() {
  if (activeTabId === null) return;
  const sequence = ++pingSequence;
  sources.expire();
  chrome.tabs.sendMessage(activeTabId, {
    type: SCREWED_MSG.ping, tabId: activeTabId, spectrum: !still && !view().document.hidden,
  })
    .then(() => {
      if (sequence !== pingSequence) return;
      reachable = true;
      pinged = true;
      refresh();
      welcome();
    })
    .catch(() => {
      if (sequence !== pingSequence) return;
      reachable = false;
      refresh();
      fallbackTheme(); // страница о себе не расскажет — красим по памяти и по иконке
    });
}

// привязать панель к вкладке: с этого момента она показывает и управляет только ею
function bindTab(tab) {
  activeTabId = tab ? tab.id : null;
  tabSite = tab ? screwedSite(tab.url) : null;
  tabUrl = tab ? tab.url : null;
  resetTab();
  reachable = true;
  pinged = false;
  refresh();
  ping();
  connectToBackground();
}

// Боковую панель вместе с вкладкой Chrome закрывает сам. Мини-плеер — отдельная вкладка
// и окно: закрыли вкладку с музыкой — закрываем и его (окно уходит вместе со вкладкой-запускателем).
chrome.tabs.onRemoved.addListener(tabId => {
  if (isLauncher && tabId === activeTabId && selfTabId !== null) chrome.tabs.remove(selfTabId).catch(() => {});
});

// пока панель открыта, страница должна знать, что волну и прогресс есть кому показывать
let pingTimer = setInterval(ping, 2500);

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (tabId !== activeTabId) return;
  if (info.url) { tabSite = screwedSite(info.url); tabUrl = info.url; pinged = false; refresh(); } // во вкладке открыли другой сайт
  if (info.status === 'loading') { pingSequence++; resetTab(); renderLive(); }
  if (info.status === 'complete') ping();
});

// ---------- прогресс ----------
const seek = $('seek');
let seeking = false;   // пользователь тянет ползунок — не перебиваем его
let holdUntil = 0;     // после перемотки страница ещё мгновение шлёт старое время

const fmt = (sec, duration = sec) => {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s2 = String(sec % 60).padStart(2, '0');
  return (duration >= 3600 ? h + ':' : '') + String(m).padStart(2, '0') + ':' + s2;
};

function onMonitor(msg, frameId) {
  if (!active()) return; // запоздавшие данные после выключения не показываем
  const now = performance.now();
  // если плееров несколько (например, в iframe), показываем тот, что играет
  const take = !mon || mon.frameId === frameId || !monFresh() || (mon.paused && !msg.paused);
  if (!take) return;
  if (mon && mon.frameId !== frameId) visuals.reset();
  // Спектр и позиция приходят чаще, чем меняется состояние плеера.
  const changed = !monFresh() || mon.frameId !== frameId || mon.rate !== msg.rate ||
    mon.paused !== msg.paused || mon.scratching !== msg.scratching || mon.braking !== msg.braking;
  mon = { ...msg, frameId, at: now };
  if (view().document.hidden) return;
  if (!msg.paused && !still) requestSpin();
  renderProgress();
  if (changed) renderLive();
}

function renderProgress(source) {
  if (view().document.hidden) return;
  const row = $('progress');
  const hint = $('wave-hint');
  // До первого снимка плеера уже может быть известен трек в тишине.
  if (!mon) {
    const n = source || live();
    row.hidden = !reachable || !n.media || n.playing > 0;
  } else if (row.hidden) row.hidden = false;

  if (!mon || !active() || mon.ready === false) {
    seek.disabled = true;
    seek.value = 0;
    seek.style.setProperty('--fill', '0%');
    setText($('time'), '--:-- / --:--');
    $('playpause').classList.add('paused');
    $('playpause').setAttribute('aria-label', t('play'));
    hint.hidden = true;
    return;
  }

  const pp = $('playpause');
  pp.classList.toggle('paused', mon.paused);
  const label = mon.paused ? t('play') : t('pause');
  if (pp.getAttribute('aria-label') !== label) pp.setAttribute('aria-label', label);

  const isLive = mon.d === null;
  if (seek.disabled !== isLive) seek.disabled = isLive;
  if (isLive) {
    seek.style.setProperty('--fill', '100%');
    setText($('time'), `${t('live')} · ${fmt(mon.t)}`);
  } else if (!seeking && performance.now() > holdUntil) {
    if (seek.max !== String(mon.d)) seek.max = mon.d;
    seek.value = mon.t;
    seek.style.setProperty('--fill', `${(mon.t / mon.d) * 100}%`);
    setText($('time'), `${fmt(mon.t, mon.d)} / ${fmt(mon.d)}`);
  }

  const reason = mon.wave === 'blocked' ? t('waveBlocked')
    : mon.wave === 'waiting' && !mon.paused ? t('waveWaiting')
    : '';
  setText(hint, reason);
  if (hint.hidden !== !reason) hint.hidden = !reason;
}

function control(action, extra = {}) {
  if (activeTabId === null || !mon) return;
  const target = sources.target();
  chrome.tabs.sendMessage(activeTabId, { type: SCREWED_MSG.control, action, ...extra }, target)
    .catch(() => {});
}

// таймер сна: кнопка-иконка в линии выключателей (время в кружке); нажатия переключают 15 -> 30 -> 60 мин -> выкл.
// В конце ставим на паузу тем же «диджейским стопом»; панель закрыли – таймер пропал вместе с эффектом.
const SLEEP_STEPS = [15, 30, 60];
let sleepEnd = 0, sleepTimer = null;
function renderSleep() {
  const left = Math.ceil((sleepEnd - Date.now()) / 60000);
  const btn = $('sleep'), n = $('sleep-n');
  btn.classList.toggle('on', !!sleepEnd);
  btn.setAttribute('aria-pressed', !!sleepEnd);
  n.hidden = !sleepEnd;
  n.textContent = sleepEnd ? Math.max(1, left) : '';
  setTip(btn, `${t('sleep')} – ${sleepEnd ? t('sleepLeft', { n: Math.max(1, left) }) + '. ' : ''}${t('sleepTip')}`);
}
function sleepTick() {
  if (Date.now() < sleepEnd) return renderSleep();
  sleepStop();
  control('pause');
}
function sleepStop() {
  sleepIdx = -1;
  clearInterval(sleepTimer);
  sleepTimer = null;
  sleepEnd = 0;
  renderSleep();
}
let sleepIdx = -1;
$('sleep').addEventListener('click', () => {
  sleepIdx++;
  if (sleepIdx >= SLEEP_STEPS.length) { sleepIdx = -1; return sleepStop(); }
  sleepEnd = Date.now() + SLEEP_STEPS[sleepIdx] * 60000;
  clearInterval(sleepTimer);
  sleepTimer = setInterval(sleepTick, 5000);
  renderSleep();
});

// перетаскивание ползунка мышью — тоже скретч: звук идёт за ползунком
let seekScratch = false;
let seekScratchEndedAt = -Infinity;

seek.addEventListener('pointerdown', () => {
  if (seek.disabled || !mon) return;
  seeking = true;
  seekScratch = true;
  control('scratch-start');
});
function onPointerUp() {
  if (!seekScratch) { seeking = false; return; }
  seekScratch = false;
  seeking = false;
  seekScratchEndedAt = holdUntil = performance.now() + 400;
  endScratch();
}
window.addEventListener('pointerup', onPointerUp);
seek.addEventListener('input', () => {
  seeking = true;
  const t = Number(seek.value);
  seek.style.setProperty('--fill', `${(t / Number(seek.max)) * 100}%`);
  $('time').textContent = `${fmt(t, Number(seek.max))} / ${fmt(Number(seek.max))}`;
  if (seekScratch) sendThrottled('scratch-move', { time: t });
});
seek.addEventListener('change', () => {
  // после перетаскивания мышью перемотку уже сделал scratch-end
  if (seekScratch || performance.now() < seekScratchEndedAt) return;
  seeking = false;
  holdUntil = performance.now() + 400;
  control('seek', { time: Number(seek.value) }); // стрелки клавиатуры
});

// не чаще раза за кадр: движения мыши приходят быстрее, чем есть смысл слать
let pendingMove = null;
function sendThrottled(action, extra) {
  const first = !pendingMove;
  pendingMove = { action, extra };
  if (!first) return;
  raf(() => {
    const m = pendingMove;
    pendingMove = null;
    if (m) control(m.action, m.extra);
  });
}

// последнее движение должно дойти до страницы раньше, чем команда «отпустил»
function endScratch() {
  if (pendingMove) {
    control(pendingMove.action, pendingMove.extra);
    pendingMove = null;
  }
  control('scratch-end');
}

$('prevtrack').addEventListener('click', () => control('prev'));
$('nexttrack').addEventListener('click', () => control('next'));
$('playpause').addEventListener('click', () => {
  if (!mon) return;
  mon.paused = !mon.paused; // сразу меняем иконку, не дожидаясь страницы
  renderProgress();
  control('toggle');
});

function createVisuals() {
  let spinTarget = 0; // град/с
  // Два ряда по пять полос. Между ними остаётся просвет, как между строками трека.
  const idleHeights = [3, 5, 8, 6, 3, 3, 5, 4, 6, 3];
  const levels = new Float32Array(idleHeights.length);
  let lastDraw = 0, activity = 0;
  const canvas = $('wave');
  const wctx = canvas.getContext('2d');

  let w = 0, h = 0, dpr = 0, sizeDirty = true, waveDirty = true;
  function invalidateWave() {
    sizeDirty = waveDirty = true;
    requestSpin();
  }
  if (!isLite && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(invalidateWave).observe(canvas);
  }

  function drawWave(now) {
    // Анализатор может присылать нули и во время воспроизведения.
    const flowing = !still && active() && monFresh() && !mon.paused && mon.wave === 'ok' &&
      mon.spectrum?.some(level => level >= 3);
    const scale = view().devicePixelRatio || 1;
    if (sizeDirty || dpr !== scale) {
      dpr = scale;
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
      if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
      wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sizeDirty = false;
      waveDirty = true;
    }
    if (!waveDirty && !flowing && !activity) return;
    waveDirty = false;
    wctx.clearRect(0, 0, w, h);
    const dt = activity ? Math.max(0, now - lastDraw) : 1000 / 30;
    lastDraw = now;
    const bar = Math.max(1, Math.round(w * dpr / 10) / dpr);
    const upper = Math.round(h * 0.48), lower = Math.round(h * 0.69);
    // С тем же сглаживанием меняем силуэт и яркость обоих рядов.
    const attack = 1 - Math.exp(-dt / 40);
    const release = 1 - Math.exp(-dt / 110);
    activity += flowing ? (1 - activity) * attack : -activity * release;
    if (activity < 0.01) activity = 0;
    if (activity > 0.99) activity = 1;
    for (let i = 0; i < levels.length; i++) {
      const target = flowing ? mon.spectrum[i] / 255 : 0;
      const v = levels[i] + (target - levels[i]) * (target > levels[i] ? attack : release);
      levels[i] = !activity || v < 0.01 ? 0 : v;
      if (i === 0) wctx.fillStyle = rgba(waveColors.fg, 0.38 + activity * 0.37);
      if (i === 5) wctx.fillStyle = rgba(waveColors.fg, 0.26 + activity * 0.22);
      const x = Math.round((i % 5) * (w - bar) * dpr / 4) / dpr;
      const base = idleHeights[i] + (2 - idleHeights[i]) * activity;
      const height = base + levels[i] * ((i < 5 ? upper : h - lower) - 2);
      wctx.fillRect(x, i < 5 ? upper - height : lower, bar, height);
    }
  }

  // ---------- пластинка ----------
  const record = $('record');
  let angle = 0, omega = 0, last = performance.now();

  let spinFrame = null, spinWindow = null;
  let nextSpin = 0, nextWave = 0;
  // Считаем от предыдущего срока, чтобы на 90/144 Гц не терять кадры из-за округления.
  function deadline(now, next, period) {
    return (next > 0 && Math.abs(next - now) < period ? next : now) + period;
  }
  function requestSpin() {
    if (isLite) return;
    const win = view();
    if (spinFrame !== null && spinWindow !== win) {
      spinWindow.cancelAnimationFrame(spinFrame);
      spinFrame = null;
    }
    if (spinFrame !== null || win.document.hidden) return;
    spinWindow = win;
    spinFrame = win.requestAnimationFrame(spin);
  }
  function spin() {
    // Окно PiP имеет своё начало отсчёта. Данные и кадры сравниваем по часам панели.
    const now = performance.now();
    spinFrame = null;
    if (view().document.hidden) return;
    if (still) { drawWave(now); return; }
    const manual = grab || (monFresh() && mon.scratching);
    if (!manual && now + 0.5 < nextSpin) {
      requestSpin();
      return;
    }
    nextSpin = manual ? 0 : deadline(now, nextSpin, 1000 / 60);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (grab) {
      // пластинку держит рука
      angle = grab.recordAngle + grab.total;
      omega = 0;
    } else {
      // инерция диска: плавный разгон и остановка, как у вертушки
      omega += (spinTarget - omega) * Math.min(1, dt * 3);
      if (spinTarget === 0 && omega < 0.5) omega = 0;
      angle = (angle + omega * dt) % 360;
    }
    record.style.transform = `rotate(${angle}deg)`;
    if (manual || now + 0.5 >= nextWave || !spinTarget) {
      nextWave = manual ? 0 : deadline(now, nextWave, 1000 / 30);
      drawWave(now);
    }
    if (spinTarget || omega || grab || activity) requestSpin();
  }

  // ---------- скретч пластинкой ----------
  // Один оборот при 33⅓ об/мин — это 1,8 секунды звука, то есть 200° на секунду.
  const DEG_PER_SEC = RPM * 6;
  const platter = app.querySelector('.platter');
  let grab = null; // { recordAngle, last, total }

  const pointerAngle = e => {
    const r = platter.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
  };

  platter.addEventListener('pointerdown', e => {
    if (!mon || e.button !== 0) return;
    e.preventDefault();
    try { platter.setPointerCapture(e.pointerId); } catch (err) {}
    requestSpin();
    grab = { recordAngle: angle, last: pointerAngle(e), total: 0 };
    platter.classList.add('grabbed');
    control('scratch-start');
  });

  platter.addEventListener('pointermove', e => {
    if (!grab) return;
    const a = pointerAngle(e);
    let d = a - grab.last;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    grab.last = a;
    grab.total += d; // по часовой — вперёд, против — назад
    sendThrottled('scratch-move', { delta: grab.total / DEG_PER_SEC });
    if (still) record.style.transform = `rotate(${grab.recordAngle + grab.total}deg)`;
  });

  const release = () => {
    if (!grab) return;
    angle = grab.recordAngle + grab.total;
    grab = null;
    platter.classList.remove('grabbed');
    endScratch();
  };
  platter.addEventListener('pointerup', release);
  platter.addEventListener('pointercancel', release);
  platter.addEventListener('lostpointercapture', release);

  // ---------- обложка на этикетке пластинки ----------
  // Картинку сначала загружаем: если сайт не отдаёт её чужим страницам, остаётся обычная этикетка.
  let coverUrl = null;

  function setCover(url) {
    if (url && !/^https?:/.test(url)) url = null;
    if (url === coverUrl) return;
    coverUrl = url;
    const label = $('label');
    const backdrop = $('backdrop');
    backdrop.classList.remove('on'); // старая обложка гаснет, новая проступает после загрузки
    if (!url) {
      label.classList.remove('cover');
      label.style.removeProperty('--cover');
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (coverUrl !== url) return;
      const css = `url("${url.replace(/["\\\n]/g, encodeURIComponent)}")`;
      label.style.setProperty('--cover', css);
      label.classList.add('cover');
      setTimeout(() => {
        if (coverUrl !== url) return;
        backdrop.style.setProperty('--cover', css);
        backdrop.classList.add('on');
      }, 350);
    };
    img.src = url;
  }

  function reset() {
    waveDirty = true;
    levels.fill(0);
    activity = 0;
    requestSpin();
  }

  function setSpeed(target, scratching) {
    if (spinTarget !== target || scratching) requestSpin();
    if (!!spinTarget !== !!target) app.classList.toggle('spinning', !!target);
    spinTarget = target;
  }

  return { requestSpin, invalidateWave, setCover, reset, setSpeed };
}

function createTheme() {
  // ---------- цвета сайта ----------
  // Фон и текст берём со страницы, акцент — из иконки сайта
  // (красный у YouTube, жёлтый у Яндекс Музыки, оранжевый у SoundCloud...).
  const THEME_VARS = ['--bg', '--panel', '--line', '--fg', '--muted', '--pink', '--on-accent'];
  const DEFAULT_ACCENT = [236, 144, 167]; // #EC90A7 — брэнд-акцент (см. palette.css)
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });

  // любой цвет CSS → [r, g, b, a]
  function parseColor(str) {
    if (!str) return null;
    probe.fillStyle = '#010203';
    probe.fillStyle = str;
    const n = probe.fillStyle;
    if (n === '#010203' && !/^#010203$/i.test(str.trim())) return null;
    if (n[0] === '#') return [1, 3, 5].map(i => parseInt(n.slice(i, i + 2), 16)).concat(1);
    const m = n.match(/[\d.]+/g);
    return m ? [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]] : null;
  }

  const css = c => `rgb(${c.slice(0, 3).map(Math.round).join(', ')})`;
  const rgba = (c, a) => `rgba(${c.slice(0, 3).map(Math.round).join(', ')}, ${a})`;
  const mix = (a, b, t) => a.slice(0, 3).map((v, i) => v + (b[i] - v) * t);
  const luminance = c => {
    const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  function toHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function fromHsl(h, s, l) {
    h = ((h % 360) + 360) % 360;
    const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }

  // самый «весомый» насыщенный цвет иконки
  function dominantColor(img) {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, 32, 32);
    const d = x.getImageData(0, 0, 32, 32).data;
    const buckets = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const [h, sat, l] = toHsl([d[i], d[i + 1], d[i + 2]]);
      if (sat < 0.3 || l < 0.15 || l > 0.9) continue;
      const k = Math.round(h / 15) % 24;
      const b = buckets.get(k) || { w: 0, r: 0, g: 0, b: 0 };
      const w = sat * (1 - Math.abs(l - 0.5));
      b.w += w; b.r += d[i] * w; b.g += d[i + 1] * w; b.b += d[i + 2] * w;
      buckets.set(k, b);
    }
    let best = null;
    for (const b of buckets.values()) if (!best || b.w > best.w) best = b;
    return best && best.w > 3 ? [best.r / best.w, best.g / best.w, best.b / best.w] : null;
  }

  const accentCache = new Map(); // host -> [r, g, b] | null

  function faviconAccent(pageUrl) {
    let host;
    try { host = new URL(pageUrl).host; } catch (e) { return Promise.resolve(null); }
    if (accentCache.has(host)) return Promise.resolve(accentCache.get(host));
    return new Promise(resolve => {
      const url = new URL(chrome.runtime.getURL('/_favicon/'));
      url.searchParams.set('pageUrl', pageUrl);
      url.searchParams.set('size', '32');
      const img = new Image();
      img.onload = () => {
        let c = null;
        try { c = dominantColor(img); } catch (e) {}
        accentCache.set(host, c);
        resolve(c);
      };
      img.onerror = () => resolve(null);
      img.src = url.toString();
    });
  }

  // вторичный текст: приглушённее основного, но не ниже 4.5:1 к фону
  function mutedColor(fg, bg) {
    let t = 0.42;
    while (t > 0 && contrast(mix(fg, bg, t), bg) < 4.5) t -= 0.03;
    return mix(fg, bg, Math.max(t, 0));
  }

  function buildPalette(theme, accent) {
    const meta = parseColor(theme.themeColor);
    let bg = parseColor(theme.bg);
    if (!bg || bg[3] < 0.5) bg = meta && meta[3] >= 0.5 ? meta : null;
    if (!bg) return null;
    const light = luminance(bg) > 0.4;

    let fg = parseColor(theme.fg);
    if (!fg || contrast(fg, bg) < 4.5) fg = light ? [24, 22, 28] : [238, 236, 242];

    // акцент: иконка → theme-color, если он цветной → фирменный розовый
    if (!accent && meta && toHsl(meta)[1] > 0.35) accent = meta;
    const [h, sat0] = toHsl(accent || DEFAULT_ACCENT);
    const sat = Math.max(0.6, sat0);
    // на светлом фоне акцент темнее, на тёмном — светлее, чтобы читался
    const al = light ? 0.45 : 0.6;

    const pink = fromHsl(h, sat, al);
    // на закрашенной кнопке — белый или почти чёрный, что читается лучше
    const onAccent = contrast(pink, [255, 255, 255]) >= contrast(pink, [18, 18, 20]) ? [255, 255, 255] : [18, 18, 20];
    return {
      '--on-accent': css(onAccent),
      '--bg': css(bg),
      '--fg': css(fg),
      '--muted': css(mutedColor(fg, bg)),
      '--line': css(mix(bg, fg, 0.16)),
      '--panel': css(mix(bg, fg, 0.05)),
      '--pink': css(pink),
    };
  }

  let themeKey = '';
  const waveColors = {};

  function readWaveColors() {
    const st = getComputedStyle(document.documentElement);
    waveColors.fg = parseColor(st.getPropertyValue('--fg').trim()) || DEFAULT_ACCENT;
  }

  function applyPalette(palette) {
    for (const { style } of roots()) {
      for (const v of THEME_VARS) style.removeProperty(v);
      if (palette) for (const [k, v] of Object.entries(palette)) style.setProperty(k, v);
    }
    readWaveColors();
    visuals.invalidateWave();
  }

  function resetTheme() {
    themeKey = '';
    fontKey = '';
    applyPalette(null);
    applyFonts(null);
  }

  // ---------- шрифт сайта ----------
  // Страница присылает имена шрифтов и где их взять: правила @font-face
  // или адреса таблиц стилей, которые она сама прочитать не может (Google Fonts и т.п.).
  const FONT_VARS = ['--font', '--font-display'];
  const FALLBACK_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const MAX_FACES = 24, MAX_BYTES = 3e6;
  const loadedFonts = new Set();  // url|weight|range
  const fileCache = new Map();    // url -> Promise<ArrayBuffer | null>
  const sheetCache = new Map();   // url -> Promise<css>
  let fontKey = '';

  const quote = f => `"${f.replace(/"/g, '')}"`;
  const safeUrl = u => /^(https?:|data:)/.test(u);

  // подключаем только начертания для латиницы и кириллицы
  function coversText(range) {
    if (!range) return true;
    return range.split(',').some(part => {
      const m = part.trim().match(/^U\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/i);
      if (!m) return false;
      const lo = parseInt(m[1].replace(/\?/g, '0'), 16);
      const hi = m[2] ? parseInt(m[2], 16) : parseInt(m[1].replace(/\?/g, 'f'), 16);
      return (lo <= 0x7a && hi >= 0x41) || (lo <= 0x44f && hi >= 0x410);
    });
  }

  // и только обычное начертание весом 400–700 — больше панели не нужно
  function coversWeight(weight) {
    const w = String(weight).trim().replace('normal', '400').replace('bold', '700').split(/\s+/).map(Number);
    const lo = w[0], hi = w.length > 1 ? w[1] : w[0];
    return [400, 500, 600, 700].some(x => x >= lo && x <= hi);
  }

  const usefulFace = f => safeUrl(f.url) && (f.style || 'normal').trim() === 'normal'
    && coversWeight(f.weight) && coversText(f.range);

  function parseFaceCss(css, base, want) {
    const faces = [];
    for (const block of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
      const props = {};
      for (const p of block[1].matchAll(/([\w-]+)\s*:\s*([^;]+);?/g)) props[p[1].toLowerCase()] = p[2].trim();
      const family = (props['font-family'] || '').replace(/^["']|["']$/g, '');
      if (!want.has(family.toLowerCase())) continue;
      const urls = [...(props.src || '').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map(m => m[1]);
      const best = urls.find(u => /\.woff2/.test(u)) || urls.find(u => /\.woff/.test(u)) || urls[0];
      let url;
      try { url = new URL(best, base).href; } catch (e) { continue; }
      faces.push({ family, url, weight: props['font-weight'] || '400', style: props['font-style'] || 'normal', range: props['unicode-range'] || '' });
    }
    return faces;
  }

  function sheetFaces(url, want) {
    if (!sheetCache.has(url)) {
      sheetCache.set(url, fetch(url, { credentials: 'omit' }).then(r => r.ok ? r.text() : '').catch(() => ''));
    }
    return sheetCache.get(url).then(css => css.length > MAX_BYTES ? [] : parseFaceCss(css, url, want));
  }

  const faceKey = f => `${f.url}|${f.weight}|${f.range}`;

  // Google Fonts отдаёт один и тот же (вариативный) файл для всех толщин,
  // поэтому файл качаем один раз, а начертания регистрируем для каждой толщины
  function fontFile(url) {
    if (!fileCache.has(url)) {
      fileCache.set(url, fetch(url, { credentials: 'omit' })
        .then(r => r.ok ? r.arrayBuffer() : null)
        .then(buf => buf && buf.byteLength <= MAX_BYTES ? buf : null)
        .catch(() => null));
    }
    return fileCache.get(url);
  }

  async function loadFace(f) {
    if (loadedFonts.has(faceKey(f))) return;
    const buf = await fontFile(f.url);
    if (!buf) return;
    try {
      const face = new FontFace(f.family, buf, { weight: f.weight, style: 'normal', ...(f.range ? { unicodeRange: f.range } : {}) });
      await face.load();
      document.fonts.add(face);
      loadedFonts.add(faceKey(f));
      const rec = { family: f.family, buf, desc: { weight: f.weight, style: 'normal', ...(f.range ? { unicodeRange: f.range } : {}) } };
      fontFaces.push(rec);
      if (view() !== window) addFontTo(view(), rec);
    } catch (e) {}
  }

  // у окна поверх всех окон свой набор шрифтов — добавляем туда те же
  const fontFaces = []; // { family, buf, desc }
  function addFontTo(win, rec) {
    try {
      const face = new win.FontFace(rec.family, rec.buf, rec.desc);
      face.load().then(() => win.document.fonts.add(face)).catch(() => {});
    } catch (e) {}
  }

  async function applySiteFonts(fonts) {
    if (!fonts || !fonts.text) { fontKey = ''; applyFonts(null); return; }
    const key = JSON.stringify(fonts);
    if (key === fontKey) return;
    fontKey = key;

    const want = new Set([fonts.text, fonts.display].map(f => f.toLowerCase()));
    let faces = fonts.faces.slice();
    const found = family => faces.some(f => f.family.toLowerCase() === family);
    for (const url of fonts.sheets) {
      if ([...want].every(found)) break;
      if (safeUrl(url)) faces.push(...await sheetFaces(url, want));
    }
    const seen = new Set();
    faces = faces.filter(f => usefulFace(f) && !seen.has(faceKey(f)) && seen.add(faceKey(f))).slice(0, MAX_FACES);
    await Promise.all(faces.map(loadFace));
    // даже если файлы не скачались, шрифт мог оказаться установленным в системе
    if (fontKey === key) applyFonts(fonts);
  }

  function applyFonts(fonts) {
    for (const { style } of roots()) {
      for (const v of FONT_VARS) style.removeProperty(v);
      if (!fonts) continue;
      style.setProperty('--font', `${quote(fonts.text)}, ${FALLBACK_FONT}`);
      style.setProperty('--font-display', `${quote(fonts.display)}, ${quote(fonts.text)}, ${FALLBACK_FONT}`);
    }
  }

  // ---------- цвета сайта по памяти ----------
  // Страница, к которой расширение не подключилось, свои цвета не пришлёт. Для сайтов, где эффект
  // включён, помним их с прошлого раза (без адреса страницы); для остальных — тёмная панель
  // с акцентом из иконки сайта.
  const DEFAULT_THEME = { bg: '#151515', fg: '#BDBBB5', themeColor: null, fonts: null };
  let themes = {}; // сайт (origin) -> { bg, fg, themeColor, fonts }
  chrome.storage.local.get({ themes: {} }, saved => { themes = saved.themes; });

  function rememberTheme(theme) {
    if (!tabSite || !s.sites[tabSite]) return;
    const { url, ...rest } = theme;
    if (JSON.stringify(themes[tabSite]) === JSON.stringify(rest)) return;
    themes[tabSite] = rest;
    // сайты, на которых эффект выключили, забываем
    for (const site in themes) if (!s.sites[site]) delete themes[site];
    chrome.storage.local.set({ themes });
  }

  function fallbackTheme() {
    if (!tabSite) { resetTheme(); return; } // на служебных страницах красить не во что
    applyTheme({ ...(themes[tabSite] || DEFAULT_THEME), url: tabUrl });
  }

  function onSiteTheme(theme) {
    rememberTheme(theme);
    applyTheme(theme);
  }

  function applyTheme(theme) {
    const key = JSON.stringify(theme);
    if (key === themeKey) return;
    themeKey = key;
    applySiteFonts(theme.fonts);
    faviconAccent(theme.url).then(accent => {
      if (themeKey !== key) return; // пока грузилась иконка, сайт сменился
      applyPalette(buildPalette(theme, accent));
    });
  }

  readWaveColors();

  function copyFonts(win) {
    for (const rec of fontFaces) addFontTo(win, rec);
  }

  return { waveColors, rgba, fallbackTheme, onSiteTheme, copyFonts };
}

// ---------- горячие клавиши ----------
const COMMANDS = {
  _execute_action: 'cmdOpen',
  toggle: 'cmdToggle',
  slower: 'cmdSlower',
  faster: 'cmdFaster',
};

let commandList = [];
chrome.commands.getAll(list => {
  commandList = list;
  renderKeys();
});

function renderKeys() {
  const dl = $('keys');
  dl.textContent = '';
  const commands = commandList.filter(c => c.name in COMMANDS);
  const assigned = commands.some(c => c.shortcut);
  $('shortcuts').textContent = t(assigned ? 'change' : 'assignShortcuts');
  if (!assigned) return;
  for (const c of commands) {
    const dt = document.createElement('dt');
    dt.textContent = c.shortcut || t('notSet');
    dt.dir = 'ltr';
    dt.classList.toggle('unset', !c.shortcut);
    const dd = document.createElement('dd');
    dd.textContent = t(COMMANDS[c.name]);
    dl.append(dt, dd);
  }
}

$('shortcuts').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// При самом первом открытии панели после установки эффект сразу включается на сайте вкладки:
// ключ welcomed запоминает, что это уже было, и дальше выбор остаётся за пользователем.
// Ключ false ставит только background при свежей установке (reason 'install'): у старых
// пользователей его нет – значит, true, и ничего само не включается.
// Только когда страница вкладки ответила на ping: на вкладках, где расширение не работает
// (Chrome Web Store, chrome://), приветствие не тратится.
let welcomed = true;
let pinged = false;
function welcome() {
  if (welcomed || !pinged || !canToggle()) return;
  welcomed = true;
  chrome.storage.local.set({ welcomed: true });
  if (!s.sites[tabSite]) update({ sites: screwedSitesWith(s.sites, tabSite, true) });
}

function createMiniPlayer() {
  // ---------- мини-плеер поверх всех окон ----------
  // Document Picture-in-Picture — то же окно, что у мини-плеера Spotify.
  // Переносим в него весь интерфейс, а когда окно закрывают — возвращаем в панель.
  // Окно живёт, пока открыта боковая панель: закроется панель — закроется и оно.
  let pipWin = null;
  const view = () => pipWin || window;
  function resumeView() {
    if (view().document.hidden) return;
    renderLive();
    renderProgress();
    visuals.invalidateWave();
  }
  addEventListener('visibilitychange', resumeView);
  addEventListener('resize', visuals.invalidateWave);
  const raf = cb => view().requestAnimationFrame(cb);
  const roots = () => pipWin ? [document.documentElement, pipWin.document.documentElement] : [document.documentElement];
  const popped = document.getElementById('popped');
  let toastTimer = null;

  function toast(text, sticky = false) {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    if (!sticky) toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
  }

  function renderPopout() {
    const btn = $('popout');
    const label = pipWin ? t('popIn') : t('popOut');
    setTip(btn, label);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(!!pipWin));
    document.getElementById('popped-text').textContent = t('poppedOut');
    document.getElementById('popin').textContent = t('popIn');
    document.getElementById('launch-text').textContent = pipWin ? t('launcherOpen') : t('launchText');
    document.getElementById('launch-btn').textContent = t('launchBtn');
    document.getElementById('launch-btn').hidden = !!pipWin;
  }

  // Боковая панель открыть окно поверх всех окон не может — открываем вкладку-запускатель
  // рядом с вкладкой, где играет музыка. Окно открывается по нажатию кнопки в ней.
  async function openLauncher() {
    if (activeTabId === null) return;
    const tab = await chrome.tabs.get(activeTabId).catch(() => null);
    if (!tab) return;
    const url = chrome.runtime.getURL(`panel.html?pip&win=${tab.windowId}&tab=${tab.id}`);
    chrome.tabs.create({ windowId: tab.windowId, url, index: tab.index + 1 });
  }

  // Высота мини-плеера по содержимому, чтобы снизу не оставалось пустого места.
  // Меряем до открытия окна: после него менять размер Chrome без клика не даёт.
  const MINI_WIDTH = 360;
  function miniHeight() {
    const body = document.body.classList;
    const wasLauncher = body.contains('launcher');
    const progress = $('progress'), progressHidden = progress.hidden;
    body.remove('launcher');
    body.add('mini');
    progress.hidden = false; // прогресс появится, как только заиграет трек
    const prev = app.getAttribute('style');
    app.style.cssText = `position:absolute;visibility:hidden;left:0;top:0;width:${MINI_WIDTH - 28}px`;
    const h = Math.ceil(app.getBoundingClientRect().height) + 22; // + отступы body.mini
    if (prev === null) app.removeAttribute('style'); else app.setAttribute('style', prev);
    progress.hidden = progressHidden;
    body.remove('mini');
    if (wasLauncher) body.add('launcher');
    return h;
  }

  async function popOut() {
    if (pipWin) { pipWin.close(); return; }
    // из боковой панели Chrome окно поверх всех окон не открывает — сразу вкладка-запускатель
    if (!isLauncher) { openLauncher(); return; }
    let win, timeoutId;
    try {
      // если Chrome не ответит, не ждём вечно — покажем ошибку
      const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('no response from Chrome in 4 s')), 4000);
      });
      const size = { width: MINI_WIDTH, height: miniHeight() };
      win = await Promise.race([window.documentPictureInPicture.requestWindow(size), timeout]);
    } catch (e) {
      // точный текст ошибки — чтобы было понятно, что именно не так
      diagnose('mini-player');
      const err = document.getElementById('launch-error');
      err.textContent = `${t('pipUnsupported')} (${e.name}: ${e.message})`;
      err.hidden = false;
      return;
    } finally {
      clearTimeout(timeoutId);
    }
    pipWin = win;
    const doc = win.document;
    doc.title = 'Screwify';
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('panel.css');
    doc.head.append(link);
    // язык, направление письма, цвета и шрифт сайта — как в панели
    const root = doc.documentElement;
    root.lang = document.documentElement.lang;
    root.dir = document.documentElement.dir;
    root.setAttribute('style', document.documentElement.getAttribute('style') || '');
    copyFonts(win);

    doc.body.classList.add('mini');
    doc.body.append(app);
    doc.addEventListener('visibilitychange', resumeView);
    win.addEventListener('resize', visuals.invalidateWave);
    win.addEventListener('pagehide', ranges.commit);
    resumeView();
    popped.hidden = isLauncher; // у вкладки-запускателя свой текст
    win.addEventListener('pointerup', onPointerUp);
    win.addEventListener('pagehide', () => {
      // вкладка-запускатель больше не нужна: закрыли мини-плеер — закрываем и её
      if (isLauncher) { if (selfTabId !== null) chrome.tabs.remove(selfTabId); return; }
      document.body.insertBefore(app, popped);
      popped.hidden = true;
      pipWin = null;
      renderPopout();
      resumeView(); // анимация шла от окна, которого больше нет
    });
    renderPopout(); // анимация сама переедет в новое окно со следующего кадра
    // возвращаем пользователя на вкладку с музыкой
    if (isLauncher && activeTabId !== null) chrome.tabs.update(activeTabId, { active: true }).catch(() => {});
  }

  $('popout').addEventListener('click', popOut);

  document.getElementById('launch-btn').addEventListener('click', popOut);
  document.getElementById('popin').addEventListener('click', () => pipWin && pipWin.close());

  return { view, raf, roots, renderPopout, popOut, toast };
}

// ---------- поделиться ----------
// Ссылка на ту же страницу сайта + наши настройки (#screwed=s70-p1-c50-t20).
// У получателя расширение забирает их ещё до запуска кода сайта.
async function share() {
  const pageUrl = sources.pageUrl();
  if (!reachable || !pageUrl || !/^https?:/.test(pageUrl)) { toast(t('shareNoPage')); return; }
  const { meta } = live();
  const track = meta && meta.title ? [meta.artist, meta.title].filter(Boolean).join(' – ') : '';
  const link = screwedLandingUrl(screwedShareUrl(pageUrl, s), track, resolveLang(s.lang));
  if (await copyText(link)) toast(t('shareCopied'));
  else toast(link, true); // буфер обмена недоступен — показываем ссылку, чтобы скопировать вручную
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // старый способ: работает там, где новый API закрыт
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0';
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) {}
    area.remove();
    return ok;
  }
}

$('share').addEventListener('click', share);

// ---------- закрыли панель — выключаем эффект на её вкладке ----------
// Фоновый скрипт держит связь с панелью и мини-плеером каждой вкладки и выключает на ней эффект,
// когда не осталось ни того, ни другого. Раз в 20 секунд напоминаем о себе,
// чтобы Chrome не усыпил фоновый скрипт и он заметил закрытие.
const connectToBackground = createPanelConnection();

function createPanelConnection() {
  let port = null, heartbeat = null, retry = null, closed = false;

  function disconnect(old) {
    if (old !== port) return;
    port = null;
    clearInterval(heartbeat);
    if (!closed && retry === null) {
      retry = setTimeout(() => {
        retry = null;
        connect();
      }, 500);
    }
  }

  function connect() {
    if (closed || port || activeTabId === null) return;
    try {
      const current = chrome.runtime.connect({ name: `${isLauncher ? 'mini' : 'panel'}:${activeTabId}` });
      port = current;
      current.onDisconnect.addListener(() => disconnect(current));
      heartbeat = setInterval(() => {
        try { current.postMessage('alive'); }
        catch { disconnect(current); }
      }, 20000);
    } catch {
      diagnose('connect');
      disconnect(port);
    }
  }

  addEventListener('pagehide', () => {
    closed = true;
    pingSequence++;
    clearInterval(pingTimer);
    clearTimeout(retry);
    retry = null;
    const current = port;
    disconnect(current);
    try { current?.disconnect(); } catch {}
    if (activeTabId === null) return;
    try { chrome.runtime.sendMessage({ type: SCREWED_MSG.panelClosed, tabId: activeTabId }).catch(() => {}); } catch {}
  });
  addEventListener('pageshow', event => {
    if (!event.persisted || !closed) return;
    closed = false;
    pingTimer = setInterval(ping, 2500);
    connect();
    ping();
  });
  return connect;
}

// Запуск после регистрации обработчиков и инициализации компонентов.
screwedMigrate();
chrome.storage.local.get({ ...panelDefaults, presetId: null, presetDraft: null, [SCREWED_USER_PRESETS_KEY]: [], welcomed: true }, ({
  welcomed: seen, presetId, [SCREWED_USER_PRESETS_KEY]: userPresets, ...saved
}) => {
  Object.assign(s, saved);
  // Старая «стена» остаётся на панели даже после перевода ручки в ноль.
  const order = screwedEffectOrder(s);
  if (!Array.isArray(s.effectOrder) || order.join() !== s.effectOrder.join()) {
    s.effectOrder = order;
    chrome.storage.local.set({ effectOrder: order });
  }
  s.glitch = screwedGlitchSnap(s.glitch); // ползунок и кнопка «вкл = 1» из прошлых версий – ближайшая ступень (вкл – x3)
  presets.init(userPresets, presetId);
  welcomed = seen;
  loaded = true;
  welcome();
  applyLang();
  renderControls();
  requestSpin();
});

// К какой вкладке привязана панель, сказано в её адресе (?tab=…). Если нет — берём вкладку,
// которая сейчас открыта в окне панели.
const boundTabId = Number(params.get('tab')) || null;
if (isLauncher) {
  chrome.tabs.getCurrent(tab => { selfTabId = tab ? tab.id : null; });
  document.getElementById('launch').hidden = false;
}
if (boundTabId) {
  chrome.tabs.get(boundTabId).then(bindTab).catch(() => bindTab(null));
} else {
  chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => bindTab(tab)).catch(() => bindTab(null));
}
