// the scary part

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

export function lerpPose(a, b, t, base) {
  const out = {};
  for (const key of Object.keys(base)) {
    const from = a[key] ?? base[key];
    const to = b[key] ?? base[key];
    out[key] = key === 'yOffset' ? lerp(from, to, t) : lerpAngle(from, to, t);
  }
  return out;
}

export const num = (n, digits = 2) => n.toFixed(digits);
export const translate = (x, y) => `translate(${num(x)},${num(y)})`;
export const rotate = (deg) => `rotate(${num(deg)})`;
export const scale = (x, y = x) => `scale(${num(x, 3)},${num(y, 3)})`;