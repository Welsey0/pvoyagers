// export voyagers to places (only gif rn) heavily based on some ancient demo code of mine
import { PocketVoyager, activeVoyagers } from './pvoyagers.js';

const GIFENC = 'https://cdn.jsdelivr.net/npm/gifenc@1.0.3/dist/gifenc.esm.js';
const TICK_RATE = 60;
const TAIL_SPEED = 0.06;
const MAX_SECONDS = 30;
const VIEW = { x: -15, y: -15, w: 140, h: 130 }; // roomy, gets cropped afterwards

function makeStandIn(source, pose, theme, expression) {
  const v = new PocketVoyager({ pose, scale: 1, x: 0, y: 0 });
  activeVoyagers.splice(activeVoyagers.indexOf(v), 1); // keep it out of the live loop
  v.wrapper.remove();
  v.theme = {};
  v.applyTheme(theme);

  const { yaw, targetYaw, pitch, facing, manualYaw, snap8Dir, snapSteps } = source.behavior;
  Object.assign(v.behavior, { yaw, targetYaw, pitch, facing, manualYaw, snap8Dir, snapSteps });

  const a = v.anim;
  a.setExpression(expression);
  a.blinkTimer = Infinity;
  for (const feature of [a.eyes.l, a.eyes.r, a.brows.l, a.brows.r, a.mouth]) {
    const morph = feature.morphTo;
    feature.morphTo = (entry) => morph.call(feature, entry, 0);
  }
  return v;
}

function resolveVars(markup, theme) {
  const vars = Object.fromEntries(Object.entries(theme).map(([k, val]) =>
    [`--pv-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}`, val]));
  const pattern = /var\((--[\w-]+)(?:,\s*([^()]*))?\)/g;
  let out = markup, prev;
  do {
    prev = out;
    out = out.replace(pattern, (_, name, fallback) => vars[name] ?? fallback ?? 'none');
  } while (out !== prev);
  return out;
}

async function rasterize(v, ctx) {
  const { width, height } = ctx.canvas;
  const svg = v.svg.cloneNode(true);
  svg.setAttribute('viewBox', `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  const markup = resolveVars(new XMLSerializer().serializeToString(svg), v.theme);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await img.decode();
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

// smallest box holding every visible pixel across all frames, so nothing jitters or clips
function contentBox(frames, width, height) {
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (const { data } of frames) {
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 128) continue;
      const p = (i - 3) / 4, x = p % width, y = (p - x) / width;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  if (x1 < x0) throw new Error('Nothing visible to export');
  const pad = 4;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  return { x: x0, y: y0, w: Math.min(width, x1 + pad + 1) - x0, h: Math.min(height, y1 + pad + 1) - y0 };
}

function crop({ data, width }, box) {
  const out = new Uint8ClampedArray(box.w * box.h * 4);
  for (let row = 0; row < box.h; row++) {
    const start = ((box.y + row) * width + box.x) * 4;
    out.set(data.subarray(start, start + box.w * 4), row * box.w * 4);
  }
  return out;
}

function flatten(data, bg) {
  const rgb = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * a + rgb[c] * (1 - a);
    data[i + 3] = 255;
  }
}

function encode({ GIFEncoder, quantize, applyPalette }, frames, w, h, delay) {
  const sample = [];
  const stride = Math.max(1, Math.floor((frames.length * w * h) / 250000));
  let n = 0;
  for (const f of frames) {
    for (let i = 0; i < f.length; i += 4) {
      if (f[i + 3] >= 128 && n++ % stride === 0) sample.push(f[i], f[i + 1], f[i + 2], 255);
    }
  }
  const colors = quantize(new Uint8Array(sample), 255, { format: 'rgb565' });
  const clear = colors.length;
  const palette = [...colors, [0, 0, 0]];

  const gif = GIFEncoder();
  frames.forEach((f, n) => {
    const index = applyPalette(f, colors, 'rgb565');
    let transparent = false;
    for (let p = 0; p < index.length; p++) {
      if (f[p * 4 + 3] < 128) { index[p] = clear; transparent = true; }
    }
    gif.writeFrame(index, w, h, {
      ...(n === 0 && { palette }),
      delay,
      transparent,
      transparentIndex: clear,
      dispose: transparent ? 2 : 1,
    });
  });
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}

export async function exportGif({ source, pose, theme, expression, scale = 4, fps = 25, background = null, onProgress = () => {} }) {
  const gifenc = await import(GIFENC);
  const v = makeStandIn(source, pose, theme, expression);
  const a = v.anim;
  const { speed, bob = 0 } = a.pose;
  const total = a._total; // 0 for single-frame poses
  const once = total > 0 && a._loop === 'once';

  const tailPeriod = (Math.PI * 2) / TAIL_SPEED;
  const oneLoop = total ? total / speed : tailPeriod;
  const loops = once || !total ? 1 : Math.max(1, Math.round(tailPeriod / oneLoop));
  const seconds = (oneLoop * loops) / TICK_RATE + (once ? 1 : 0);
  if (seconds > MAX_SECONDS) throw new Error(`Animation is ${Math.round(seconds)}s long, raise the speed`);

  const count = Math.max(2, Math.round(seconds * fps));
  const ticks = Math.round((count * TICK_RATE) / fps); // engine ticks in the whole gif
  const moveTicks = once ? Math.max(1, Math.round(oneLoop)) : ticks;

  a.pose = { ...a.pose, speed: total ? (total * loops) / moveTicks : speed };

  // retime tail and bounce so they end where they started
  const tailCycles = Math.max(1, Math.round((ticks * TAIL_SPEED) / (Math.PI * 2)));
  const bobCycles = Math.max(1, Math.round((speed * ticks) / (Math.PI * 2)));
  let tick = 0;
  const motion = a._motion.bind(a);
  a._motion = () => ({ ...motion(), bob: Math.sin((Math.PI * 2 * bobCycles * tick) / ticks) * bob });
  const step = () => {
    tick++;
    v.tick = (Math.PI * 2 * tailCycles * tick) / (ticks * TAIL_SPEED);
    a.update();
  };

  // warm up so the smoothing has settled before the first captured frame
  if (!once) for (let i = 0; i < ticks; i++) step();
  else a._applyLimbs(a.samplePose(0).angles, true);
  a.poseTick = 0;
  tick = 0;

  const canvas = document.createElement('canvas');
  canvas.width = VIEW.w * scale;
  canvas.height = VIEW.h * scale;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const shots = [];
  for (let i = 0; i < count; i++) {
    while (tick <= Math.round((i * ticks) / count)) step();
    shots.push(await rasterize(v, ctx));
    onProgress((i + 1) / count);
  }

  const box = contentBox(shots, canvas.width, canvas.height);
  const frames = shots.map((shot) => crop(shot, box));
  if (background) frames.forEach((f) => flatten(f, background));
  return encode(gifenc, frames, box.w, box.h, 1000 / fps);
}
