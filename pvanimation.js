// move and dance!!
import PV_DATA from './pvdata.json' with { type: 'json' };
import { angleDelta, approach, backDir, camera, clamp, ease, easeOutBack, lerp, lerpAngle, lerpPose, mod, num, projectBody, rand, rotate, scale, spherePoint, translate } from './pvmath.js';

// fix older saves/saves missing information crasing program
const FALLBACK = {
  idle: {"plane": "forward", "lLeg": 24, "lKnee": -5, "rLeg": -24, "rKnee": 5, "lArm": 50, "lElbow": -10, "rArm": -50, "rElbow": 10, "yOffset": 0, "bodyAngle": 0, "headAngle": 0, "yaw": 0, "pitch": 0, "squash": 0, "lArmZ": 0, "rArmZ": 0, "tailAngle": 18, "tailBend": -32, "tailWag": 1},
  eyes: {
    l: { normal: [[-3.3, -1.5], [-3.3, 0.6], [-3.3, 2.7]], happy: [[-5.95, 2.2], [-3.75, -1.0], [-1.55, 2.2]] },
    r: { normal: [[3.6, -1.5], [3.6, 0.6], [3.6, 2.7]], happy: [[1.95, 2.2], [4.15, -1.0], [6.35, 2.2]] },
  },
};
const fill = (target, defaults) => {
  for (const [key, value] of Object.entries(defaults)) target[key] ??= structuredClone(value);
  return target;
};
export function fillTheme(theme) {
  if (!theme || typeof theme !== 'object') return theme;
  fill(theme, { body: '#191930', eyeTop: '#b0b0ca', eyeBottom: '#d3ac3e', eyeThirdColor: true, eyeStop1: 40, eyeStop2: 75 });
  fill(theme, { accent: theme.body, brow: theme.eyeTop, eyeMid: theme.eyeTop });
  fill(theme, { tail: theme.accent, star: theme.eyeBottom });
  return fill(theme, { accentArmL: theme.accent, accentArmR: theme.accent, accentLegL: theme.accent, accentLegR: theme.accent });
}
fill(PV_DATA, { themes: { whisper: {} }, poses: {}, expressions: {}, eyeShapes: {}, brows: {}, mouths: {} });
Object.values(PV_DATA.themes).forEach(fillTheme);
fill((PV_DATA.poses.idle ??= {}), FALLBACK.idle);
for (const side of ['l', 'r']) fill((PV_DATA.eyeShapes[side] ??= {}), FALLBACK.eyes[side]);
fill(PV_DATA.expressions, { neutral: { eyes: 'normal' } });
fill(PV_DATA.brows, { none: [] });
fill(PV_DATA.mouths, { none: [] });

export const POSES = PV_DATA.poses;
export const EYE_SHAPES = PV_DATA.eyeShapes;
export const EXPRESSIONS = PV_DATA.expressions;
const IDLE = POSES.idle;

const JOINTS = {
  head:  { id: 'head-group',  at: [30, 12.5],  angle: 'headAngle' },
  lLegU: { id: 'leg-l-upper', at: [29.4, 38],  angle: 'lLeg' },
  lLegL: { id: 'leg-l-lower', at: [0, 7.5],    angle: 'lKnee' },
  rLegU: { id: 'leg-r-upper', at: [30.6, 38],  angle: 'rLeg' },
  rLegL: { id: 'leg-r-lower', at: [0, 7.5],    angle: 'rKnee' },
  lArmU: { id: 'arm-l-upper', at: [29.2, 21],  angle: 'lArm' },
  lArmL: { id: 'arm-l-lower', at: [0, 7.25],   angle: 'lElbow' },
  rArmU: { id: 'arm-r-upper', at: [30.8, 21],  angle: 'rArm' },
  rArmL: { id: 'arm-r-lower', at: [0, 7.25],   angle: 'rElbow' },
};

// 3D base offsets from torso spine (bx = left/right, bz = front/back)
const JOINT_3D = {
  head:  { bx: 0,    by: 12.5, bz: 0.25 },
  lLegU: { bx: -0.7, by: 38,   bz: 0.05 },
  rLegU: { bx: 0.7,  by: 38,   bz: 0.05 },
  lArmU: { bx: -1.2, by: 21,   bz: 0.05 },
  rArmU: { bx: 1.2,  by: 21,   bz: 0.05 },
};

const BASE_SPREAD = {
  lArmU: -3,
  rArmU: 3,
  lLegU: 0,
  rLegU: 0,
};

const LIMBS = {
  'arm-l': { upper: 'lArmU', lower: 'lArmL', groupSel: '#arm-l-upper' },
  'arm-r': { upper: 'rArmU', lower: 'rArmL', groupSel: '#arm-r-upper' },
  'leg-l': { upper: 'lLegU', lower: 'lLegL', groupSel: '#leg-l-upper' },
  'leg-r': { upper: 'rLegU', lower: 'rLegL', groupSel: '#leg-r-upper' },
};

// poses that have dramatic body tilts are more readable if facing towards cam (forced fix pt1) :/
export const LIKES_FACING = (name) => {
  const def = typeof name === 'string' ? POSES[name] : name;
  const norm = def && !def.frames ? normalizePose(def) : def;
  return norm?.frames?.some((f) => Math.abs(f.bodyAngle ?? 0) >= 40) ?? false;
};

// poses where face should definitely be visible (forced fix pt2) :/
export const FACE_POSES = new Set(['wave', 'cheer', 'stretch', 'lookAround', 'sit', 'clubPenguin', 'dance', 'idle']);

const MAX_GHOSTS = 3;
const SMEAR_THRESHOLD = 10; // how fast is fast for autosmear (default value)
const DEFAULT_BLEND = 0.22; // floaty vs snappy blending between poses

const approachAngle = (cur, target, rate) => cur + angleDelta(target, cur) * rate;

// allow for using old pose data or a bunch of other things
export function normalizePose(def) {
  if (!def || typeof def !== 'object') return null;

  const hasFrames = Array.isArray(def.frames);
  const rawFrames = hasFrames ? def.frames : [def];
  const n = rawFrames.length;

  const frames = rawFrames.map((f) => {
    const { expression, hold, ease: easeName, smear, ...angles } = f ?? {};
    const out = { ...IDLE, ...angles };
    out.hold = typeof hold === 'number' && hold > 0 ? hold : 1;
    out.ease = typeof easeName === 'string' ? easeName : 'smooth';
    out.smear = smear && typeof smear === 'object'
      ? {
          limbs: smear.limbs ?? 'auto',
          count: clamp(smear.count ?? 2, 0, MAX_GHOSTS),
          spread: typeof smear.spread === 'number' ? smear.spread : 1,
          fade: typeof smear.fade === 'number' ? smear.fade : 0.5,
          ...(typeof smear.threshold === 'number' && { threshold: smear.threshold }),
        }
      : null;
    if (expression) out.expression = expression;
    return out;
  });

  const loop = def.loop ?? (n === 2 ? 'pingpong' : n >= 3 ? 'cycle' : 'once');

  return {
    version: 2,
    plane: def.plane === 'forward' ? 'forward' : 'sagittal',
    loop,
    speed: typeof def.speed === 'number' ? def.speed : 0.14,
    bob: def.bob ?? 0,
    blend: typeof def.blend === 'number' ? def.blend : DEFAULT_BLEND,
    expression: def.expression ?? 'neutral',
    frames,
  };
}

function buildStops(loop, n) {
  if (n <= 1) return;
  if (loop === 'pingpong') {
    const fwd = Array.from({ length: n }, (_, i) => i);
    const back = Array.from({ length: n - 1 }, (_, i) => n - 2 - i);
    return [...fwd, ...back];
  }
  return Array.from({ length: n }, (_, i) => i);
}

export const BROWS = PV_DATA.brows;
export const MOUTHS = PV_DATA.mouths;

// some shapes only read well in a single flat color
const FLAT_SHAPES = new Set(['flat', 'dot']);
const EYE_CENTER = { l: [-3.3, 0.6], r: [3.6, 0.6] };
const EYE_MORPH_MS = 220;
const FACE_MORPH_MS = 160;
const MAX_FACE_POINTS = 64;

export const unwrapShape = (entry) => {
  if (Array.isArray(entry)) {
    const isClosed =
      entry.length > 2 &&
      entry[0][0] === entry[entry.length - 1][0] &&
      entry[0][1] === entry[entry.length - 1][1];
    return { points: entry, smooth: false, closed: isClosed, flat: null };
  }
  if (entry && typeof entry === 'object') {
    const pts = Array.isArray(entry.points) ? entry.points : [];
    const fallbackClosed =
      pts.length > 2 &&
      pts[0][0] === pts[pts.length - 1][0] &&
      pts[0][1] === pts[pts.length - 1][1];
    return {
      points: pts,
      smooth: !!entry.smooth,
      closed: typeof entry.closed === 'boolean' ? entry.closed : fallbackClosed,
      flat: typeof entry.flat === 'boolean' ? entry.flat : null,
    };
  }
  return { points: [], smooth: false, closed: false, flat: null };
};

// apparently this is caleed a Catmull-Rom cubic bezier :sob:
function pointsToSmoothPath(pts, closed = false) {
  if (!pts || !pts.length) return '';
  if (pts.length === 1) return `M ${num(pts[0][0])},${num(pts[0][1])}`;
  if (pts.length === 2) {
    return `M ${num(pts[0][0])},${num(pts[0][1])} L ${num(pts[1][0])},${num(pts[1][1])}`;
  }

  const hasDupEnd =
    pts.length > 2 &&
    Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.01;
  const openPts = closed && hasDupEnd ? pts.slice(0, -1) : pts;
  const n = openPts.length;
  const get = (i) => (closed ? openPts[(i + n) % n] : openPts[clamp(i, 0, n - 1)]);

  let d = `M ${num(openPts[0][0])},${num(openPts[0][1])}`;
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${num(c1x)},${num(c1y)} ${num(c2x)},${num(c2y)} ${num(p2[0])},${num(p2[1])}`;
  }
  return closed ? d + ' Z' : d;
}

function normalizePoints(points) {
  const pts = (points ?? []).map((p) => [+p[0], +p[1]]);
  if (pts.length <= MAX_FACE_POINTS) return pts;
  const out = [];
  for (let i = 0; i < MAX_FACE_POINTS; i++) out.push(pts[Math.round((i * (pts.length - 1)) / (MAX_FACE_POINTS - 1))]);
  return out;
}
// math in animation file we chaotic evil today
function resamplePoints(pts, count) {
  if (!pts.length) return Array.from({ length: count }, () => [0, 0]);
  if (pts.length === count) return pts.map((p) => [...p]);
  if (pts.length > count) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(pts[Math.round((i * (pts.length - 1)) / (count - 1))]);
    return out;
  }
  const closed = pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
  const segs = [];
  let total = 0;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push({ a, b, len });
    total += len;
  }
  const out = [];
  for (let i = 0; i < count; i++) {
    const target = closed ? (i * total) / count : (i * total) / (count - 1);
    let acc = 0;
    for (const s of segs) {
      if (acc + s.len >= target - 1e-9 || s === segs[segs.length - 1]) {
        const t = s.len > 0 ? clamp((target - acc) / s.len, 0, 1) : 0;
        out.push([lerp(s.a[0], s.b[0], t), lerp(s.a[1], s.b[1], t)]);
        break;
      }
      acc += s.len;
    }
  }
  return out;
}

const morphPoints = (a, b) => {
  const pa = normalizePoints(a);
  const pb = normalizePoints(b);
  const n = Math.max(pa.length, pb.length, 2);
  return [resamplePoints(pa, n), resamplePoints(pb, n)];
};

class FaceFeature {
  constructor(el) {
    this.el = el;
    this.points = null;
    this.smooth = false;
    this.closed = false;
    this.raf = null;
  }

  _paint() {
    if (!this.el || !this.points?.length) return;
    if (this.smooth) {
      this.el.setAttribute('d', pointsToSmoothPath(this.points, this.closed));
    } else {
      const d = 'M ' + this.points.map(([x, y]) => `${num(x)},${num(y)}`).join(' L ');
      this.el.setAttribute('d', this.closed && this.points.length > 2 ? d + ' Z' : d);
    }
  }

  morphTo(targetEntry, ms = FACE_MORPH_MS) {
    if (!this.el) return;
    cancelAnimationFrame(this.raf);
    const { points: rawTarget, smooth, closed } = unwrapShape(targetEntry);
    this.smooth = smooth;
    this.closed = closed;

    const target = normalizePoints(rawTarget);
    if (!target.length) {
      const fallback = this.points ?? [[0, 0]];
      const cx = fallback.reduce((s, p) => s + p[0], 0) / fallback.length;
      const cy = fallback.reduce((s, p) => s + p[1], 0) / fallback.length;
      this.points = fallback.map(() => [cx, cy]);
      this._paint();
      return;
    }

    if (ms <= 0 || !this.points?.length) {
      this.points = target.map((p) => [...p]);
      this._paint();
      return;
    }

    const [from, to] = morphPoints(this.points, target);

    const t0 = performance.now();
    const tick = (now) => {
      const raw = clamp((now - t0) / ms, 0, 1);
      const k = raw === 1 ? 1 : easeOutBack(raw);
      this.points = from.map((p, i) => [
        lerp(p[0], to[i][0], k),
        lerp(p[1], to[i][1], k),
      ]);
      this._paint();
      if (raw < 1) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  setWidth(w) {
    this.el?.setAttribute('stroke-width', String(num(w, 2)));
  }
}

class Eye extends FaceFeature {
  constructor(svg, side, gradientId) {
    super(svg.querySelector(`#eye-${side}`));
    this.side = side;
    this.gradient = `url(#${gradientId})`;
    const initial = svg.getAttribute(`data-eye-${side}`);
    this.shape = EYE_SHAPES[side][initial] ? initial : 'normal';
    const { points, smooth, closed } = unwrapShape(EYE_SHAPES[side][this.shape]);
    this.points = points.map((p) => [...p]);
    this.smooth = smooth;
    this.closed = closed;
    this._applyStroke();
    this._paint();
  }

  _applyStroke() {
    const entry = EYE_SHAPES[this.side][this.shape];
    const { flat } = unwrapShape(entry);
    const useFlat = flat !== null ? flat : FLAT_SHAPES.has(this.shape);
    this.el?.setAttribute('stroke', useFlat ? 'var(--pv-eye-top, #b0b0ca)' : this.gradient);
  }

  setShape(shape, ms = EYE_MORPH_MS) {
    const entry = EYE_SHAPES[this.side][shape];
    if (!entry) return;

    this.shape = shape;
    this._applyStroke();
    this.morphTo(entry, ms);
  }

  setScale(sx, sy) {
    const [cx, cy] = EYE_CENTER[this.side];
    this.el?.setAttribute('transform', `${translate(cx, cy)} ${scale(sx, sy)} ${translate(-cx, -cy)}`);
  }
}

const walkAngles = (tick, freq) => {
  const a = Math.sin(tick * freq) * 40;
  const b = Math.sin(tick * freq + Math.PI) * 40;
  return {
    lLeg: a, lKnee: Math.max(0, -a * 0.7), rLeg: b, rKnee: Math.max(0, -b * 0.7),
    lArm: b * 0.8, lElbow: -22 - Math.max(0, b * 0.3), rArm: a * 0.8, rElbow: -22 - Math.max(0, a * 0.3),
  };
};

export class Animator {
  constructor(v, svg, gradientId) {
    this.v = v;
    this.svg = svg;
    const q = (id) => svg.querySelector(`#${id}`);

    this.rig = q('vrig');
    this.joints = Object.fromEntries(Object.entries(JOINTS).map(([name, j]) => [name, q(j.id)]));
    for (const [name, el] of Object.entries(this.joints)) {
      if (el) el.dataset.joint = name;
    }

    // sortable 2.5D depth layers inside #vrig
    this.layers = [
      { el: q('tail-group'),  bx: 0,    bz: -2.5 },
      { el: q('arm-l-upper'), bx: -1.2, bz: 0.05 },
      { el: q('leg-l-upper'), bx: -0.7, bz: 0.05 },
      { el: q('body-group'),  bx: 0,    bz: 0 },
      { el: q('leg-r-upper'), bx: 0.7,  bz: 0.05 },
      { el: q('arm-r-upper'), bx: 1.2,  bz: 0.05 },
      { el: q('head-group'),  bx: 0,    bz: 0.25 },
    ];

    this.tail = { path: q('tail-path'), star: q('tail-star') };
    this.torso = q('torso');
    this.eyeGroup = q('eyes');
    this.eyes = { l: new Eye(svg, 'l', gradientId), r: new Eye(svg, 'r', gradientId) };
    this.browGroup = q('brows');
    this.brows = { l: new FaceFeature(q('brow-l')), r: new FaceFeature(q('brow-r')) };
    this.mouth = new FaceFeature(q('mouth'));
    this.browWidth = 1.5;
    this.mouthWidth = 1.3;

    this.angles = { squash: 0, lArmZ: 0, rArmZ: 0, ...IDLE };
    this.pose = null;
    this.poseName = null;
    this.poseTick = 0;
    this.frozen = false;
    this._segments = [];
    this._total = 0;
    this._loop = 'once';

    this._fadeFrom = null;
    this.fade = 0;
    this.fadeTotal = 0;

    this._buildGhosts();
    this.onionActive = false;
    this._buildOnionGhosts();

    this.gaze = { x: 0, y: 0 };
    this.eyeSize = 1;
    this.eyeWidthMul = 1;
    this.blinkTimer = rand(60, 240);
    this.blinkFrame = 0;
    this.override = null;
    this.overrideTimer = 0;
  }

  _cam(overrideAnimYawDeg = null, overrideAnimPitchDeg = null) {
    const b = this.v.behavior;
    const baseYaw = b.displayYaw ?? (this.v.facing > 0 ? Math.PI / 2 : -Math.PI / 2);
    const hasAnimYaw = this.v.isPosed && this.pose && (
      this.pose.frames.some((f) => f.yaw !== undefined && f.yaw !== 0)
    );
    const animDeg = overrideAnimYawDeg !== null
      ? overrideAnimYawDeg
      : (hasAnimYaw ? (this.angles.yaw ?? 0) : 0);

    let totalYaw = baseYaw + (animDeg * Math.PI) / 180;
    if (b.snap8Dir && !hasAnimYaw) {
      const step = (Math.PI * 2) / b.snapSteps;
      totalYaw = Math.round(totalYaw / step) * step;
    }

    const poseTilt = Math.abs(this.angles.bodyAngle ?? 0);
    const isForwardPlane = !this.pose || this.pose.plane === 'forward';
    if (isForwardPlane && poseTilt >= 40 && !b.manualYaw && !hasAnimYaw) {
      const side = Math.sin(b.displayYaw ?? 0) >= 0 ? 1 : -1;
      totalYaw = side < 0 ? -0.35 : 0.35;
    }

    const animPitchDeg = overrideAnimPitchDeg !== null
      ? overrideAnimPitchDeg
      : (this.v.isPosed && this.pose ? (this.angles.pitch ?? 0) : 0);
    const totalPitch = (b.pitch ?? 0) + (animPitchDeg * Math.PI) / 180;

    return camera(totalYaw, totalPitch);
  }

  _animScale(cam) {
    const vis = 0.5 + 0.5 * Math.abs(cam.front);
    const dir = Math.abs(cam.side) > 0.1 ? Math.sign(cam.side) : (this.v.facing >= 0 ? 1 : -1);
    return vis * dir;
  }

  _buildGhosts() {
    this.ghosts = {};
    for (const [name, limb] of Object.entries(LIMBS)) {
      const real = this.svg.querySelector(limb.groupSel);
      if (!real || !real.parentNode) continue;

      const proto = real.cloneNode(true);
      proto.removeAttribute('id');
      proto.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      proto.setAttribute('pointer-events', 'none');

      const copies = [];
      for (let c = 0; c < MAX_GHOSTS; c++) {
        const g = proto.cloneNode(true);
        g.style.display = 'none';
        real.parentNode.insertBefore(g, real);
        copies.push({ el: g, upper: g, lower: g.querySelector(':scope > g') });
      }
      this.ghosts[name] = { copies };
    }
  }

  _buildOnionGhosts() {
    this.onionGhosts = {};
    if (!this.rig || !this.rig.parentNode) return;

    for (const [key, color] of [['prev', '#ef4444'], ['next', '#3b82f6']]) {
      const clone = this.rig.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('[pointer-events="none"]').forEach((el) => el.remove());

      const joints = Object.fromEntries(
        Object.keys(JOINTS).map((name) => [name, clone.querySelector(`[data-joint="${name}"]`)])
      );

      const eyes = clone.querySelector('#eyes');

      clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      clone.setAttribute('pointer-events', 'none');
      clone.setAttribute('opacity', '0.3');
      clone.style.display = 'none';

      clone.style.setProperty('--pv-body', color);
      clone.style.setProperty('--pv-tail', color);
      clone.style.setProperty('--pv-star', color);
      clone.style.setProperty('--pv-accent', color);
      if (eyes) eyes.setAttribute('stroke', color);
      clone.querySelector('#mouth')?.setAttribute('stroke', color);

      this.rig.parentNode.insertBefore(clone, this.rig);
      this.onionGhosts[key] = { rig: clone, joints };
    }
  }

  setOnion(prevFrame, nextFrame) {
    if (!this.onionGhosts) return;

    const applyFrame = (ghost, frame) => {
      if (!ghost) return;
      if (!frame || !this.onionActive) {
        ghost.rig.style.display = 'none';
        return;
      }

      const angles = { ...IDLE, ...frame };
      const cam = this._cam(angles.yaw ?? 0);
      const { yOffset, bodyAngle, squash = 0 } = angles;
      const plane = (this.v.isPosed && this.pose) ? this.pose.plane : 'forward';
      const poseDir = plane === 'forward'
        ? (cam.cosY >= 0 ? 1 : -1)
        : (Math.abs(cam.side) > 0.15 ? Math.sign(cam.side) : 1);
      const poseTilt = bodyAngle * (plane === 'forward' ? poseDir : cam.sinY);

      const sx = 1 + squash * 0.65;
      const sy = 1 - squash;

      ghost.rig.setAttribute(
        'transform',
        `${translate(45, 49 + yOffset)} ${rotate(poseTilt)} ${translate(0, 15)} ${scale(sx, sy)} ${translate(-30, -45)}`
      );

      for (const [name, j] of Object.entries(JOINTS)) {
        const p3 = JOINT_3D[name];
        let [ax, ay] = j.at;
        if (p3) {
          const bz = name === 'head' ? p3.bz + 0.15 * Math.abs(cam.sinY) : p3.bz;
          const proj = projectBody(p3.bx, p3.by, bz, cam);
          ax = proj.x;
          ay = proj.y;
        }

        const { rot, len } = this._projectJoint(name, angles[j.angle], cam, plane);
        const scl = Math.abs(len - 1) > 0.01 ? ` ${scale(1, len)}` : '';

        ghost.joints[name]?.setAttribute(
          'transform',
          `${translate(ax, ay)} ${rotate(rot)}${scl}`
        );
      }
      ghost.rig.style.display = '';
    };

    applyFrame(this.onionGhosts.prev, prevFrame);
    applyFrame(this.onionGhosts.next, nextFrame);
  }

  _hideGhosts() {
    for (const limb of Object.values(this.ghosts ?? {})) {
      for (const copy of limb.copies) copy.el.style.display = 'none';
    }
    if (!this.onionActive) {
      for (const ghost of Object.values(this.onionGhosts ?? {})) {
        ghost.rig.style.display = 'none';
      }
    }
  }

  _applySmears(sampled) {
    if (!this.pose || !sampled?.seg) return this._hideGhosts();

    const { seg, frac } = sampled;
    const fromFrame = this.pose.frames[seg.from];
    const toFrame = this.pose.frames[seg.to];
    const smear = fromFrame.smear;
    const threshold = smear?.threshold ?? SMEAR_THRESHOLD;
    const plane = this.pose.plane ?? 'sagittal';

    const fromYaw = fromFrame.yaw ?? 0;
    const toYaw = toFrame.yaw ?? 0;
    const yawTravel = Math.abs(toYaw - fromYaw);

    for (const [name, limb] of Object.entries(LIMBS)) {
      const ghost = this.ghosts?.[name];
      if (!ghost) continue;

      const upperKey = JOINTS[limb.upper].angle;
      const lowerKey = JOINTS[limb.lower].angle;
      const fromA = fromFrame[upperKey] ?? IDLE[upperKey];
      const toA = toFrame[upperKey] ?? IDLE[upperKey];
      const fromL = fromFrame[lowerKey] ?? IDLE[lowerKey];
      const toL = toFrame[lowerKey] ?? IDLE[lowerKey];

      const travel = Math.max(
        Math.abs(angleDelta(toA, fromA)),
        Math.abs(angleDelta(toL, fromL)),
        yawTravel * 0.5
      );

      let active = false;
      let count = 0;
      let spread = 1;
      let fade = 0.5;

      if (smear && smear.count > 0) {
        const manual =
          Array.isArray(smear.limbs) &&
          (smear.limbs.includes(name) ||
            smear.limbs.includes(upperKey) ||
            smear.limbs.includes(lowerKey));
        if (manual) active = true;
        else if (smear.limbs === 'auto' && travel > threshold) active = true;
        if (active) {
          count = smear.count;
          spread = smear.spread;
          fade = smear.fade;
        }
      }

      if (!active) {
        for (const copy of ghost.copies) copy.el.style.display = 'none';
        continue;
      }

      const p3 = JOINT_3D[limb.upper];
      const lowerAt = JOINTS[limb.lower].at;

      for (let c = 0; c < ghost.copies.length; c++) {
        const copy = ghost.copies[c];
        if (c >= count) {
          copy.el.style.display = 'none';
          continue;
        }

        const o = clamp(frac - ((c + 1) * spread) / (count + 1), 0, 1);
        const ghostYaw = lerp(fromYaw, toYaw, o);
        const ghostCam = this._cam(ghostYaw);

        const proj = p3
          ? projectBody(p3.bx, p3.by, p3.bz, ghostCam)
          : { x: JOINTS[limb.upper].at[0], y: JOINTS[limb.upper].at[1] };

        const rawU = lerpAngle(fromA, toA, o);
        const rawL = lerpAngle(fromL, toL, o);
        const uProj = this._projectJoint(limb.upper, rawU, ghostCam, plane);
        const lProj = this._projectJoint(limb.lower, rawL, ghostCam, plane);
        const uScl = Math.abs(uProj.len - 1) > 0.01 ? ` ${scale(1, uProj.len)}` : '';

        copy.upper.setAttribute(
          'transform',
          `${translate(proj.x, proj.y)} ${rotate(uProj.rot)}${uScl}`
        );
        if (copy.lower) {
          copy.lower.setAttribute(
            'transform',
            `${translate(...lowerAt)} ${rotate(lProj.rot)}`
          );
        }
        copy.el.setAttribute('opacity', String(Math.pow(fade, c + 1)));
        copy.el.style.display = '';
      }
    }
  }

  setPose(nameOrDef) {
    const def = normalizePose(
      typeof nameOrDef === 'string' ? POSES[nameOrDef] : nameOrDef
    );
    if (!def) return false;

    this.poseName = typeof nameOrDef === 'string' ? nameOrDef : null;
    this.poseTick = 0;
    this.pose = def;
    this._buildSegments();
    return true;
  }

  transitionTo(nameOrDef, ticks = 12) {
    const def = normalizePose(
      typeof nameOrDef === 'string' ? POSES[nameOrDef] : nameOrDef
    );
    if (!def) return false;

    this._fadeFrom = { ...this.angles };
    this.fadeTotal = Math.max(1, ticks);
    this.fade = this.fadeTotal;
    this.setPose(def);
    return true;
  }

  clearPose() {
    this.pose = null;
    this.poseName = null;
    this._fadeFrom = null;
    this.fade = 0;
    this._hideGhosts();
  }

  _buildSegments() {
    const { frames, loop } = this.pose;
    const n = frames.length;
    if (n <= 1) {
      this._segments = [];
      this._total = 0;
      this._loop = 'once';
      return;
    }

    const stops = buildStops(loop, n);
    const wrap = loop === 'cycle';
    const count = wrap ? stops.length : stops.length - 1;
    const segs = [];

    for (let k = 0; k < count; k++) {
      const from = stops[k];
      const to = wrap ? stops[(k + 1) % stops.length] : stops[k + 1];
      const f = frames[from];
      segs.push({ from, to, hold: f.hold ?? 1, ease: f.ease ?? 'smooth' });
    }

    let cum = 0;
    for (const s of segs) {
      s.start = cum;
      cum += s.hold;
    }

    this._segments = segs;
    this._total = cum;
    this._loop = loop;
  }

  samplePose(tick) {
    const { frames } = this.pose;
    const n = frames.length;

    if (n <= 1) {
      const f = frames[0];
      return {
        angles: f,
        expression: f.expression ?? this.pose.expression,
        seg: null,
        frac: 0,
      };
    }

    const segs = this._segments;
    const t = this._loop === 'once' ? clamp(tick, 0, this._total) : mod(tick, this._total);

    let seg = segs[segs.length - 1];
    for (const s of segs) {
      if (t < s.start + s.hold) {
        seg = s;
        break;
      }
    }

    const frac = clamp((t - seg.start) / seg.hold, 0, 1);
    const eased = ease(seg.ease, frac);
    let from = frames[seg.from];
    const to = frames[seg.to];

    // prevents 'unwinding' spin when transitioning from an above 360 value back to a lower one
    const fromYaw = from.yaw ?? 0;
    const toYaw = to.yaw ?? 0;
    if (Math.abs(toYaw - fromYaw) >= 360 && (toYaw % 360) === (fromYaw % 360)) {
      from = { ...from, yaw: toYaw };
    }

    return {
      angles: lerpPose(from, to, eased, IDLE),
      expression: (frac < 0.5 ? from : to).expression ?? this.pose.expression,
      seg,
      frac,
    };
  }

  scrubTo(tick) {
    if (!this.pose) return;
    this.poseTick = tick;

    const sampled = this.samplePose(tick);
    this._lastSampled = sampled;
    this._applyLimbs(sampled.angles, true);
    this._applyRig(0, 0);
    this._applySmears(sampled);
  }

  _motion() {
    const v = this.v;

    if (v.isPosed && this.pose) {
      if (!this.frozen) {
        this.poseTick += this.pose.speed;
      }
      const bob = !this.frozen && this.pose.bob
        ? Math.sin(this.poseTick) * this.pose.bob
        : 0;
      const sampled = this.samplePose(this.poseTick);
      let angles = sampled.angles;

      if (this.fade > 0 && this._fadeFrom) {
        const k = ease('easeInOut', 1 - this.fade / this.fadeTotal);
        angles = lerpPose(this._fadeFrom, angles, k, IDLE);
        if (--this.fade <= 0) this._fadeFrom = null;
      }

      this._lastSampled = sampled;
      return { angles, bob, lean: 0 };
    }

    if (v.behavior.moving) {
      const chasing = v.state === 'chase';
      const freq = chasing ? 0.28 : 0.2;
      return {
        angles: walkAngles(v.tick, freq),
        bob: Math.abs(Math.sin(v.tick * freq)) * -3.5,
        lean: chasing ? 8 : 3,
      };
    }

    return {
      angles: IDLE,
      bob: Math.sin(v.tick * 0.07) * 1.2,
      lean: 0,
    };
  }

  _applyLimbs(target, instant = false) {
    const blend = instant ? 1 : (this.pose?.blend ?? DEFAULT_BLEND);

    for (const key of Object.keys(this.angles)) {
      const to = target[key] ?? IDLE[key] ?? 0;
      if (key === 'yaw') {
        if (Math.abs(to - this.angles.yaw) > 270) this.angles.yaw = to;
        else this.angles.yaw = approach(this.angles.yaw, to, blend);
      } else {
        this.angles[key] =
          (key === 'yOffset' || key === 'tailWag' || key === 'squash' || key === 'pitch' || key.endsWith('Z'))
            ? approach(this.angles[key], to, blend)
            : approachAngle(this.angles[key], to, blend);
      }
    }

    const cam = this._cam();
    const plane = (this.v.isPosed && this.pose) ? this.pose.plane : 'forward';

    for (const [name, j] of Object.entries(JOINTS)) {
      const p3 = JOINT_3D[name];
      let [ax, ay] = j.at;
      const rawDeg = this.angles[j.angle];

      if (p3) {
        const bz = name === 'head' ? p3.bz + 0.15 * Math.abs(cam.sinY) : p3.bz;
        const proj = projectBody(p3.bx, p3.by, bz, cam);
        ax = proj.x;
        ay = proj.y;
      }

      const { rot, len } = this._projectJoint(name, rawDeg, cam, plane);
      const scl = Math.abs(len - 1) > 0.01 ? ` ${scale(1, len)}` : '';

      this.joints[name]?.setAttribute(
        'transform',
        `${translate(ax, ay)} ${rotate(rot)}${scl}`
      );
    }

    if (this.torso) {
      this.torso.setAttribute('d', `M30 ${num(20 * cam.height, 2)}v${num(18 * cam.height, 2)}`);
    }

    this._sortLayers(cam);
  }

  setExpression(nameOrDef, frames = 0) {
    const def = typeof nameOrDef === 'string' ? EXPRESSIONS[nameOrDef] : nameOrDef;
    this.override = def ?? null;
    this.overrideTimer = def ? frames : 0;
  }

  _expression(sampled) {
    if (this.override) return this.override;
    if (this.v.isPosed && this.pose) {
      return EXPRESSIONS[sampled?.expression ?? this.pose.expression] ?? EXPRESSIONS.neutral;
    }
    return this.v.state === 'chase' ? EXPRESSIONS.happy : EXPRESSIONS.neutral;
  }

  update() {
    if (this.overrideTimer > 0 && --this.overrideTimer <= 0) this.override = null;

    if (!this.frozen) {
      const { angles, bob, lean } = this._motion();
      this._applyLimbs(angles);
      this._applyRig(bob, lean);
      if (this.v.isPosed && this.pose) this._applySmears(this._lastSampled);
      else this._hideGhosts();
    } else {
      this._applyLimbs(this.angles, true);
      this._applyRig(0, 0);
    }

    this._animateTail();
    this._animateEyes();
  }

  _projectJoint(name, rawDeg, cam, plane) {
    if (name === 'head') {
      const dir = plane === 'forward'
        ? (cam.cosY >= 0 ? 1 : -1)
        : (Math.abs(cam.side) > 0.15 ? Math.sign(cam.side) : 1);
      return { rot: rawDeg * dir, len: 1 };
    }

    if (plane === 'forward') {
      const frontSign = cam.cosY >= -0.15 ? 1 : -1;
      const rot = rawDeg * frontSign * (0.55 + 0.45 * Math.abs(cam.cosY));
      return { rot, len: 1 };
    }

    // when saggital (another funny word lol) project both upper and lower limbs in 3D space
    const upperName = name.endsWith('L') ? name.slice(0, -1) + 'U' : name;
    const spread = BASE_SPREAD[upperName] ?? 0;

    if (name.endsWith('L')) {
      const upperDeg = this.angles[JOINTS[upperName].angle] ?? 0;
      const uProj = cam.limbFrame(upperDeg, spread);
      const totalProj = cam.limbFrame(upperDeg + rawDeg, spread);
      return {
        rot: angleDelta(totalProj.rot, uProj.rot),
        len: clamp(totalProj.len / Math.max(uProj.len, 0.45), 0.5, 1.25),
      };
    }

    return cam.limbFrame(rawDeg, spread);
  }

  _sortLayers(cam) {
    if (!this.rig || !this.layers) return;

    const zOffsets = {
      'arm-l-upper': this.angles.lArmZ ?? 0,
      'arm-r-upper': this.angles.rArmZ ?? 0,
    };

    const sorted = this.layers
      .map((layer) => ({
        el: layer.el,
        z: projectBody(layer.bx, 0, layer.bz + (zOffsets[layer.el?.id] ?? 0), cam).z,
      }))
      .filter((item) => item.el)
      .sort((a, b) => a.z - b.z);

    for (const item of sorted) {
      this.rig.appendChild(item.el);
    }
  }

  _applyRig(bob, lean) {
    const { yOffset, bodyAngle, squash = 0 } = this.angles;
    const cam = this._cam();
    const plane = (this.v.isPosed && this.pose) ? this.pose.plane : 'forward';

    const walkLean = lean * cam.sinY;
    const poseDir = plane === 'forward'
      ? (cam.cosY >= 0 ? 1 : -1)
      : (Math.abs(cam.side) > 0.15 ? Math.sign(cam.side) : 1);
    const poseTilt = bodyAngle * (plane === 'forward' ? poseDir : cam.sinY);

    const sx = 1 + squash * 0.65;
    const sy = 1 - squash;

    this.rig?.setAttribute(
      'transform',
      `${translate(45, 49 + bob + yOffset)} ${rotate(walkLean + poseTilt)} ${translate(0, 15)} ${scale(sx, sy)} ${translate(-30, -45)}`
    );
  }

  _animateTail() {
    const { path, star } = this.tail;
    if (!path || !star) return;

    const v = this.v;
    const moving = v.behavior.moving && !this.frozen;
    const cam = this._cam();

    const root = projectBody(0, 38, -2.5, cam);
    const back = backDir(cam);

    const rawWag = this.angles.tailWag ?? 1;
    const wagAmt = this.frozen ? 0 : rawWag * (v.isPosed && !this.pose?.bob ? 0.25 : 1);
    const speed = moving ? 0.22 : 0.06;
    const amp = (moving ? 14 : 8) * wagAmt;

    const sway1 = Math.sin(v.tick * speed) * amp * 0.6;
    const sway2 = Math.sin(v.tick * speed - 0.9) * amp;

    const peekWave = wagAmt > 0 ? Math.sin(v.tick * speed) * 0.25 * Math.min(1, wagAmt * 4) : 0;
    const idlePeekX = -0.35 + peekWave;
    const bx = Math.abs(back.x) < 0.25
      ? lerp(idlePeekX, back.x, Math.abs(back.x) / 0.25)
      : back.x;
    const by = Math.abs(back.x) < 0.25 && Math.abs(back.y) < 0.1
      ? 0.25
      : back.y;

    const baseDeg = Math.atan2(by, bx) * (180 / Math.PI);
    const sign = bx >= 0 ? 1 : -1;
    const a1 = (baseDeg + (this.angles.tailAngle + sway1) * sign) * (Math.PI / 180);
    const a2 = a1 + ((this.angles.tailBend + sway2) * sign) * (Math.PI / 180);

    const depthScale = cam.tailDepth();
    const len1 = 11 * depthScale;
    const len2 = 11 * depthScale;

    const p0 = [root.x, root.y];
    const p1 = [p0[0] + Math.cos(a1) * len1, p0[1] + Math.sin(a1) * len1];
    const p2 = [p1[0] + Math.cos(a2) * len2, p1[1] + Math.sin(a2) * len2];

    path.setAttribute(
      'd',
      `M ${num(p0[0], 1)},${num(p0[1], 1)} Q ${num(p1[0], 1)},${num(p1[1], 1)} ${num(p2[0], 1)},${num(p2[1], 1)}`
    );

    const tipAngle = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]) * (180 / Math.PI);
    star.setAttribute('transform', `${translate(p2[0], p2[1])} ${rotate(tipAngle)}`);
  }

  _animateEyes() {
    const cam = this._cam();
    const look = this.v.behavior.look;

    this.gaze.x = approach(this.gaze.x, look.x, 0.15);
    this.gaze.y = approach(this.gaze.y, look.y, 0.15);


    // try to make sure face is still readable by forcing one eye to be visible in some cases where neither would be visible (forced fix pt3) :/
    const sph = spherePoint(8.8, cam);
    const faceScale = Math.max(cam.frontFace, 0.12);
    const shift = sph.x + this.gaze.x * faceScale;
    this.eyeGroup?.setAttribute(
      'transform',
      `${translate(shift, sph.y + this.gaze.y)} ${scale(faceScale, 1)}`
    );
    if (this.eyeGroup) this.eyeGroup.style.display = cam.cosY > -0.35 ? '' : 'none';

    // fix brows and mouth not tracking yaw
    const faceParts = [
      [this.browGroup, shift, sph.y + this.gaze.y],
      [this.mouth.el, sph.x, sph.y],
    ];
    for (const [el, x, y] of faceParts) {
      if (!el) continue;
      el.setAttribute('transform', `${translate(x, y)} ${scale(faceScale, 1)}`);
      el.style.display = cam.cosY > -0.35 ? '' : 'none';
    }

    const expr = this._expression(this._lastSampled);
    const [left, right = left] = [].concat(expr.eyes);
    if (this.eyes.l.shape !== left) this.eyes.l.setShape(left);
    if (this.eyes.r.shape !== right) this.eyes.r.setShape(right);

    this.eyeSize = approach(this.eyeSize, expr.size ?? 1, 0.18);
    let openness = 1;

    if (this.blinkFrame > 0) {
      this.blinkFrame--;
      openness = Math.max(0.08, Math.abs(this.blinkFrame - 5) / 5);
    } else if (--this.blinkTimer <= 0) {
      this.blinkFrame = 10;
      this.blinkTimer = Math.random() < 0.18 ? 16 : rand(90, 270);
    }

    // individual customizability
    this.eyeWidthMul = approach(this.eyeWidthMul ?? 1, expr.eyeWidth ?? 1, 0.18);
    const sx = this.eyeSize * this.eyeWidthMul;
    this.eyes.l.setWidth(expr.eyeStrokeL ?? expr.eyeStroke ?? 2.6);
    this.eyes.r.setWidth(expr.eyeStrokeR ?? expr.eyeStroke ?? 2.6);
    this.eyes.l.setScale(sx, this.eyeSize * openness);
    this.eyes.r.setScale(sx, this.eyeSize * openness);

    this._animateBrowsMouth(expr, openness);
  }

  _animateBrowsMouth(expr, openness) {
    const unwrapBrow = (v) => {
      if (!v) return [];
      if (Array.isArray(v) || Array.isArray(v.points)) return v;
      return v.l ?? v.r ?? [];
    };

    const brows = [].concat(expr.brows ?? 'none');
    const rawL = BROWS[brows[0]] ?? BROWS.none;
    const rawR = BROWS[brows[1] ?? brows[0]] ?? BROWS.none;
    const browL = Array.isArray(rawL) || Array.isArray(rawL?.points) ? rawL : (rawL?.l ?? []);
    const browR = Array.isArray(rawR) || Array.isArray(rawR?.points) ? rawR : (rawR?.r ?? []);
    const showBrows = unwrapShape(browL).points.length > 0 || unwrapShape(browR).points.length > 0;

    if (this.browGroup) {
      const target = showBrows ? 1 : 0;
      this._browOpacity = approach(this._browOpacity ?? 0, target, 0.25);
      this.browGroup.style.opacity = this._browOpacity < 0.02 ? '0' : String(this._browOpacity);
      if (this._browOpacity >= 0.02) {
        const keyL = JSON.stringify(browL);
        const keyR = JSON.stringify(browR);
        if (this._browLShape !== keyL) { this.brows.l.morphTo(browL); this._browLShape = keyL; }
        if (this._browRShape !== keyR) { this.brows.r.morphTo(browR); this._browRShape = keyR; }
        this.brows.l.setWidth(expr.browWidth ?? this.browWidth);
        this.brows.r.setWidth(expr.browWidth ?? this.browWidth);
        const dy = expr.browRaise ?? 0;
        this.brows.l.el?.setAttribute('transform', dy ? translate(0, dy) : '');
        this.brows.r.el?.setAttribute('transform', dy ? translate(0, dy) : '');
      }
    }

    const mouthShape = expr.mouth ?? 'none';
    const mouthPts = MOUTHS[mouthShape] ?? MOUTHS.none;
    const showMouth = unwrapShape(mouthPts).points.length > 0;

    if (this.mouth.el) {
      const target = showMouth ? 1 : 0;
      this._mouthOpacity = approach(this._mouthOpacity ?? 0, target, 0.25);
      this.mouth.el.style.opacity = this._mouthOpacity < 0.02 ? '0' : String(this._mouthOpacity);
      if (this._mouthOpacity >= 0.02) {
        const keyM = JSON.stringify(mouthPts);
        if (this._mouthShape !== keyM) { this.mouth.morphTo(mouthPts); this._mouthShape = keyM; }
        this.mouth.setWidth(expr.mouthWidth ?? this.mouthWidth);
      }
    }
  }
}