import { PocketVoyager, VOYAGER_THEMES, VOYAGER_POSES, VOYAGER_EXPRESSIONS, VOYAGER_EYE_SHAPES, VOYAGER_BROWS, VOYAGER_MOUTHS, clearVoyagers } from './pvoyagers.js';
import { fillTheme, FACE_POSES, LIKES_FACING, normalizePose, unwrapShape } from './pvanimation.js';
import { DEG, lerpPose } from './pvmath.js';
import { exportGif } from './pvexport.js';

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

const DIR_NAMES = ['Front', 'Front-Right', 'Right', 'Back-Right', 'Back', 'Back-Left', 'Left', 'Front-Left'];
const directionLabel = (d) => {
  const norm = ((d % 360) + 360) % 360;
  return `${DIR_NAMES[Math.floor(((norm + 22.5) % 360) / 45)]} (${Math.round(d)}°)`;
};

const IDLE = VOYAGER_POSES.idle;

clearVoyagers();
const { width, height } = $('stage').getBoundingClientRect();
const pv = new PocketVoyager({ theme: 'whisper', scale: 4.8, bounds: '#stage', x: width / 2, y: height / 2, yaw: 0 });
[pv.wrapper, pv.svg].forEach((el) => el.style.setProperty('pointer-events', 'auto', 'important'));

pv.setYaw(0, true);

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

// defaults come from pvdata.json, anything made in the editor lives in localStorage
const BUILTIN = {
  pose: Object.keys(VOYAGER_POSES),
  color: Object.keys(VOYAGER_THEMES),
  expression: Object.keys(VOYAGER_EXPRESSIONS),
};
const LS_KEYS = { pose: 'pv-studio-poses', color: 'pv-studio-themes', expression: 'pv-studio-expressions', shapes: 'pv-studio-shapes' };
const SHAPE_TABLES = { eyesL: VOYAGER_EYE_SHAPES.l, eyesR: VOYAGER_EYE_SHAPES.r, brows: VOYAGER_BROWS, mouths: VOYAGER_MOUTHS };

const loadSaved = (key, builtinList = []) => {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '{}');
    for (const name of builtinList) delete raw[name];
    return raw;
  } catch {
    return {};
  }
};
const savedPoses = loadSaved(LS_KEYS.pose, BUILTIN.pose);
const savedThemes = loadSaved(LS_KEYS.color, BUILTIN.color);
const savedExpressions = loadSaved(LS_KEYS.expression, BUILTIN.expression);
const savedShapes = loadSaved(LS_KEYS.shapes);
Object.assign(VOYAGER_POSES, savedPoses);
Object.values(savedThemes).forEach(fillTheme);
Object.assign(VOYAGER_THEMES, savedThemes);
Object.assign(VOYAGER_EXPRESSIONS, savedExpressions);
for (const [group, table] of Object.entries(SHAPE_TABLES)) Object.assign(table, (savedShapes[group] ??= {}));

// keep a sculpted shape under its own name so saved faces survive a reload
const saveShape = (group, name, data) => {
  savedShapes[group][name] = SHAPE_TABLES[group][name] = JSON.parse(JSON.stringify(data));
  localStorage.setItem(LS_KEYS.shapes, JSON.stringify(savedShapes));
};

const flash = (btn, text = 'Saved!') => {
  if (!btn) return;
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
let face = { name: 'neutral', l: 'normal', r: 'normal', size: 1, width: 1, stroke: 2.6, browL: 'none', browR: 'none', browRaise: 0, mouth: 'none' };

const faceParts = () => ({
  eyes: [face.l, face.r],
  ...(face.size !== 1 && { size: face.size }),
  ...(face.width !== 1 && { eyeWidth: face.width }),
  ...(face.stroke !== 2.6 && { eyeStroke: face.stroke }),
  ...((face.browL !== 'none' || face.browR !== 'none') && { brows: [face.browL, face.browR] }),
  ...(face.browRaise !== 0 && { browRaise: face.browRaise }),
  ...(face.mouth !== 'none' && { mouth: face.mouth }),
});

const frame = () => pose.frames[idx];
const frameExpression = (i = idx) => pose.frames[i]?.expression ?? null;
const fullFrame = (i) => ({ ...IDLE, ...pose.frames[i] });

const applyFaceAt = (name, d = {}) => {
  const [l, r = l] = [].concat(d.eyes ?? 'normal');
  const [browL, browR = browL] = [].concat(d.brows ?? 'none');
  face = {
    name, l, r,
    size: d.size ?? 1,
    width: d.eyeWidth ?? 1,
    stroke: d.eyeStroke ?? 2.6,
    browL: browL ?? 'none',
    browR: browR ?? browL ?? 'none',
    browRaise: d.browRaise ?? 0,
    mouth: d.mouth ?? 'none',
  };
};

const applyFace = (name) => applyFaceAt(name, VOYAGER_EXPRESSIONS[name] ?? VOYAGER_EXPRESSIONS.neutral);

const DEFAULT_NOTE = 'Drag any limb, head, or torso to pose (hold Shift to snap 15°)';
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
    if (k === 'hold' || k === 'ease' || k === 'smear' || k === 'expression' || k === 'squash' || k === 'plane') continue;
    if (!(k in IDLE) || v === IDLE[k]) continue;
    out[k] = v;
  }
  if (f.expression) out.expression = f.expression;
  if (f.hold !== undefined && f.hold !== 1) out.hold = f.hold;
  if (f.ease && f.ease !== 'smooth') out.ease = f.ease;
  if (f.smear) out.smear = f.smear;
  if (f.squash) out.squash = f.squash;
  return out;
};

const currentExport = () => ({
  color: ['Theme JSON', theme],
  face: ['Face JSON', {
    expression: { [face.name]: VOYAGER_EXPRESSIONS[face.name] },
    eyeShapes: { l: { [face.l]: VOYAGER_EYE_SHAPES.l[face.l] }, r: { [face.r]: VOYAGER_EYE_SHAPES.r[face.r] } },
  }],
  pose: ['Pose JSON', (() => {
    const useFrames = pose.frames.map(compactFrame);
    if (useFrames.length === 1) return { plane: pose.plane, speed: pose.speed, bob: pose.bob, blend: pose.blend, ...useFrames[0], expression: face.name };
    return {
      version: 2,
      plane: pose.plane,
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
  if (pv.scale !== 4.8) {
    // coming back from free roam: return to the middle of the stage
    const r = $('stage').getBoundingClientRect();
    pv.behavior.x = pv.behavior.tx = r.left + r.width / 2;
    pv.behavior.y = pv.behavior.ty = r.top + r.height / 2;
  }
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
  const perFrame = playing && pose.frames.some((f) => f.expression);
  pv.setExpression(perFrame ? null : frameExpression() ?? VOYAGER_EXPRESSIONS[face.name]);
};

const refreshJson = () => {
  const [label, data] = currentExport();
  $('json-lbl').textContent = label;
  if (document.activeElement !== $('json')) $('json').value = JSON.stringify(data, null, 2);
};

const totalDuration = () => pose.frames.reduce((sum, f) => sum + (f.hold ?? 1), 0);

function renderTimeline() {
  const tl = $('timeline');
  if (!tl) return;
  tl.innerHTML = pose.frames.map((f, i) => {
    const w = Math.max(30, (f.hold ?? 1) * 44);
    const ease = f.ease && f.ease !== 'smooth' ? ` · ${f.ease}` : '';
    const badges = [
      f.smear ? '<span class="tl-badge" title="Motion smear">⚡</span>' : '',
      f.expression ? `<span class="tl-badge" title="Expression: ${f.expression}">☺</span>` : '',
    ].join('');
    return `<button class="tl-seg ${i === idx ? 'on' : ''}" data-i="${i}" style="width:${w}px" title="Frame ${i + 1} · hold ${f.hold ?? 1}${ease}">${i + 1}${badges}</button>`;
  }).join('');

  if ($('frame-counter')) $('frame-counter').textContent = `${idx + 1} / ${pose.frames.length}`;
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

  const setSlider = (id, val, fmt = (v) => String(v)) => {
    const el = $(id);
    if (!el) return;
    el.value = val;
    const lbl = $(`${id}-lbl`);
    if (lbl) lbl.textContent = fmt(val);
  };
  setSlider('squash', f.squash ?? 0, (v) => (+v).toFixed(2));
  setSlider('larmz', f.lArmZ ?? 0);
  setSlider('rarmz', f.rArmZ ?? 0);
  setSlider('frame-yaw', frame().yaw ?? 0, (v) => `${Math.round(v)}°`);
  setSlider('frame-pitch', frame().pitch ?? 0, (v) => `${Math.round(v)}°`);

  const tAng = f.tailAngle ?? IDLE.tailAngle;
  const tBend = f.tailBend ?? IDLE.tailBend;
  const tWag = f.tailWag ?? IDLE.tailWag;
  if ($('tail-angle')) { $('tail-angle').value = tAng; if ($('tail-angle-lbl')) $('tail-angle-lbl').textContent = `${tAng}°`; }
  if ($('tail-bend')) { $('tail-bend').value = tBend; if ($('tail-bend-lbl')) $('tail-bend-lbl').textContent = `${tBend}°`; }
  if ($('tail-wag')) { $('tail-wag').value = tWag; if ($('tail-wag-lbl')) $('tail-wag-lbl').textContent = Number(tWag).toFixed(1); }

  const smear = f.smear;
  if ($('smear-on')) $('smear-on').checked = !!smear;
  if ($('smear-opts')) $('smear-opts').style.display = smear ? 'flex' : 'none';
  if (smear) {
    if ($('smear-limbs')) $('smear-limbs').value = Array.isArray(smear.limbs) ? smear.limbs.join(',') : smear.limbs;
    if ($('smear-count')) {
      $('smear-count').value = smear.count;
      if ($('smear-count-lbl')) $('smear-count-lbl').textContent = smear.count;
    }
    if ($('smear-spread')) {
      $('smear-spread').value = smear.spread;
      if ($('smear-spread-lbl')) $('smear-spread-lbl').textContent = Number(smear.spread).toFixed(1);
    }
    if ($('smear-fade')) {
      $('smear-fade').value = smear.fade;
      if ($('smear-fade-lbl')) $('smear-fade-lbl').textContent = Number(smear.fade).toFixed(2);
    }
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
  if ($('speed')) { $('speed').value = pose.speed; $('speed-lbl').textContent = pose.speed.toFixed(2); }
  if ($('plane')) $('plane').value = pose.plane ?? 'sagittal';
  if ($('bob')) { $('bob').value = pose.bob; $('bob-lbl').textContent = pose.bob.toFixed(1); }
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

const drawBrowPad = bindCurvePad(
  $('brow-pad'),
  () => {
    const l = unwrapShape(VOYAGER_BROWS[face.browL]?.l ?? VOYAGER_BROWS[face.browL]).points;
    const r = unwrapShape(VOYAGER_BROWS[face.browR]?.r ?? VOYAGER_BROWS[face.browR]).points;
    return { l: l.map((p) => [...p]), r: r.map((p) => [...p]) };
  },
  (sideKey, pts) => {
    ensureCustomBrows();
    VOYAGER_BROWS.custom[sideKey].points = pts;
    if ($('brow-mirror')?.checked) {
      const other = sideKey === 'l' ? 'r' : 'l';
      VOYAGER_BROWS.custom[other].points = pts.map(([x, y]) => [+(-x).toFixed(2), y]);
    }
    pv.anim.brows.l.morphTo(VOYAGER_BROWS.custom.l, 0);
    pv.anim.brows.r.morphTo(VOYAGER_BROWS.custom.r, 0);
    sync(false);
    drawBrowPad();
  }
);

on('brow-smooth', 'onchange', ({ target }) => {
  ensureCustomBrows();
  VOYAGER_BROWS.custom.l.smooth = target.checked;
  VOYAGER_BROWS.custom.r.smooth = target.checked;
  pv.anim.brows.l.morphTo(VOYAGER_BROWS.custom.l, 0);
  pv.anim.brows.r.morphTo(VOYAGER_BROWS.custom.r, 0);
  render();
});

const ensureCustomMouth = () => {
  if (face.mouth !== 'custom' || !VOYAGER_MOUTHS.custom) {
    const cur = unwrapShape(VOYAGER_MOUTHS[face.mouth]?.points ? VOYAGER_MOUTHS[face.mouth] : (VOYAGER_MOUTHS[face.mouth]?.length ? VOYAGER_MOUTHS[face.mouth] : [[-2.2, 4.6], [0.2, 5.2], [2.6, 4.6]]));
    VOYAGER_MOUTHS.custom = { points: cur.points.map((p) => [...p]), smooth: cur.smooth };
  }
  face.mouth = face.name = 'custom';
};

const drawMouthPad = bindCurvePad(
  $('mouth-pad'),
  () => ({ m: unwrapShape(VOYAGER_MOUTHS[face.mouth]).points.map((p) => [...p]) }),
  (_, pts) => {
    ensureCustomMouth();
    VOYAGER_MOUTHS.custom.points = pts;
    pv.anim.mouth.morphTo(VOYAGER_MOUTHS.custom, 0);
    sync(false);
    drawMouthPad();
  }
);

function sync(resetTick = true) {
  if (face.name === 'custom') VOYAGER_EXPRESSIONS.custom = faceParts();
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

  const eyeL = unwrapShape(VOYAGER_EYE_SHAPES.l[face.l]);
  const eyeR = unwrapShape(VOYAGER_EYE_SHAPES.r[face.r]);
  if (eyeL.points.length && eyeR.points.length) {
    const poly = (pts) => `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#71717a" stroke-width="0.45" stroke-linecap="round"/>`;
    const dots = (pts, s) => pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="0.65" fill="#f4f4f5" data-side="${s}" data-pt="${i}" style="cursor:grab"/>`).join('');
    $('eye-pad').innerHTML = poly(eyeL.points) + poly(eyeR.points) + dots(eyeL.points, 'l') + dots(eyeR.points, 'r');
  }

  if ($('eye-smooth')) $('eye-smooth').checked = eyeL.smooth || eyeR.smooth;
  if ($('eye-closed')) $('eye-closed').checked = eyeL.closed;
  if ($('eye-flat')) $('eye-flat').checked = !!(eyeL.flat ?? (face.l === 'flat' || face.l === 'dot'));

  const browObjL = unwrapShape(VOYAGER_BROWS[face.browL]?.l ?? VOYAGER_BROWS[face.browL]);
  const browObjR = unwrapShape(VOYAGER_BROWS[face.browR]?.r ?? VOYAGER_BROWS[face.browR]);
  if ($('brow-smooth')) $('brow-smooth').checked = browObjL.smooth || browObjR.smooth;

  const mouthObj = unwrapShape(VOYAGER_MOUTHS[face.mouth]);
  if ($('mouth-smooth')) $('mouth-smooth').checked = mouthObj.smooth;

  drawBrowPad();
  drawMouthPad();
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
  pv.behavior.manualYaw = true;
  sync(false);
  pv.anim.frozen = !v;
  setNote(hovered ? `Editing: ${PARTS[hovered].label}` : DEFAULT_NOTE);
};

$('play').onclick = () => setPlay(!playing);

const paint = () => {
  pv.theme = {};
  pv.applyTheme(theme);
  if ($('eye-third-color')) $('eye-third-color').checked = theme.eyeThirdColor !== false;
  if ($('eye-stop-1')) {
    $('eye-stop-1').value = theme.eyeStop1 ?? 40;
    if ($('eye-stop-1-lbl')) $('eye-stop-1-lbl').textContent = `${theme.eyeStop1 ?? 40}%`;
  }
  if ($('eye-stop-2')) {
    $('eye-stop-2').value = theme.eyeStop2 ?? 75;
    if ($('eye-stop-2-lbl')) $('eye-stop-2-lbl').textContent = `${theme.eyeStop2 ?? 75}%`;
  }
};

function render() {
  renderColorSwatches();
  $('exprs').innerHTML = Object.keys(VOYAGER_EXPRESSIONS).map((k) => `<button class="${face.name === k ? 'on' : ''}" data-e="${k}">${k}</button>`).join('');
  ['l', 'r'].forEach((s) => {
    $(`eye-${s}`).innerHTML = Object.keys(VOYAGER_EYE_SHAPES[s]).map((sh) => `<button class="${face[s] === sh ? 'on' : ''}" data-side="${s}" data-sh="${sh}">${sh}</button>`).join('');
  });
  $('sculpt-lbl').textContent = face.l === 'custom' || face.r === 'custom' ? 'Sculpted Eye Curve (Drag Dots)' : 'Eye Builder (Drag Dots)';
  $('eye-size').value = face.size;
  if ($('eye-size-lbl')) $('eye-size-lbl').textContent = face.size.toFixed(2);
  if ($('eye-width')) {
    $('eye-width').value = face.width;
    if ($('eye-width-lbl')) $('eye-width-lbl').textContent = face.width.toFixed(2);
  }
  if ($('eye-stroke')) {
    $('eye-stroke').value = face.stroke;
    if ($('eye-stroke-lbl')) $('eye-stroke-lbl').textContent = face.stroke.toFixed(1);
  }
  ['l', 'r'].forEach((s) => {
    $(`brow-${s}`).innerHTML = Object.keys(VOYAGER_BROWS).map((b) => `<button class="${face[`brow${s.toUpperCase()}`] === b ? 'on' : ''}" data-side="${s}" data-b="${b}">${b}</button>`).join('');
  });
  if ($('brow-raise')) {
    $('brow-raise').value = face.browRaise;
    if ($('brow-raise-lbl')) $('brow-raise-lbl').textContent = face.browRaise.toFixed(1);
  }
  $('mouth').innerHTML = Object.keys(VOYAGER_MOUTHS).map((m) => `<button class="${face.mouth === m ? 'on' : ''}" data-m="${m}">${m}</button>`).join('');
  if ($('ease')) $('ease').innerHTML = EASE_OPTIONS.map((e) => `<option value="${e}">${e}</option>`).join('');
  if ($('loop')) $('loop').innerHTML = LOOP_OPTIONS.map((l) => `<option value="${l}">${l}</option>`).join('');
  if ($('smear-limbs')) {
    const limbOpts = ['auto', ...Object.keys(LIMB_KEYS)].map((l) => `<option value="${l}">${l}</option>`).join('');
    $('smear-limbs').innerHTML = limbOpts;
  }
  sync();
}

function renderColorSwatches() {
  $('swatches').innerHTML = Object.entries(theme)
    .filter(([, v]) => typeof v === 'string')
    .map(([k, v]) => `<div class="row"><input type="color" data-k="${k}" value="${v}"><span>${k}</span></div>`)
    .join('');
  }

  on('eye-third-color', 'onchange', ({ target }) => {
    theme.eyeThirdColor = target.checked;
    paint();
    refreshJson();
  });

  on('eye-stop-1', 'oninput', ({ target }) => {
    theme.eyeStop1 = Math.min(+target.value, theme.eyeStop2 ?? 75);
    paint();
    refreshJson();
  });

  on('eye-stop-2', 'oninput', ({ target }) => {
    theme.eyeStop2 = Math.max(+target.value, theme.eyeStop1 ?? 40);
    paint();
    refreshJson();
  });

function makeSpiralPoints(cx, cy, turns = 2.1, maxR = 2.3, steps = 36) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    const r = t * maxR;
    pts.push([+(cx + Math.cos(angle) * r).toFixed(2), +(cy + Math.sin(angle) * r).toFixed(2)]);
  }
  return pts;
}

const ensureCustomEyes = () => {
  ['l', 'r'].forEach((s) => {
    const cur = unwrapShape(VOYAGER_EYE_SHAPES[s][face[s]]);
    VOYAGER_EYE_SHAPES[s].custom = {
      points: cur.points.map((p) => [...p]),
      smooth: cur.smooth,
      flat: cur.flat ?? false,
      closed: cur.closed,
    };
    face[s] = 'custom';
  });
  face.name = 'custom';
};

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
  fillGrouped($('themes'), Object.keys(VOYAGER_THEMES), BUILTIN.color, '');
  fillGrouped($('expr-select'), Object.keys(VOYAGER_EXPRESSIONS), BUILTIN.expression, '(inherit pose expression)');
};

const loadPoseDef = (def) => {
  pose = normalizePose(def) ?? normalizePose(VOYAGER_POSES.idle);
  applyFace(pose.expression);
  idx = 0;
};

function inBetween(count = 2) {
  if (idx >= pose.frames.length - 1) return flash($('inbetween'), 'Need a next frame');
  const a = fullFrame(idx);
  const b = fullFrame(idx + 1);
  const added = [];
  for (let k = 1; k <= count; k++) {
    const t = k / (count + 1);
    added.push({ ...lerpPose(a, b, t, IDLE), hold: 1, ease: pose.frames[idx].ease ?? 'smooth', smear: null });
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

const moveFrame = (dir) => {
  const next = idx + dir;
  if (next < 0 || next >= pose.frames.length) return;
  [pose.frames[idx], pose.frames[next]] = [pose.frames[next], pose.frames[idx]];
  idx = next;
  setPlay(false);
  render();
};

document.querySelector('nav').onclick = ({ target }) => {
  if (!target.dataset.tab) return;
  tab = target.dataset.tab;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.id === `tab-${tab}`));
  sync(false);
};

//haha eye-pad like ipad lol
$('eye-pad').oncontextmenu = (e) => e.preventDefault();

$('eye-pad').onpointerdown = (e) => {
  const { dataset } = e.target;
  if (dataset.pt !== undefined) {
    const side = dataset.side;
    const cur = unwrapShape(VOYAGER_EYE_SHAPES[side][face[side]]);
    VOYAGER_EYE_SHAPES[side].custom = {
      points: cur.points.map((p) => [...p]),
      smooth: cur.smooth,
      flat: cur.flat ?? false,
    };
    face[side] = face.name = 'custom';

    if (e.button === 2 && VOYAGER_EYE_SHAPES[side].custom.points.length > 2) {
      VOYAGER_EYE_SHAPES[side].custom.points.splice(+dataset.pt, 1);
      pv.anim.eyes[side].setShape('custom', 0);
      return render();
    }

    eyeDrag = { side, pt: +dataset.pt };
    render();
  } else if (e.altKey) {
    const pt = toSvgPt($('eye-pad'), e.clientX, e.clientY);
    const side = pt.x < 0 ? 'l' : 'r';
    const cur = unwrapShape(VOYAGER_EYE_SHAPES[side][face[side]]);
    VOYAGER_EYE_SHAPES[side].custom = {
      points: [...cur.points.map((p) => [...p]), [+pt.x.toFixed(2), +pt.y.toFixed(2)]],
      smooth: cur.smooth,
      flat: cur.flat ?? false,
    };
    face[side] = face.name = 'custom';
    eyeDrag = { side, pt: VOYAGER_EYE_SHAPES[side].custom.points.length - 1 };
    pv.anim.eyes[side].setShape('custom', 0);
    render();
  }
};

on('eye-smooth', 'onchange', ({ target }) => {
  ensureCustomEyes();
  VOYAGER_EYE_SHAPES.l.custom.smooth = target.checked;
  VOYAGER_EYE_SHAPES.r.custom.smooth = target.checked;
  pv.anim.eyes.l.setShape('custom', 0);
  pv.anim.eyes.r.setShape('custom', 0);
  render();
});

on('eye-flat', 'onchange', ({ target }) => {
  ensureCustomEyes();
  VOYAGER_EYE_SHAPES.l.custom.flat = target.checked;
  VOYAGER_EYE_SHAPES.r.custom.flat = target.checked;
  pv.anim.eyes.l.setShape('custom', 0);
  pv.anim.eyes.r.setShape('custom', 0);
  render();
});

on('eye-spiral', 'onclick', () => {
  VOYAGER_EYE_SHAPES.l.custom = { points: makeSpiralPoints(-3.3, 0.6), smooth: true, flat: false };
  VOYAGER_EYE_SHAPES.r.custom = { points: makeSpiralPoints(3.6, 0.6), smooth: true, flat: false };
  face.l = face.r = face.name = 'custom';
  pv.anim.eyes.l.setShape('custom', 0);
  pv.anim.eyes.r.setShape('custom', 0);
  render();
});

function bindCurvePad(padEl, getSides, onChange) {
  if (!padEl) return () => {};
  let active = null;

  padEl.oncontextmenu = (e) => e.preventDefault();
  padEl.onpointerdown = (e) => {
    const sides = getSides();
    const ptAttr = e.target.dataset?.pt;
    const sideKey = e.target.dataset?.side ?? Object.keys(sides)[0];
    const pts = sides[sideKey];
    if (!pts) return;

    if (ptAttr !== undefined) {
      if (e.button === 2 && pts.length > 2) {
        pts.splice(+ptAttr, 1);
        onChange(sideKey, pts);
        return;
      }
      active = { sideKey, pt: +ptAttr };
    } else if (e.altKey) {
      const p = toSvgPt(padEl, e.clientX, e.clientY);
      const targetSide = Object.keys(sides).length > 1 && p.x > 0 ? 'r' : 'l';
      const targetPts = sides[targetSide] ?? pts;
      targetPts.push([+p.x.toFixed(2), +p.y.toFixed(2)]);
      active = { sideKey: targetSide, pt: targetPts.length - 1 };
      onChange(targetSide, targetPts);
    }
  };

  window.addEventListener('pointermove', (e) => {
    if (!active) return;
    const p = toSvgPt(padEl, e.clientX, e.clientY);
    const sides = getSides();
    const pts = sides[active.sideKey];
    pts[active.pt] = [+p.x.toFixed(2), +p.y.toFixed(2)];
    onChange(active.sideKey, pts);
  });

  window.addEventListener('pointerup', () => { active = null; });

  return () => {
    const sides = getSides();
    padEl.innerHTML = Object.entries(sides).map(([sideKey, pts]) => {
      if (!pts?.length) return '';
      const poly = `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#71717a" stroke-width="0.35" stroke-linecap="round"/>`;
      const dots = pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="0.5" fill="#f4f4f5" data-side="${sideKey}" data-pt="${i}" style="cursor:grab"/>`).join('');
      return poly + dots;
    }).join('');
  };
}

const ensureCustomBrows = () => {
  if (face.browL !== 'custom' || face.browR !== 'custom' || !VOYAGER_BROWS.custom) {
    const curL = unwrapShape(VOYAGER_BROWS[face.browL]?.l ?? VOYAGER_BROWS[face.browL] ?? [[-5.6, -3.2], [-3.75, -3.6], [-1.9, -3.2]]);
    const curR = unwrapShape(VOYAGER_BROWS[face.browR]?.r ?? VOYAGER_BROWS[face.browR] ?? [[1.9, -3.2], [3.75, -3.6], [5.6, -3.2]]);
    VOYAGER_BROWS.custom = {
      l: { points: curL.points.map((p) => [...p]), smooth: curL.smooth },
      r: { points: curR.points.map((p) => [...p]), smooth: curR.smooth },
    };
  }
  face.browL = face.browR = face.name = 'custom';
};

on('mouth-smooth', 'onchange', ({ target }) => {
  ensureCustomMouth();
  VOYAGER_MOUTHS.custom.smooth = target.checked;
  pv.anim.mouth.morphTo(VOYAGER_MOUTHS.custom, 0);
  render();
});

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
    VOYAGER_EYE_SHAPES[eyeDrag.side].custom.points[eyeDrag.pt] = [+pt.x.toFixed(2), +pt.y.toFixed(2)];
    pv.anim.eyes[eyeDrag.side].setShape('custom', 0);
    return sync(false);
  }
  if (!drag) return;

  const snap = (deg) => (e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg));
  const isForward = pose.plane === 'forward';
  const sideSign = isForward
    ? (Math.cos(pv.yaw) >= -0.15 ? 1 : -1)
    : (Math.sin(pv.yaw) >= 0 ? 1 : -1);
  const f = frame();

  if (drag.part === 'torso') {
    f.bodyAngle = snap(drag.startVal + (e.clientX - drag.x) * 0.6 * sideSign);
    f.yOffset = Math.max(-25, Math.min(35, Math.round(drag.yOff + (e.clientY - drag.y) / pv.scale)));
    setNote(`Torso ${f.bodyAngle}° · Height ${f.yOffset}${e.shiftKey ? ' (Snapped)' : ''}`);
  } else {
    f[drag.k] = snap(drag.startVal + (Math.atan2(e.clientY - drag.p.y, e.clientX - drag.p.x) - drag.startA) * (180 / Math.PI) * sideSign);
    setNote(`${PARTS[drag.part].label}: ${f[drag.k]}°${e.shiftKey ? ' (Snapped)' : ''}`);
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
  if (!target.value) return;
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
  if ($('eye-size-lbl')) $('eye-size-lbl').textContent = face.size.toFixed(2);
  sync(false);
};

on('eye-width', 'oninput', ({ target }) => {
  face.width = +target.value;
  face.name = 'custom';
  if ($('eye-width-lbl')) $('eye-width-lbl').textContent = face.width.toFixed(2);
  sync(false);
});

on('eye-stroke', 'oninput', ({ target }) => {
  face.stroke = +target.value;
  face.name = 'custom';
  if ($('eye-stroke-lbl')) $('eye-stroke-lbl').textContent = face.stroke.toFixed(1);
  sync(false);
});

['brow-l', 'brow-r'].forEach((id) => {
  on(id, 'onclick', ({ target: { dataset } }) => {
    if (dataset.b) {
      face[`brow${dataset.side.toUpperCase()}`] = dataset.b;
      face.name = 'custom';
      render();
    }
  });
});

on('brow-raise', 'oninput', ({ target }) => {
  face.browRaise = +target.value;
  face.name = 'custom';
  if ($('brow-raise-lbl')) $('brow-raise-lbl').textContent = face.browRaise.toFixed(1);
  sync(false);
});

on('mouth', 'onclick', ({ target: { dataset } }) => {
  if (dataset.m) {
    face.mouth = dataset.m;
    face.name = 'custom';
    render();
  }
});

on('timeline', 'onclick', ({ target }) => {
  const seg = target.closest('.tl-seg');
  if (!seg) return;
  idx = +seg.dataset.i;
  setPlay(false);
  render();
});

on('scrub', 'oninput', ({ target }) => scrubTo(+target.value / 1000));

on('yaw', 'oninput', ({ target }) => {
  const d = +target.value;
  pv.setYaw(d * DEG, true);
  if ($('yaw-lbl')) $('yaw-lbl').textContent = `${Math.round(d)}°`;
  if ($('yaw-dir')) $('yaw-dir').textContent = directionLabel(d);
  if (onion) renderOnion();
});

on('iso', 'onchange', ({ target }) => {
  const onIso = target.checked;
  const isoYaw = onIso ? 45 : 0;
  const isoPitch = onIso ? 30 : 0;
  pv.setIsometric(onIso, isoYaw);
  if ($('yaw')) { $('yaw').value = isoYaw; if ($('yaw-lbl')) $('yaw-lbl').textContent = `${isoYaw}°`; }
  if ($('pitch')) { $('pitch').value = isoPitch; if ($('pitch-lbl')) $('pitch-lbl').textContent = `${isoPitch}°`; }
  if ($('snap8')) $('snap8').checked = onIso;
  if ($('yaw-dir')) $('yaw-dir').textContent = directionLabel(isoYaw);
  if (onion) renderOnion();
});

on('pitch', 'oninput', ({ target }) => {
  const d = +target.value;
  pv.setPitch(d * DEG);
  if ($('pitch-lbl')) $('pitch-lbl').textContent = `${Math.round(d)}°`;
  if (onion) renderOnion();
});

on('snap8', 'onchange', ({ target }) => {
  pv.setSnap8(target.checked);
  pv.setYaw(pv.yaw, true);
  if (onion) renderOnion();
});

on('tail-angle', 'oninput', ({ target }) => {
  const val = +target.value;
  frame().tailAngle = val;
  if ($('tail-angle-lbl')) $('tail-angle-lbl').textContent = `${val}°`;
  sync(false);
});

on('tail-bend', 'oninput', ({ target }) => {
  const val = +target.value;
  frame().tailBend = val;
  if ($('tail-bend-lbl')) $('tail-bend-lbl').textContent = `${val}°`;
  sync(false);
});

on('tail-wag', 'oninput', ({ target }) => {
  const val = +target.value;
  frame().tailWag = val;
  if ($('tail-wag-lbl')) $('tail-wag-lbl').textContent = val.toFixed(1);
  sync(false);
});

on('frame-yaw', 'oninput', ({ target }) => {
  frame().yaw = +target.value;
  if ($('frame-yaw-lbl')) $('frame-yaw-lbl').textContent = `${Math.round(target.value)}°`;
  sync(false);
});

on('frame-pitch', 'oninput', ({ target }) => {
  frame().pitch = +target.value;
  if ($('frame-pitch-lbl')) $('frame-pitch-lbl').textContent = `${Math.round(target.value)}°`;
  sync(false);
});

on('squash', 'oninput', ({ target }) => {
  const val = +target.value;
  if (val === 0) delete frame().squash;
  else frame().squash = val;
  if ($('squash-lbl')) $('squash-lbl').textContent = val.toFixed(2);
  sync(false);
});

on('larmz', 'oninput', ({ target }) => {
  frame().lArmZ = +target.value;
  if ($('larmz-lbl')) $('larmz-lbl').textContent = target.value;
  sync(false);
});

on('rarmz', 'oninput', ({ target }) => {
  frame().rArmZ = +target.value;
  if ($('rarmz-lbl')) $('rarmz-lbl').textContent = target.value;
  sync(false);
});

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

const syncSmearAll = () => {
  if (!$('smear-all')?.checked) return;
  const src = frame().smear;
  pose.frames.forEach((f) => {
    f.smear = src ? JSON.parse(JSON.stringify(src)) : null;
  });
};

on('eye-closed', 'onchange', ({ target }) => {
  ensureCustomEyes();
  VOYAGER_EYE_SHAPES.l.custom.closed = target.checked;
  VOYAGER_EYE_SHAPES.r.custom.closed = target.checked;
  pv.anim.eyes.l.setShape('custom', 0);
  pv.anim.eyes.r.setShape('custom', 0);
  render();
});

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
    if (id === 'smear-count') {
      f.smear.count = val;
      if ($('smear-count-lbl')) $('smear-count-lbl').textContent = val;
    }
    if (id === 'smear-spread') {
      f.smear.spread = val;
      if ($('smear-spread-lbl')) $('smear-spread-lbl').textContent = val.toFixed(1);
    }
    if (id === 'smear-fade') {
      f.smear.fade = val;
      if ($('smear-fade-lbl')) $('smear-fade-lbl').textContent = val.toFixed(2);
    }
    if (id === 'smear-thresh') {
      if (val === 10) delete f.smear.threshold;
      else f.smear.threshold = val;
      if ($('smear-thresh-lbl')) $('smear-thresh-lbl').textContent = `${val}°`;
    }
    syncSmearAll();
    sync(false);
  });
});

on('loop', 'onchange', ({ target }) => {
  pose.loop = target.value;
  pv.anim._buildSegments();
  setPlay(false);
});

on('plane', 'onchange', ({ target }) => {
  pose.plane = target.value;
  const targetYaw = pose.plane === 'forward' ? 0 : -70;
  pv.setYaw(targetYaw * DEG, true);
  if ($('yaw')) { $('yaw').value = targetYaw; if ($('yaw-lbl')) $('yaw-lbl').textContent = `${targetYaw}°`; }
  if ($('yaw-dir')) $('yaw-dir').textContent = directionLabel(targetYaw);
  sync(false);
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
on('move-left', 'onclick', () => moveFrame(-1));
on('move-right', 'onclick', () => moveFrame(1));

$('speed').oninput = ({ target }) => {
  pose.speed = +target.value;
  if ($('speed-lbl')) $('speed-lbl').textContent = pose.speed.toFixed(2);
  sync(false);
};

$('bob').oninput = ({ target }) => {
  pose.bob = +target.value;
  if ($('bob-lbl')) $('bob-lbl').textContent = pose.bob.toFixed(1);
  sync(false);
};

$('poses').onchange = ({ target }) => {
  if (!target.value) return;
  loadPoseDef(VOYAGER_POSES[target.value]);
  playing = true;
  roaming = false;
  pv.anim.frozen = false;
  pv.behavior.manualYaw = true;
  if (FACE_POSES.has(target.value) || LIKES_FACING(target.value)) pv.setYaw(0, true);
  if ($('yaw')) { $('yaw').value = Math.round(pv.yaw / DEG); if ($('yaw-lbl')) $('yaw-lbl').textContent = `${$('yaw').value}°`; }
  if ($('yaw-dir')) $('yaw-dir').textContent = directionLabel($('yaw').value);
  $('roam').classList.remove('on');
  $('play').classList.add('on');
  $('play').textContent = 'Pause';
  render();
  pv.anim.scrubTo(0);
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
    const normalized = normalizePose(parsed);
    if (normalized) {
      pose = normalized;
      applyFace(pose.expression);
      idx = 0;
      setPlay(false);
      render();
    }
  } else if (tab === 'color') {
    theme = { ...VOYAGER_THEMES.whisper, ...fillTheme(parsed) };
    paint();
    render();
  } else if (tab === 'face' && parsed.expression?.[face.name]) {
    applyFaceAt(face.name, parsed.expression[face.name]);
    render();
  }
};

$('mirror').onclick = () => editFrame(() => {
  const f = frame();
  for (const [l, r] of [['lArm', 'rArm'], ['lElbow', 'rElbow'], ['lLeg', 'rLeg'], ['lKnee', 'rKnee']]) {
    [f[l], f[r]] = [-(f[r] ?? 0), -(f[l] ?? 0)];
  }
  [f.lArmZ, f.rArmZ] = [f.rArmZ ?? 0, f.lArmZ ?? 0];
  f.headAngle = -(f.headAngle ?? 0);
  f.bodyAngle = -(f.bodyAngle ?? 0);
});

const presetDefs = {
  pose: { lsKey: LS_KEYS.pose, builtin: BUILTIN.pose, store: savedPoses, target: VOYAGER_POSES, sel: 'poses', nameInput: 'preset-name', saveBtn: 'save-preset', delBtn: 'del-preset' },
  color: { lsKey: LS_KEYS.color, builtin: BUILTIN.color, store: savedThemes, target: VOYAGER_THEMES, sel: 'themes', nameInput: 'theme-name', saveBtn: 'save-theme', delBtn: 'del-theme' },
  expression: { lsKey: LS_KEYS.expression, builtin: BUILTIN.expression, store: savedExpressions, target: VOYAGER_EXPRESSIONS, sel: 'expr-select', nameInput: 'expr-name', saveBtn: 'save-expr', delBtn: 'del-expr' },
};

const currentPreset = (kind) =>
  kind === 'color' ? { ...theme } : kind === 'expression' ? faceParts() : currentExport()[1];

// give built parts permanent names, then save the expression that uses them
const saveFace = (name) => {
  const def = faceParts();
  const key = `user_${name}`;
  const keep = (group, data) => (saveShape(group, key, data), key);
  if (face.l === 'custom') def.eyes[0] = keep('eyesL', VOYAGER_EYE_SHAPES.l.custom);
  if (face.r === 'custom') def.eyes[1] = keep('eyesR', VOYAGER_EYE_SHAPES.r.custom);
  if (def.brows?.includes('custom')) {
    keep('brows', VOYAGER_BROWS.custom);
    def.brows = def.brows.map((b) => (b === 'custom' ? key : b));
  }
  if (def.mouth === 'custom') def.mouth = keep('mouths', VOYAGER_MOUTHS.custom);
  savedExpressions[name] = VOYAGER_EXPRESSIONS[name] = def;
  localStorage.setItem(LS_KEYS.expression, JSON.stringify(savedExpressions));
  applyFace(name);
};

const savePreset = (kind) => {
  const { lsKey, builtin, store, target, sel, nameInput, saveBtn } = presetDefs[kind];
  const name = $(nameInput).value.trim();
  if (!name) return flash($(saveBtn), 'Name it first');
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return flash($(saveBtn), 'Invalid name');
  if (builtin.includes(name)) return flash($(saveBtn), 'Built-in name');
  if (Object.hasOwn(target, name) && !confirm(`Overwrite preset "${name}"?`)) return;

  if (kind === 'expression') saveFace(name);
  else {
    if (kind === 'pose' && face.name === 'custom') {
      saveFace(`${name}_face`);
      pose.expression = face.name;
      pose.frames.forEach((f) => { if (f.expression === 'custom') f.expression = face.name; });
    }
    store[name] = currentPreset(kind);
    target[name] = store[name];
    localStorage.setItem(lsKey, JSON.stringify(store));
  }

  refreshSelects();
  $(sel).value = name;
  $(nameInput).value = '';
  if (kind !== 'color') render();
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

$('add').onclick = () => editFrame(() => {
  pose.frames.push({ ...IDLE, hold: 1, ease: 'smooth', smear: null });
  idx = pose.frames.length - 1;
});

$('dup').onclick = () => editFrame(() => {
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

$('gif-export').onclick = async () => {
  const btn = $('gif-export');
  btn.disabled = true;
  btn.textContent = 'Rendering…';
  try {
    const blob = await exportGif({
      source: pv,
      pose,
      theme,
      expression: pose.frames.some((f) => f.expression) ? null : VOYAGER_EXPRESSIONS[face.name],
      scale: +$('gif-scale').value,
      fps: +$('gif-fps').value,
      background: $('gif-clear').checked ? null : $('gif-bg').value,
      onProgress: (p) => (btn.textContent = `Rendering ${Math.round(p * 100)}%`),
    });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: `${$('poses').value || 'voyager'}.gif` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    console.error('[PocketVoyagers] GIF export failed:', err);
    alert(`GIF export failed: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Export GIF';
  }
};

$('copy').onclick = async () => {
  await navigator.clipboard.writeText($('json').value);
  const label = $('copy').textContent;
  $('copy').textContent = 'Copied!';
  setTimeout(() => ($('copy').textContent = label), 1200);
};

document.querySelectorAll('label[data-reset]').forEach((lbl) => {
  lbl.ondblclick = () => {
    const input = $(lbl.dataset.reset);
    if (!input) return;
    input.value = lbl.dataset.default;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
});

window.addEventListener('keydown', (e) => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if (e.code === 'Space') {
    e.preventDefault();
    setPlay(!playing);
  } else if (e.key === 'ArrowLeft' || e.key === ',') {
    e.preventDefault();
    idx = (idx - 1 + pose.frames.length) % pose.frames.length;
    setPlay(false);
    render();
  } else if (e.key === 'ArrowRight' || e.key === '.') {
    e.preventDefault();
    idx = (idx + 1) % pose.frames.length;
    setPlay(false);
    render();
  } else if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'o') {
    const cb = $('onion');
    if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); }
  } else if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'm') {
    $('mirror')?.click();
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
    copyFrame();
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
    pasteFrame();
  }
});

function studioLoop() {
  if (playing && !roaming && pose.frames.length > 1) syncScrub();
  requestAnimationFrame(studioLoop);
}

loadPoseDef(VOYAGER_POSES.idle);
refreshSelects();
$('poses').value = 'idle';
render();
requestAnimationFrame(studioLoop);
