// move and dance!!
import PV_DATA from './pvdata.json' with { type: 'json' };
import { angleDelta, approach, clamp, ease, easeOutBack, lerp, lerpAngle, lerpPose, mod, num, rand, rotate, scale, smoothstep, translate, wave } from './pvmath.js';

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

const LIMBS = {
  'arm-l': { upper: 'lArmU', lower: 'lArmL', groupSel: '#arm-l-upper' },
  'arm-r': { upper: 'rArmU', lower: 'rArmL', groupSel: '#arm-r-upper' },
  'leg-l': { upper: 'lLegU', lower: 'lLegL', groupSel: '#leg-l-upper' },
  'leg-r': { upper: 'rLegU', lower: 'rLegL', groupSel: '#leg-r-upper' },
};

const MAX_GHOSTS = 3;
const SMEAR_THRESHOLD = 10; // how fast is fast for autosmear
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
    loop,
    speed: typeof def.speed === 'number' ? def.speed : 0.14,
    bob: def.bob ?? 0,
    blend: typeof def.blend === 'number' ? def.blend : DEFAULT_BLEND,
    ...(typeof def.smearThreshold === 'number' && { smearThreshold: def.smearThreshold }),
    expression: def.expression ?? 'neutral',
    frames,
  };
}

function buildStops(loop, n) {
  if (n <= 1) return [0];
  if (loop === 'pingpong') {
    const fwd = Array.from({ length: n }, (_, i) => i);
    const back = Array.from({ length: n - 1 }, (_, i) => n - 2 - i);
    return [...fwd, ...back];
  }
  return Array.from({ length: n }, (_, i) => i); // cycle + once
}

// only tall shapes use both colors
const FLAT_SHAPES = new Set(['flat', 'dot']);
const EYE_CENTER = { l: [-3.3, 0.6], r: [3.6, 0.6] };
const EYE_MORPH_MS = 220;

class Eye {
  constructor(svg, side, gradientId) {
    this.side = side;
    this.el = svg.querySelector(`#eye-${side}`);
    this.gradient = `url(#${gradientId})`;
    const initial = svg.getAttribute(`data-eye-${side}`);
    this.shape = EYE_SHAPES[side][initial] ? initial : 'normal';
    this.points = EYE_SHAPES[side][this.shape].map((p) => [...p]);
    this.raf = null;
    this._applyStroke();
    this._paint();
  }

  _applyStroke() {
    this.el?.setAttribute('stroke', FLAT_SHAPES.has(this.shape) ? 'var(--pv-eye-top, #b0b0ca)' : this.gradient);
  }

  _paint() {
    this.el?.setAttribute('d', 'M ' + this.points.map(([x, y]) => `${num(x)},${num(y)}`).join(' L '));
  }

  setShape(shape, ms = EYE_MORPH_MS) {
    const target = EYE_SHAPES[this.side][shape];
    if (!target || !this.el) return;

    this.shape = shape;
    this._applyStroke();
    cancelAnimationFrame(this.raf);

    const from = this.points.map((p) => [...p]);
    const t0 = performance.now();
    const tick = (now) => {
      const raw = clamp((now - t0) / ms, 0, 1);
      const k = raw === 1 ? 1 : easeOutBack(raw);
      this.points = from.map((p, i) => [lerp(p[0], target[i][0], k), lerp(p[1], target[i][1], k)]);
      this._paint();
      if (raw < 1) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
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
    this.tail = { path: q('tail-path'), star: q('tail-star') };
    this.eyeGroup = q('eyes');
    this.eyes = { l: new Eye(svg, 'l', gradientId), r: new Eye(svg, 'r', gradientId) };

    this.angles = { ...IDLE };
    this.pose = null;
    this.poseName = null;
    this.poseTick = 0;
    this._segments = [];
    this._total = 0;
    this._loop = 'once';

    // crossfade state (transitionTo)
    this._fadeFrom = null;
    this.fade = 0;
    this.fadeTotal = 0;
    this.frozen = false;

    this._buildGhosts();

    this.onionActive = false;
    this._buildOnionGhosts();

    this.tailAmt = 1; // 0 = tail at rest, 1 = full wag
    this.gaze = { x: 0, y: 0 };
    this.eyeSize = 1;
    this.blinkTimer = rand(60, 240);
    this.blinkFrame = 0;
    this.override = null;
    this.overrideTimer = 0;
  }

  // use multiple copies of rigs for motion smear fx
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

  // use ghost system for onion skinning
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

      clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      clone.setAttribute('pointer-events', 'none');
      clone.setAttribute('opacity', '0.3');
      clone.style.display = 'none';

      clone.style.setProperty('--pv-body', color);
      clone.style.setProperty('--pv-tail', color);
      clone.style.setProperty('--pv-star', color);
      const eyes = clone.querySelector('#eyes');
      if (eyes) eyes.setAttribute('stroke', color);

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
      const { yOffset, bodyAngle } = angles;
      ghost.rig.setAttribute(
        'transform',
        `${translate(45, 49 + yOffset)} ${scale(this.v.facing, 1)} ${rotate(bodyAngle)} ${translate(-30, -30)}`
      );

      for (const [name, j] of Object.entries(JOINTS)) {
        ghost.joints[name]?.setAttribute('transform', `${translate(...j.at)} ${rotate(angles[j.angle])}`);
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
        Math.abs(angleDelta(toL, fromL))
      );

      let active = false, count = 0, spread = 1, fade = 0.5;
      if (smear && smear.count > 0) {
        const manual = Array.isArray(smear.limbs) && (smear.limbs.includes(upperKey) || smear.limbs.includes(lowerKey));
        if (manual) {
          active = true;
        } else if (smear.limbs === 'auto' && travel > threshold) {
          active = true;
        }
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

      const upperAt = JOINTS[limb.upper].at;
      const lowerAt = JOINTS[limb.lower].at;

      for (let c = 0; c < ghost.copies.length; c++) {
        const copy = ghost.copies[c];
        if (c >= count) {
          copy.el.style.display = 'none';
          continue;
        }

        const o = clamp(frac - ((c + 1) * spread) / (count + 1), 0, 1);
        const upperAngle = lerpAngle(fromA, toA, o);
        const lowerAngle = lerpAngle(fromL, toL, o);
        copy.upper.setAttribute('transform', `${translate(...upperAt)} ${rotate(upperAngle)}`);
        if (copy.lower) copy.lower.setAttribute('transform', `${translate(...lowerAt)} ${rotate(lowerAngle)}`);
        copy.el.setAttribute('opacity', String(Math.pow(fade, c + 1)));
        copy.el.style.display = '';
      }
    }
  }

  setPose(nameOrDef) {
    const def = normalizePose(typeof nameOrDef === 'string' ? POSES[nameOrDef] : nameOrDef);
    if (!def) return false;

    this.poseName = typeof nameOrDef === 'string' ? nameOrDef : null;
    this.poseTick = 0;
    this.pose = def;
    this._buildSegments();
    return true;
  }

  transitionTo(nameOrDef, ticks = 12) {
    const def = normalizePose(typeof nameOrDef === 'string' ? POSES[nameOrDef] : nameOrDef);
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
    if (n <= 1) { this._segments = []; this._total = 0; this._loop = 'once'; return; }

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
    for (const s of segs) { s.start = cum; cum += s.hold; }
    this._segments = segs;
    this._total = cum;
    this._loop = loop;
  }

  samplePose(tick) {
    const { frames } = this.pose;
    const n = frames.length;
    if (n <= 1) {
      const f = frames[0];
      return { angles: f, expression: f.expression ?? this.pose.expression, seg: null, frac: 0 };
    }

    const segs = this._segments;
    const t = this._loop === 'once' ? clamp(tick, 0, this._total) : mod(tick, this._total);

    let seg = segs[segs.length - 1];
    for (const s of segs) { if (t < s.start + s.hold) { seg = s; break; } }

    const frac = clamp((t - seg.start) / seg.hold, 0, 1);
    const eased = ease(seg.ease, frac);
    const from = frames[seg.from];
    const to = frames[seg.to];

    return {
      angles: lerpPose(from, to, eased, IDLE),
      expression: (frac < 0.5 ? from : to).expression ?? this.pose.expression,
      seg,
      frac,
    };
  }

  // allow for going to a specific "frame" (tick??) of the animation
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
      const bob = this.pose.bob ? Math.sin(this.poseTick) * this.pose.bob : 0;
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
      return { angles: walkAngles(v.tick, freq), bob: Math.abs(Math.sin(v.tick * freq)) * -3.5, lean: chasing ? 8 : 3 };
    }
    return { angles: IDLE, bob: Math.sin(v.tick * 0.07) * 1.2, lean: 0 };
  }

  setExpression(nameOrDef, frames = 0) {
    const def = typeof nameOrDef === 'string' ? EXPRESSIONS[nameOrDef] : nameOrDef;
    this.override = def ?? null;
    this.overrideTimer = def ? frames : 0;
  }

  _expression(sampled) {
    if (this.override) return this.override;
    if (this.v.isPosed && this.pose) return EXPRESSIONS[sampled?.expression ?? this.pose.expression] ?? EXPRESSIONS.neutral;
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
    }

    this._animateTail();
    this._animateEyes();
  }

  _applyLimbs(target, instant = false) {
    const blend = instant ? 1 : (this.pose?.blend ?? DEFAULT_BLEND);
    for (const key of Object.keys(this.angles)) {
      const to = target[key] ?? IDLE[key];
      this.angles[key] = key === 'yOffset'
        ? approach(this.angles[key], to, blend)
        : approachAngle(this.angles[key], to, blend);
    }
    for (const [name, j] of Object.entries(JOINTS)) {
      this.joints[name]?.setAttribute('transform', `${translate(...j.at)} ${rotate(this.angles[j.angle])}`);
    }
    for (const [name, el] of Object.entries(this.joints)) {
      if (el) el.dataset.joint = name;
    }
  }

  _applyRig(bob, lean) {
    const { yOffset, bodyAngle } = this.angles;
    this.rig?.setAttribute(
      'transform',
      `${translate(45, 49 + bob + yOffset)} ${scale(this.v.facing, 1)} ${rotate(lean + bodyAngle)} ${translate(-30, -30)}`
    );
  }

  _animateTail() {
    const { path, star } = this.tail;
    if (!path || !star) return;

    const v = this.v;
    const moving = v.behavior.moving;
    this.tailAmt = approach(this.tailAmt, v.isPosed && !this.pose?.bob ? 0 : 1, 0.1);

    const speed = moving ? 0.22 : 0.06;
    const amp = (moving ? 4.5 : 2.5) * this.tailAmt;
    const drag = Math.abs(v.behavior.vx) * 1.6 * this.tailAmt;
    const wave1 = Math.sin(v.tick * speed) * amp * 0.6;
    const wave2 = Math.sin(v.tick * speed - 0.9) * amp;

    const c1 = [23 - drag * 0.4, 43 + wave1];
    const c2 = [14 - drag * 0.8, 40 + wave2 * 0.8];
    const tip = [11 - drag, 33 + wave2 - drag * 0.5];

    path.setAttribute('d', `M 31,38 C ${c1.map((n) => num(n, 1))} ${c2.map((n) => num(n, 1))} ${tip.map((n) => num(n, 1))}`);
    const tangent = Math.atan2(tip[1] - c2[1], tip[0] - c2[0]) * (180 / Math.PI);
    star.setAttribute('transform', `${translate(...tip)} ${rotate(tangent)}`);
  }

  _animateEyes() {
    const look = this.v.behavior.look;
    this.gaze.x = approach(this.gaze.x, look.x, 0.15);
    this.gaze.y = approach(this.gaze.y, look.y, 0.15);
    this.eyeGroup?.setAttribute('transform', translate(this.gaze.x, this.gaze.y));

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
    this.eyes.l.setScale(this.eyeSize, this.eyeSize * openness);
    this.eyes.r.setScale(this.eyeSize, this.eyeSize * openness);
  }
}