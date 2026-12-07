import { PocketVoyager, VOYAGER_THEMES, VOYAGER_POSES, VOYAGER_EXPRESSIONS, VOYAGER_EYE_SHAPES, clearVoyagers } from './pvoyagers.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';

const PARTS = {
  'head':        { k: 'headAngle', sel: '#head-group',  label: 'Head',          circle: [11.2, 15] },
  'torso':       { k: 'bodyAngle', sel: '#vrig',        label: 'Torso',         d: 'M30 20v18', w: 9 },
  'arm-l-upper': { k: 'lArm',      sel: '#arm-l-upper', label: 'Left Arm',      d: 'M0 0v6.5' },
  'arm-l-lower': { k: 'lElbow',    sel: '#arm-l-lower', label: 'Left Forearm',  d: 'M0 0v6.5' },
  'arm-r-upper': { k: 'rArm',      sel: '#arm-r-upper', label: 'Right Arm',     d: 'M0 0v6.5' },
  'arm-r-lower': { k: 'rElbow',    sel: '#arm-r-lower', label: 'Right Forearm', d: 'M0 0v6.5' },
  'leg-l-upper': { k: 'lLeg',      sel: '#leg-l-upper', label: 'Left Thigh',    d: 'M0 0v7.5' },
  'leg-l-lower': { k: 'lKnee',     sel: '#leg-l-lower', label: 'Left Shin',     d: 'M0 0v7.5' },
  'leg-r-upper': { k: 'rLeg',      sel: '#leg-r-upper', label: 'Right Thigh',   d: 'M0 0v7.5' },
  'leg-r-lower': { k: 'rKnee',     sel: '#leg-r-lower', label: 'Right Shin',    d: 'M0 0v7.5' },
};

clearVoyagers();
const { width, height } = $('stage').getBoundingClientRect();
const pv = new PocketVoyager({ theme: 'whisper', scale: 4.8, bounds: '#stage', x: width / 2, y: height / 2 });
[pv.wrapper, pv.svg].forEach((el) => el.style.setProperty('pointer-events', 'auto', 'important'));

const setScale = (s) => {
  pv.scale = s;
  pv.wrapper.style.setProperty('width', `${110 * s}px`, 'important');
  pv.wrapper.style.setProperty('height', `${100 * s}px`, 'important');
  pv.svg.setAttribute('width', 110 * s);
  pv.svg.setAttribute('height', 100 * s);
};

const mk = (tag, attrs) => Object.entries(attrs).reduce((el, [k, v]) => (el.setAttribute(k, v), el), document.createElementNS(NS, tag));
const toSvgPt = (svg, x, y) => Object.assign(svg.createSVGPoint(), { x, y }).matrixTransform(svg.getScreenCTM().inverse());
const jointPos = (sel) => pv.svg.createSVGPoint().matrixTransform(pv.svg.querySelector(sel).getScreenCTM());

// Studio exports presets you make to localStorage and then merges them into pvdata.json.
const BUILTIN = {
  pose: ['idle', 'sit', 'lieBack', 'sleep', 'lieStomach', 'wave', 'cheer', 'stretch', 'lookAround', 'dance'],
  theme: ['whisper', 'plum', 'coral', 'ink'],
  expression: ['neutral', 'happy', 'sleepy', 'surprised', 'squint', 'blank', 'wink'],
};
const LS_KEYS = { pose: 'pv-studio-poses', color: 'pv-studio-themes', expression: 'pv-studio-expressions' };
const loadSaved = (key) => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; } };
const savedPoses = loadSaved(LS_KEYS.pose);
const savedThemes = loadSaved(LS_KEYS.color);
const savedExpressions = loadSaved(LS_KEYS.expression);
Object.assign(VOYAGER_POSES, savedPoses);
Object.assign(VOYAGER_THEMES, savedThemes);
Object.assign(VOYAGER_EXPRESSIONS, savedExpressions);

const flash = (btn, text = 'Saved!') => {
  const label = btn.textContent;
  btn.textContent = text;
  setTimeout(() => (btn.textContent = label), 1200);
};

const outlines = {};
for (const [id, p] of Object.entries(PARTS)) {
  const host = pv.svg.querySelector(id === 'torso' ? '#body-group' : p.sel);
  if (!host) continue;

  const shape = (r, w, color, extra = {}) => p.circle
    ? mk('circle', { cx: 0, cy: 0, r, fill: color, ...extra })
    : mk('path', { d: p.d, fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', ...extra });

  const rim = shape(p.circle?.[0], p.w ?? 8.5, '#fff', { 'pointer-events': 'none', style: 'display:none' });
  const hit = shape(p.circle?.[1], 16, 'transparent');
  hit.dataset.part = id;

  host.prepend(rim);
  host.append(hit);
  outlines[id] = rim;
}

let tab = 'pose', playing = true, roaming = false, idx = 0, hovered = null, drag = null, eyeDrag = null, frameExpr = [];
let theme = { ...VOYAGER_THEMES.whisper };
let face = { name: 'neutral', l: 'normal', r: 'normal', size: 1 };
let pose = { speed: 0.14, bob: 0, expression: 'neutral', frames: [{ ...VOYAGER_POSES.idle }] };

const applyFace = (name) => {
  const d = VOYAGER_EXPRESSIONS[name] ?? VOYAGER_EXPRESSIONS.neutral;
  const [l, r = l] = [].concat(d.eyes);
  face = { name, l, r, size: d.size ?? 1 };
};

const DEFAULT_NOTE = 'Drag any limb, head, or torso to pose';
const setNote = (text) => {
  if (roaming) text = 'Free roam! Press Play to resume editing';
  else if (text === DEFAULT_NOTE && !playing) text = 'Paused — drag a limb to keep editing';
  $('note').textContent = text;
};

function updateOutline() {
  const act = drag?.part || hovered;
  Object.entries(outlines).forEach(([id, el]) => (el.style.display = !roaming && id === act ? 'inline' : 'none'));
  if (!roaming && act && !drag && act !== 'torso') {
    const p = jointPos(PARTS[act].sel);
    $('guide').innerHTML = `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#111114" stroke="#fff" stroke-width="1.5"/>`;
  } else if (!drag) {
    $('guide').innerHTML = '';
  }
}

const compactFrame = (f, i) => {
  const out = Object.fromEntries(Object.entries(f).filter(([k, v]) => k in VOYAGER_POSES.idle && v !== VOYAGER_POSES.idle[k]));
  const expr = frameExpr[i];
  if (expr) out.expression = expr;
  return out;
};

const currentExport = () => ({
  color: ['Theme JSON', theme],
  face: ['Face JSON', {
    expression: { [face.name]: VOYAGER_EXPRESSIONS[face.name] },
    eyeShapes: { l: { [face.l]: VOYAGER_EYE_SHAPES.l[face.l] }, r: { [face.r]: VOYAGER_EYE_SHAPES.r[face.r] } },
  }],
  pose: ['Pose JSON', (() => {
    let frames = pose.frames.map(compactFrame).filter((f) => Object.keys(f).length);
    if (!frames.length) frames = pose.frames.map((f) => ({ ...f }));
    return frames.length === 1 ? { ...frames[0], expression: face.name } : { speed: pose.speed, bob: pose.bob, expression: face.name, frames };
  })()],
}[tab]);

const frameExpression = (i = idx) => (frameExpr?.[i] ? VOYAGER_EXPRESSIONS[frameExpr[i]] ?? null : null);

const applyPoseToVoyager = (resetTick = true) => {
  if (roaming) return;
  setScale(4.8);
  const savedTick = pv.anim.poseTick;
  pv.setPose({ ...pose, frames: playing ? pose.frames : [pose.frames[idx]] });
  if (!resetTick) pv.anim.poseTick = savedTick;
  pv.setExpression(frameExpression() ?? VOYAGER_EXPRESSIONS[face.name]);
};

const refreshJson = () => {
  const [label, data] = currentExport();
  $('json-lbl').textContent = label;
  $('json').value = JSON.stringify(data, null, 2);
};

function sync(resetTick = true) {
  VOYAGER_EXPRESSIONS[face.name] = { eyes: [face.l, face.r], ...(face.size !== 1 && { size: face.size }) };
  pose.expression = face.name;
  if (face.name === 'custom' && $('poses').value) $('poses').value = '';

  applyPoseToVoyager(resetTick);
  refreshJson();
  const sel = $('expr-select');
  if (document.activeElement !== sel) sel.value = frameExpr[idx] ?? '';
  const bound = frameExpr[idx];
  $('expr-frame-lbl').textContent = bound
    ? `Frame ${idx + 1}: ${bound}`
    : `Frame ${idx + 1}: inherits pose expression`;

  const [lPts, rPts] = [VOYAGER_EYE_SHAPES.l[face.l], VOYAGER_EYE_SHAPES.r[face.r]];
  if (lPts && rPts) {
    const poly = (pts) => `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#71717a" stroke-width="0.45" stroke-linecap="round"/>`;
    const dots = (pts, s) => pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="0.65" fill="#f4f4f5" data-side="${s}" data-pt="${i}" style="cursor:grab"/>`).join('');
    $('eye-pad').innerHTML = poly(lPts) + poly(rPts) + dots(lPts, 'l') + dots(rPts, 'r');
  }
  updateOutline();
}

const setPlay = (v) => {
  roaming = false;
  playing = v;
  $('roam').classList.remove('on');
  $('play').classList.toggle('on', v);
  $('play').textContent = v ? 'Pause' : 'Play';
  sync();
  setNote(hovered ? `Editing: ${PARTS[hovered].label}` : DEFAULT_NOTE);
};

const paint = () => Object.entries(theme).forEach(([k, v]) => pv.svg.style.setProperty(`--pv-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}`, v));

function render() {
  $('swatches').innerHTML = Object.entries(theme).map(([k, v]) => `<div class="row"><input type="color" data-k="${k}" value="${v}"><span>${k}</span></div>`).join('');
  $('exprs').innerHTML = Object.keys(VOYAGER_EXPRESSIONS).map((k) => `<button class="${face.name === k ? 'on' : ''}" data-e="${k}">${k}</button>`).join('');
  ['l', 'r'].forEach((s) => ($(`eye-${s}`).innerHTML = Object.keys(VOYAGER_EYE_SHAPES[s]).map((sh) => `<button class="${face[s] === sh ? 'on' : ''}" data-side="${s}" data-sh="${sh}">${sh}</button>`).join('')));
  $('sculpt-lbl').textContent = face.l === 'custom' || face.r === 'custom' ? 'Sculpted Eye Curve (Drag Dots)' : 'Sculpt Eye Curve (Drag Dots)';
  $('eye-size').value = face.size;
  $('frames').innerHTML = pose.frames.map((_, i) => `<button class="${i === idx ? 'on' : ''}" data-i="${i}">${i + 1}</button>`).join('');
  $('speed').value = pose.speed;
  $('bob').value = pose.bob;
  sync();
}

const fillGrouped = (select, names, builtin, placeholder) => {
  select.replaceChildren(new Option(placeholder, ''));
  const group = (label, list) => {
    if (!list.length) return;
    const g = document.createElement('optgroup');
    g.label = label;
    list.forEach((n) => g.appendChild(new Option(n, n)));
    select.appendChild(g);
  };
  group('Built in', names.filter((n) => builtin.includes(n)));
  group('Your presets', names.filter((n) => !builtin.includes(n)));
};

const refreshSelects = () => {
  fillGrouped($('poses'), Object.keys(VOYAGER_POSES), BUILTIN.pose, '');
  fillGrouped($('themes'), Object.keys(VOYAGER_THEMES), BUILTIN.theme, '');
  fillGrouped($('expr-select'), Object.keys(VOYAGER_EXPRESSIONS), BUILTIN.expression, '(inherit pose expression)');
};

const loadPoseDef = (def) => {
  pose = {
    speed: def.speed ?? 0.14,
    bob: def.bob ?? 0,
    expression: def.expression ?? 'neutral',
    frames: (Array.isArray(def.frames) ? def.frames : [def]).map((f) => {
      const { expression, ...angles } = f;
      return { ...VOYAGER_POSES.idle, ...angles, ...(expression ? { expression } : {}) };
    }),
  };
  frameExpr = pose.frames.map((f) => (f.expression && f.expression !== pose.expression ? f.expression : null));
  applyFace(pose.expression);
  idx = 0;
};

const loadExpression = (name) => {
  const d = VOYAGER_EXPRESSIONS[name];
  if (!d) return;
  applyFace(name);
  render();
};

document.querySelector('nav').onclick = ({ target }) => {
  if (!target.dataset.tab) return;
  tab = target.dataset.tab;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.id === `tab-${tab}`));
  sync(false);
};

$('eye-pad').onpointerdown = ({ target: { dataset } }) => {
  if (dataset.pt === undefined) return;
  const side = dataset.side;
  VOYAGER_EYE_SHAPES[side].custom = VOYAGER_EYE_SHAPES[side][face[side]].map((p) => [...p]);
  face[side] = face.name = 'custom';
  eyeDrag = { side, pt: +dataset.pt };
  render();
};

pv.svg.onpointerover = ({ target }) => {
  hovered = target.dataset?.part ?? null;
  if (!drag && !roaming) {
    setNote(hovered ? `Editing: ${PARTS[hovered].label}` : DEFAULT_NOTE);
    updateOutline();
  }
};

pv.svg.onpointerleave = () => {
  if (!drag) {
    hovered = null;
    setNote(DEFAULT_NOTE);
    updateOutline();
  }
};

pv.svg.onpointerdown = (e) => {
  const part = e.target.dataset?.part;
  if (!part) return;
  e.preventDefault();
  setPlay(false);
  pv.svg.classList.add('grabbing');
  const { k, sel } = PARTS[part];
  const frame = pose.frames[idx];
  const p = jointPos(sel);
  drag = { part, k, p, x: e.clientX, y: e.clientY, startA: Math.atan2(e.clientY - p.y, e.clientX - p.x), startVal: frame[k] ?? VOYAGER_POSES.idle[k] ?? 0, yOff: frame.yOffset ?? 0 };
  updateOutline();
};

window.onpointermove = (e) => {
  if (eyeDrag) {
    const pt = toSvgPt($('eye-pad'), e.clientX, e.clientY);
    VOYAGER_EYE_SHAPES[eyeDrag.side].custom[eyeDrag.pt] = [+pt.x.toFixed(2), +pt.y.toFixed(2)];
    pv.anim.eyes[eyeDrag.side].setShape('custom', 0);
    return sync(false);
  }
  if (!drag) return;

  const f = pose.frames[idx];
  if (drag.part === 'torso') {
    f.bodyAngle = Math.round(drag.startVal + (e.clientX - drag.x) * 0.6);
    f.yOffset = Math.max(-25, Math.min(35, Math.round(drag.yOff + (e.clientY - drag.y) / pv.scale)));
    setNote(`Torso ${f.bodyAngle}° · Height ${f.yOffset}`);
  } else {
    f[drag.k] = Math.round(drag.startVal + (Math.atan2(e.clientY - drag.p.y, e.clientX - drag.p.x) - drag.startA) * (180 / Math.PI) * pv.facing);
    setNote(`${PARTS[drag.part].label}: ${f[drag.k]}°`);
    $('guide').innerHTML = `<line x1="${drag.p.x}" y1="${drag.p.y}" x2="${e.clientX}" y2="${e.clientY}" stroke="#fff" stroke-dasharray="3 3"/><circle cx="${drag.p.x}" cy="${drag.p.y}" r="4.5" fill="#111114" stroke="#fff" stroke-width="1.5"/>`;
  }
  sync(false);
};

window.onpointerup = () => {
  drag = eyeDrag = null;
  pv.svg.classList.remove('grabbing');
  updateOutline();
};

$('swatches').oninput = ({ target }) => {
  theme[target.dataset.k] = target.value;
  paint();
  sync(false);
};

$('themes').onchange = ({ target }) => {
  theme = { ...VOYAGER_THEMES[target.value] };
  paint();
  render();
};

$('exprs').onclick = ({ target }) => {
  if (target.dataset.e) {
    applyFace(target.dataset.e);
    render();
  }
};

['eye-l', 'eye-r'].forEach((id) => {
  $(id).onclick = ({ target: { dataset } }) => {
    if (dataset.sh) {
      face[dataset.side] = dataset.sh;
      face.name = 'custom';
      render();
    }
  };
});

$('eye-size').oninput = ({ target }) => {
  face.size = +target.value;
  face.name = 'custom';
  sync(false);
};

$('frames').onclick = ({ target }) => {
  if (target.dataset.i !== undefined) {
    idx = +target.dataset.i;
    setPlay(false);
    render();
  }
};

$('speed').oninput = ({ target }) => {
  pose.speed = +target.value;
  sync(false);
};

$('bob').oninput = ({ target }) => {
  pose.bob = +target.value;
  sync(false);
};

$('poses').onchange = ({ target }) => {
  loadPoseDef(VOYAGER_POSES[target.value]);
  setPlay(true);
  render();
};

const editFrame = (fn) => {
  fn();
  setPlay(false);
  render();
};

$('json').oninput = () => {
  let parsed;
  try {
    parsed = JSON.parse($('json').value);
  } catch {
    return; // keep the previous state until the JSON is valid again
  }

  if (tab === 'pose') {
    const { expression, speed, bob, frames, ...frame0 } = parsed;
    loadPoseDef({ expression, speed, bob, frames: frames ?? (Object.keys(frame0).length ? [frame0] : undefined) });
    setPlay(false);
    render();
  } else if (tab === 'color') {
    theme = { ...VOYAGER_THEMES.whisper, ...parsed };
    paint();
    render();
  } else if (tab === 'face' && parsed.expression?.[face.name]) {
    const [l, r = l] = [].concat(parsed.expression[face.name].eyes ?? []);
    face.l = l ?? face.l;
    face.r = r ?? face.r;
    face.size = parsed.expression[face.name].size ?? 1;
    render();
  }
};

$('mirror').onclick = () =>
  editFrame(() => {
    const f = pose.frames[idx];
    for (const [l, r] of [['lArm', 'rArm'], ['lElbow', 'rElbow'], ['lLeg', 'rLeg'], ['lKnee', 'rKnee']]) {
      [f[l], f[r]] = [-(f[r] ?? 0), -(f[l] ?? 0)];
    }
    f.headAngle = -(f.headAngle ?? 0);
    f.bodyAngle = -(f.bodyAngle ?? 0);
  });

const presetDefs = {
  pose: { lsKey: LS_KEYS.pose, store: savedPoses, target: VOYAGER_POSES, sel: 'poses', nameInput: 'preset-name', saveBtn: 'save-preset', delBtn: 'del-preset' },
  color: { lsKey: LS_KEYS.color, store: savedThemes, target: VOYAGER_THEMES, sel: 'themes', nameInput: 'theme-name', saveBtn: 'save-theme', delBtn: 'del-theme' },
  expression: { lsKey: LS_KEYS.expression, store: savedExpressions, target: VOYAGER_EXPRESSIONS, sel: 'expr-select', nameInput: 'expr-name', saveBtn: 'save-expr', delBtn: 'del-expr' },
};

const currentPreset = (kind) =>
  kind === 'color' ? { ...theme } : kind === 'expression' ? { eyes: [face.l, face.r], ...(face.size !== 1 && { size: face.size }) } : currentExport()[1];

const savePreset = (kind) => {
  const { lsKey, store, target, sel, nameInput, saveBtn } = presetDefs[kind];
  const name = $(nameInput).value.trim();
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return flash($(saveBtn), 'Invalid name');
  if (!name) return flash($(saveBtn), 'Name it first');
  if (Object.hasOwn(target, name) && !confirm(`Overwrite preset "${name}"?`)) return;

  store[name] = currentPreset(kind);
  target[name] = store[name];
  localStorage.setItem(lsKey, JSON.stringify(store));

  refreshSelects();
  $(sel).value = name;
  $(nameInput).value = '';
  if (kind === 'expression') render();
  flash($(saveBtn));
};

const deletePreset = (kind) => {
  const { lsKey, store, target, sel, delBtn } = presetDefs[kind];
  const name = $(sel).value;
  if (!Object.hasOwn(store, name)) return flash($(delBtn), 'Not a saved preset');
  if (!confirm(`Delete preset "${name}"?`)) return;

  delete store[name];
  delete target[name];
  localStorage.setItem(lsKey, JSON.stringify(store));
  refreshSelects();
  $(sel).value = '';
  flash($(delBtn), 'Deleted');
};

$('save-preset').onclick = () => savePreset('pose');
$('del-preset').onclick = () => deletePreset('pose');
$('save-theme').onclick = () => savePreset('color');
$('del-theme').onclick = () => deletePreset('color');
$('save-expr').onclick = () => savePreset('expression');
$('del-expr').onclick = () => deletePreset('expression');

$('expr-select').onchange = ({ target }) => {
  const name = target.value;
  const applyAll = $('expr-all').checked;
  if (applyAll) {
    frameExpr = pose.frames.map(() => name || null);
  } else if (name) {
    frameExpr[idx] = name;
  } else {
    frameExpr[idx] = null;
  }
  if (name) applyFace(name);
  render();
};

$('set-frame').onclick = () => {
  if (!face.name || face.name === 'custom') return flash($('set-frame'), 'Pick an expression first');
  const applyAll = $('expr-all').checked;
  if (applyAll) frameExpr = pose.frames.map(() => face.name);
  else frameExpr[idx] = face.name;
  render();
  flash($('set-frame'), 'Frame set');
};

const resetFrame = (n) => editFrame(() => {
  const i = n ?? idx;
  pose.frames.splice(i, 1, { ...VOYAGER_POSES.idle });
  frameExpr[i] = null;
});

$('reset-frame').onclick = () => resetFrame();

$('add').onclick = () =>
  editFrame(() => {
    pose.frames.push({ ...VOYAGER_POSES.idle });
    frameExpr.push(null);
    idx = pose.frames.length - 1;
  });

$('dup').onclick = () =>
  editFrame(() => {
    pose.frames.splice(idx + 1, 0, { ...pose.frames[idx] });
    frameExpr.splice(idx + 1, 0, frameExpr[idx] ?? null);
    idx++;
  });

$('del').onclick = () => {
  if (pose.frames.length > 1) {
    pose.frames.splice(idx, 1);
    frameExpr.splice(idx, 1);
    idx = Math.max(0, idx - 1);
    render();
  }
};

$('play').onclick = () => setPlay(!playing);

$('roam').onclick = () => {
  roaming = true;
  $('play').classList.remove('on');
  $('play').textContent = 'Play';
  $('roam').classList.add('on');
  setScale(1);
  pv.resumeBehavior();
  setNote(DEFAULT_NOTE);
};

$('copy').onclick = async () => {
  await navigator.clipboard.writeText($('json').value);
  const label = $('copy').textContent;
  $('copy').textContent = 'Copied!';
  setTimeout(() => ($('copy').textContent = label), 1200);
};

loadPoseDef(VOYAGER_POSES.idle);
refreshSelects();
$('poses').value = 'idle';
render();

