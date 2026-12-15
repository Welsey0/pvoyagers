// the very scary part

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const approach = (cur, target, rate) => cur + (target - cur) * rate;
export const mod = (v, m) => ((v % m) + m) % m;
export const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

export const rand = (min, max) => min + Math.random() * (max - min);
export const chance = (p) => Math.random() < p;
export const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const wave = (t) => 0.5 - 0.5 * Math.cos(t);
export const smoothstep = (t) => wave(t * Math.PI);

export const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

export const angleDelta = (to, from) => mod(to - from + 180, 360) - 180;
export const lerpAngle = (a, b, t) => a + angleDelta(b, a) * t;

export const EASINGS = {
  linear: (t) => t,
  easeIn: (t) => t * t,
  easeOut: (t) => 1 - (1 - t) * (1 - t),
  easeInOut: smoothstep,
  smooth: smoothstep,
  snap: (t) => (t >= 1 ? 1 : 0),
  overshoot: easeOutBack,
};
export const ease = (name, t) => (EASINGS[name] ?? smoothstep)(t);

const SCALAR_KEYS = new Set(['yOffset', 'tailWag', 'squash', 'yaw', 'pitch', 'lArmZ', 'rArmZ']);

export function lerpPose(a, b, t, base) {
  const out = {};
  for (const key of Object.keys(base)) {
    const from = a[key] ?? base[key];
    const to = b[key] ?? base[key];
    if (typeof base[key] !== 'number') continue;
    out[key] = SCALAR_KEYS.has(key) ? lerp(from, to, t) : lerpAngle(from, to, t);
  }
  return out;
}

export const num = (n, digits = 2) => n.toFixed(digits);
export const translate = (x, y) => `translate(${num(x)},${num(y)})`;
export const rotate = (deg) => `rotate(${num(deg)})`;
export const scale = (x, y = x) => `scale(${num(x, 3)},${num(y, 3)})`;

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

export const deg = (d) => d * DEG;
export const rad = (r) => r * RAD;

export const wrapPi = (a) => mod(a + Math.PI, TAU) - Math.PI;

export const snapAngle = (a, steps = 8) => {
  const s = TAU / steps;
  return Math.round(a / s) * s;
}

export const turnToward = (cur, target, rate) => cur + wrapPi(target - cur) * rate;

export function camera(yaw, pitch = 0) {
  const y = wrapPi(yaw);
  const p = clamp(pitch, -Math.PI / 2, Math.PI / 2);
  const sinY = Math.sin(y);
  const cosY = Math.cos(y);
  const sinP = Math.sin(p);
  const cosP = Math.cos(p);

  const HEIGHT_FLOOR = 0.35;
  const height = Math.max(Math.abs(cosP), HEIGHT_FLOOR);
  const depth = sinP;

  return {
    yaw: y,
    pitch: p,
    sinY,
    cosY,
    sinP,
    cosP,
    height,
    depth,

    side: sinY,
    front: cosY,
    profile: Math.abs(sinY),
    frontFace: clamp(Math.abs(cosY) * 1.8, 0, 1),

    limbFrame(angleDeg, spreadDeg = 0, forward = false) {
      const t = angleDeg * DEG;
      const s = spreadDeg * DEG;
      const st = Math.sin(t);
      const ct = Math.cos(t);

      const lx = forward ? -Math.sin(t + s) : Math.sin(s) * ct;
      const ly = forward ? Math.cos(t + s) : Math.cos(s) * ct;
      const lz = forward ? 0 : st;

      const dx = lx * cosY + lz * sinY;
      const dy = ly * height + (lz * cosY - lx * sinY) * depth;

      return {
        rot: -Math.atan2(dx, dy) * RAD,
        len: clamp(Math.hypot(dx, dy), 0.45, 1.15),
      };
    },

    tailDepth: () => 0.65 + 0.35 * Math.abs(sinY),
  };
}

// bx = left/right, by=down the body, bz = front.back
export function projectBody(bx, by, bz, cam, spineX = 30) {
  const x = spineX + bx * cam.cosY + bz * cam.sinY;
  const z = bz * cam.cosY - bx * cam.sinY;
  return { x, y: by * cam.height + z * cam.depth, z };
}

export function backDir(cam) {
  return {x: -cam.sinY, y: -cam.cosY * cam.depth };
}

export function spherePoint(r, cam) {
  return {
    x: r * cam.sinY,
    y: r * 0.3 * cam.sinP,
    squash: clamp(cam.cosY * 1.15, 0, 1),
    visible: cam.cosY > -0.15,
  };
}