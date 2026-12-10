import { PocketVoyager, VOYAGER_THEMES, VOYAGER_POSES, VOYAGER_EXPRESSIONS, VOYAGER_EYE_SHAPES, clearVoyagers } from './pvoyagers.js';
import { normalizePose } from './pvanimation.js';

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

const LIMB_KEYS = { 'arm-l': ['lArm', 'lElbow'], 'arm-r': ['rArm', 'rElbow'], 'leg-l': ['lLeg', 'lKnee'], 'leg-r': ['rLeg', 'rKnee'] };
const EASE_OPTIONS = ['smooth', 'linear', 'easeIn', 'easeOut', 'easeInOut', 'snap', 'overshoot'];
const LOOP_OPTIONS = ['cycle', 'pingpong', 'once'];

const IDLE = VOYAGER_POSES.idle;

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

const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };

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

let tab = 'pose', playing = true, roaming = false, idx = 0, hovered = null, drag = null, eyeDrag = null;
let pose = normalizePose(VOYAGER_POSES.idle);
let clipboard = null;
let onion = false;
let theme = { ...VOYAGER_THEMES.whisper };
let face = { name: 'neutral', l: 'normal', r: 'normal', size: 1 };

const frame = () => pose.frames[idx];
const frameExpression = (i = idx) => pose.frames[i]?.expression ?? null;
const fullFrame = (i) => ({ ...IDLE, ...pose.frames[i] });

const applyFace = (name) => {
  const d = VOYAGER_EXPRESSIONS[name] ?? VOYAGER_EXPRESSIONS.neutral;
  const [l, r = l] = [].concat(d.eyes);
  face = { name, l, r, size: d.size ?? 1 };
};

const DEFAULT_NOTE = 'Drag any limb, head, or torso to pose';
const setNote = (text) => {
  if (roaming) text = 'Free roam! Press Play to resume editing';
  else if (text === DEFAULT_NOTE && !playing) text = 'Paused, drag a limb to keep editing';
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

const compactFrame = (f) => {
  const out = {};
  for (const [k, v] of Object.entries(f)) {
    if (k === 'hold' || k === 'ease' || k === 'smear' || k === 'expression') continue;
    if (!(k in IDLE) || v === IDLE[k]) continue;
    out[k] = v;
  }
  if (f.expression) out.expression = f.expression;
  if (f.hold !== undefined && f.hold !== 1) out.hold = f.hold;
  if (f.ease && f.ease !== 'smooth') out.ease = f.ease;
  if (f.smear) out.smear = f.smear;
  return out;
};

const currentExport = () => ({
  color: ['Theme JSON', theme],
  face: ['Face JSON', {
    expression: { [face.name]: VOYAGER_EXPRESSIONS[face.name] },
    eyeShapes: { l: { [face.l]: VOYAGER_EYE_SHAPES.l[face.l] }, r: { [face.r]: VOYAGER_EYE_SHAPES.r[face.r] } },
  }],
  pose: ['Pose JSON', (() => {
    const frames = pose.frames.map(compactFrame).filter((f) => Object.keys(f).length);
    const useFrames = frames.length ? frames : pose.frames.map((f) => ({ ...f }));
    if (useFrames.length === 1) return { ...useFrames[0], expression: face.name };
    return {
      version: 2,
      loop: pose.loop,
      speed: pose.speed,
      bob: pose.bob,
      blend: pose.blend,
      expression: face.name,
      frames: useFrames,
    };
  })()],
}[tab]);

const applyPoseToVoyager = (resetTick = true) => {
  if (roaming) return;
  setScale(4.8);
  pv.behavior.holdPose();
  const savedTick = pv.anim.poseTick;
  pv.anim.frozen = !playing;

  if (playing) {
    pv.setPose(pose);
    if (!resetTick) pv.anim.poseTick = savedTick;
  } else {
    pv.anim.pose = normalizePose(pose);
    pv.anim._buildSegments();
    pv.anim._applyLimbs(pose.frames[idx], true);
    pv.anim._applyRig(0, 0);
    pv.anim._hideGhosts();
  }
  pv.setExpression(frameExpression() ?? VOYAGER_EXPRESSIONS[face.name]);
};

const refreshJson = () => {
  const [label, data] = currentExport();
  $('json-lbl').textContent = label;
  $('json').value = JSON.stringify(data, null, 2);
};

const totalDuration = () => pose.frames.reduce((sum, f) => sum + (f.hold ?? 1), 0);

function renderTimeline() {
  const tl = $('timeline');
  if (!tl) return;
  tl.innerHTML = pose.frames.map((f, i) => {
    const w = Math.max(26, (f.hold ?? 1) * 44);
    const ease = f.ease && f.ease !== 'smooth' ? `·${f.ease}` : '';
    return `<button class="tl-seg ${i === idx ? 'on' : ''}" data-i="${i}" style="width:${w}px" title="Frame ${i + 1} · hold ${f.hold ?? 1}${ease}">${i + 1}</button>`;
  }).join('');
  syncScrub();
}

function syncScrub() {
  const scrub = $('scrub');
  if (!scrub || !pose.frames.length) return;
  const total = pv.anim._total || totalDuration();
  const tick = pv.anim.poseTick;
  const frac = total ? (tick % total) / total : 0;
  if (document.activeElement !== scrub) scrub.value = Math.round(frac * 1000);
  const lbl = $('scrub-lbl');
  if (lbl) lbl.textContent = `${Math.round(frac * 100)}%`;
}

function scrubTo(frac) {
  if (roaming || !pose.frames.length) return;
  if (playing) {
    playing = false;
    $('play').classList.remove('on');
    $('play').textContent = 'Play';
  }
  pv.anim.frozen = true;
  if (!pv.anim.pose || pv.anim.pose.frames.length !== pose.frames.length) {
    pv.setPose(pose);
  }
  const total = pv.anim._total || totalDuration() || 1;
  pv.anim.scrubTo(frac * total);
  const lbl = $('scrub-lbl');
  if (lbl) lbl.textContent = `${Math.round(frac * 100)}%`;
}

function renderFrameControls() {
  const f = frame();
  if (!$('hold')) return;
  $('hold').value = f.hold ?? 1;
  $('hold-lbl').textContent = f.hold ?? 1;
  if ($('ease')) $('ease').value = f.ease ?? 'smooth';

  const smear = f.smear;
  if ($('smear-on')) $('smear-on').checked = !!smear;
  if ($('smear-opts')) $('smear-opts').style.display = smear ? '' : 'none';
  if (smear) {
    if ($('smear-limbs')) $('smear-limbs').value = Array.isArray(smear.limbs) ? smear.limbs.join(',') : smear.limbs;
    if ($('smear-count')) $('smear-count').value = smear.count;
    if ($('smear-spread')) $('smear-spread').value = smear.spread;
    if ($('smear-fade')) $('smear-fade').value = smear.fade;
    if ($('smear-thresh')) {
      const val = smear.threshold ?? 10;
      $('smear-thresh').value = val;
      if ($('smear-thresh-lbl')) $('smear-thresh-lbl').textContent = `${val}°`;
    }
  }
}

function renderPoseControls() {
  if ($('loop')) $('loop').value = pose.loop;
  if ($('blend')) { $('blend').value = pose.blend; $('blend-lbl').textContent = pose.blend.toFixed(2); }
  if ($('pose-smear-thresh')) {
    const val = pose.smearThreshold ?? 10;
    $('pose-smear-thresh').value = val;
    if ($('pose-smear-thresh-lbl')) $('pose-smear-thresh-lbl').textContent = `${val}°`;
  }
}

function renderOnion() {
  if (!pv.anim) return;
  if (!onion) {
    pv.anim.onionActive = false;
    pv.anim._hideGhosts();
    return;
  }
  pv.anim.onionActive = true;
  const prev = idx > 0 ? fullFrame(idx - 1) : null;
  const next = idx < pose.frames.length - 1 ? fullFrame(idx + 1) : null;
  pv.anim.setOnion(prev, next);
}

function sync(resetTick = true) {
  VOYAGER_EXPRESSIONS[face.name] = { eyes: [face.l, face.r], ...(face.size !== 1 && { size: face.size }) };
  pose.expression = face.name;
  if (face.name === 'custom' && $('poses').value) $('poses').value = '';

  applyPoseToVoyager(resetTick);
  refreshJson();
  renderTimeline();
  renderFrameControls();
  renderPoseControls();
  renderOnion();

  const sel = $('expr-select');
  if (document.activeElement !== sel) sel.value = frameExpression() ?? '';
  const bound = frameExpression();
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

  if (v && pv.anim._loop === 'once' && pv.anim._total > 0 && pv.anim.poseTick >= pv.anim._total) {
    pv.anim.poseTick = 0;
  }

  $('roam').classList.remove('on');
  $('play').classList.toggle('on', v);
  $('play').textContent = v ? 'Pause' : 'Play';

  pv.anim.frozen = !v;
  sync(false);
  pv.anim.frozen = !v;
  setNote(hovered ? `Editing: ${PARTS[hovered].label}` : DEFAULT_NOTE);
};

$('play').onclick = () => setPlay(!playing);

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
  if ($('ease')) $('ease').innerHTML = EASE_OPTIONS.map((e) => `<option value="${e}">${e}</option>`).join('');
  if ($('loop')) $('loop').innerHTML = LOOP_OPTIONS.map((l) => `<option value="${l}">${l}</option>`).join('');
  if ($('smear-limbs')) {
    const limbOpts = ['auto', ...Object.keys(LIMB_KEYS)].map((l) => `<option value="${l}">${l}</option>`).join('');
    $('smear-limbs').innerHTML = limbOpts;
  }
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
  pose = normalizePose(def) ?? normalizePose(VOYAGER_POSES.idle);
  applyFace(pose.expression);
  idx = 0;
};

const loadExpression = (name) => {
  const d = VOYAGER_EXPRESSIONS[name];
  if (!d) return;
  applyFace(name);
  render();
};

function inBetween(count = 2) {
  if (idx >= pose.frames.length - 1) return flash($('inbetween'), 'Need a next frame');
  const a = fullFrame(idx);
  const b = fullFrame(idx + 1);
  const added = [];
  for (let k = 1; k <= count; k++) {
    const t = k / (count + 1);
    const mid = { hold: 1, ease: pose.frames[idx].ease ?? 'smooth' };
    for (const key of Object.keys(IDLE)) mid[key] = key === 'yOffset' ? a[key] + (b[key] - a[key]) * t : a[key] + (((b[key] - a[key] + 540) % 360) - 180) * t;
    added.push(mid);
  }
  pose.frames.splice(idx + 1, 0, ...added);
  idx = idx + 1;
  setPlay(false);
  render();
}

function copyFrame() {
  clipboard = JSON.parse(JSON.stringify(frame()));
  flash($('copy-frame'), 'Copied');
}

function pasteFrame() {
  if (!clipboard) return flash($('paste-frame'), 'Nothing copied');
  pose.frames[idx] = JSON.parse(JSON.stringify(clipboard));
  setPlay(false);
  render();
}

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
  const f = frame();
  const p = jointPos(sel);
  drag = { part, k, p, x: e.clientX, y: e.clientY, startA: Math.atan2(e.clientY - p.y, e.clientX - p.x), startVal: f[k] ?? IDLE[k] ?? 0, yOff: f.yOffset ?? 0 };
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

  const f = frame();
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

on('timeline', 'onclick', ({ target }) => {
  const seg = target.closest('.tl-seg');
  if (!seg) return;
  idx = +seg.dataset.i;
  setPlay(false);
  render();
});

on('scrub', 'oninput', ({ target }) => scrubTo(+target.value / 1000));

on('hold', 'oninput', ({ target }) => {
  frame().hold = +target.value;
  const lbl = $('hold-lbl'); if (lbl) lbl.textContent = target.value;
  setPlay(false);
  renderTimeline();
});

on('ease', 'onchange', ({ target }) => {
  frame().ease = target.value;
  setPlay(false);
  renderTimeline();
});

on('smear-on', 'onchange', ({ target }) => {
  const f = frame();
  if (target.checked) {
    f.smear = f.smear ?? { limbs: 'auto', count: 2, spread: 1, fade: 0.5 };
  } else {
    f.smear = null;
  }
  setPlay(false);
  render();
});

on('smear-limbs', 'onchange', ({ target }) => {
  const f = frame();
  if (!f.smear) return;
  const v = target.value;
  f.smear.limbs = v === 'auto' ? 'auto' : v.split(',').filter(Boolean);
  setPlay(false);
});

['smear-count', 'smear-spread', 'smear-fade'].forEach((id) => {
  on(id, 'oninput', ({ target }) => {
    const f = frame();
    if (!f.smear) return;
    if (id === 'smear-count') f.smear.count = +target.value;
    if (id === 'smear-spread') f.smear.spread = +target.value;
    if (id === 'smear-fade') f.smear.fade = +target.value;
    setPlay(false);
  });
});

on('loop', 'onchange', ({ target }) => {
  pose.loop = target.value;
  pv.anim._buildSegments();
  setPlay(false);
});

on('blend', 'oninput', ({ target }) => {
  pose.blend = +target.value;
  const lbl = $('blend-lbl'); if (lbl) lbl.textContent = (+target.value).toFixed(2);
  setPlay(false);
});

on('onion', 'onchange', ({ target }) => {
  onion = target.checked;
  setPlay(false);
  renderOnion();
});

on('inbetween', 'onclick', () => inBetween(2));
on('copy-frame', 'onclick', copyFrame);
on('paste-frame', 'onclick', pasteFrame);

$('speed').oninput = ({ target }) => {
  pose.speed = +target.value;
  sync(false);
};

$('bob').oninput = ({ target }) => {
  pose.bob = +target.value;
  sync(false);
};

$('poses').onchange = ({ target }) => {
  if (!target.value) return;
  loadPoseDef(VOYAGER_POSES[target.value]);
  playing = true;
  roaming = false;
  pv.anim.frozen = false;
  $('roam').classList.remove('on');
  $('play').classList.add('on');
  $('play').textContent = 'Pause';
  render();
  pv.anim.scrubTo(0);
};

const syncSmearAll = () => {
  if (!$('smear-all')?.checked) return;
  const src = frame().smear;
  pose.frames.forEach((f) => {
    f.smear = src ? JSON.parse(JSON.stringify(src)) : null;
  });
};

on('smear-on', 'onchange', ({ target }) => {
  const f = frame();
  if (target.checked) {
    f.smear = f.smear ?? { limbs: 'auto', count: 2, spread: 1, fade: 0.5 };
  } else {
    f.smear = null;
  }
  syncSmearAll();
  setPlay(false);
  render();
});

on('smear-all', 'onchange', () => {
  syncSmearAll();
  sync(false);
});

on('smear-limbs', 'onchange', ({ target }) => {
  const f = frame();
  if (!f.smear) return;
  const v = target.value;
  f.smear.limbs = v === 'auto' ? 'auto' : v.split(',').filter(Boolean);
  syncSmearAll();
  sync(false);
});

['smear-count', 'smear-spread', 'smear-fade', 'smear-thresh'].forEach((id) => {
  on(id, 'oninput', ({ target }) => {
    const f = frame();
    if (!f.smear) return;
    const val = +target.value;
    if (id === 'smear-count') f.smear.count = val;
    if (id === 'smear-spread') f.smear.spread = val;
    if (id === 'smear-fade') f.smear.fade = val;
    if (id === 'smear-thresh') {
      if (val === 10) delete f.smear.threshold;
      else f.smear.threshold = val;
      if ($('smear-thresh-lbl')) $('smear-thresh-lbl').textContent = `${val}°`;
    }
    syncSmearAll();
    sync(false);
  });
});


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
    const normalized = normalizePose(parsed);
    if (normalized) {
      pose = normalized;
      applyFace(pose.expression);
      idx = 0;
      setPlay(false);
      render();
    }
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
    const f = frame();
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

// per-frame expression binding writes onto the frame itself
$('expr-select').onchange = ({ target }) => {
  const name = target.value;
  const applyAll = $('expr-all').checked;
  if (applyAll) pose.frames.forEach((f) => { f.expression = name || undefined; });
  else if (name) frame().expression = name;
  else frame().expression = undefined;
  if (name) applyFace(name);
  render();
};

$('set-frame').onclick = () => {
  if (!face.name || face.name === 'custom') return flash($('set-frame'), 'Pick an expression first');
  const applyAll = $('expr-all').checked;
  if (applyAll) pose.frames.forEach((f) => { f.expression = face.name; });
  else frame().expression = face.name;
  render();
  flash($('set-frame'), 'Frame set');
};

const resetFrame = (n) => editFrame(() => {
  const i = n ?? idx;
  pose.frames.splice(i, 1, { ...IDLE, hold: 1, ease: 'smooth', smear: null });
});

$('reset-frame').onclick = () => resetFrame();

$('add').onclick = () =>
  editFrame(() => {
    pose.frames.push({ ...IDLE, hold: 1, ease: 'smooth', smear: null });
    idx = pose.frames.length - 1;
  });

$('dup').onclick = () =>
  editFrame(() => {
    pose.frames.splice(idx + 1, 0, JSON.parse(JSON.stringify(frame())));
    idx++;
  });

$('del').onclick = () => {
  if (pose.frames.length > 1) {
    pose.frames.splice(idx, 1);
    idx = Math.max(0, idx - 1);
    render();
  }
};

$('play').onclick = () => setPlay(!playing);

$('roam').onclick = () => {
  roaming = true;
  pv.anim.frozen = false;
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

// keep the scrub slider + playhead in step with playback
function studioLoop() {
  if (playing && !roaming && pose.frames.length > 1) syncScrub();
  requestAnimationFrame(studioLoop);
}

loadPoseDef(VOYAGER_POSES.idle);
refreshSelects();
$('poses').value = 'idle';
render();
requestAnimationFrame(studioLoop);
