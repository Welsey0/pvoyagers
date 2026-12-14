// pocket voyagers
import PV_DATA from './pvdata.json' with { type: 'json' };
import { Animator, BROWS, EXPRESSIONS, EYE_SHAPES, FACE_POSES, LIKES_FACING, MOUTHS, POSES } from './pvanimation.js';
import { Behavior, activeVoyagers } from './pvbehavior.js';

const DEBUG = false;
const SVG_PATH = new URL('./voyager.svg', import.meta.url);
const COLOR_SCHEMES = PV_DATA.themes;

let svgTemplate = null;
let nextId = 0;

class PocketVoyager {
  constructor(options = {}) {
    const base = COLOR_SCHEMES[options.theme] ?? COLOR_SCHEMES.whisper;
    const custom = typeof options.theme === 'object' ? options.theme : {};
    this.theme = { ...base, ...custom };
    this.scale = options.scale ?? 1;
    this.speed = options.speed ?? 1.8 + Math.random() * 0.9;
    this.tick = Math.random() * 100;

    this.behavior = new Behavior(this, options);
    this._mountSVG();
    activeVoyagers.push(this);

    if (options.pose) this.setPose(options.pose);
    else this.behavior.pickGoal();
  }

  get x() { return this.behavior.x; }
  get y() { return this.behavior.y; }
  get state() { return this.behavior.state; }
  get facing() { return this.behavior.facing; }
  get yaw() { return this.behavior.displayYaw; }
  get isPosed() { return this.behavior.isPosed; }

  _mountSVG() {
    const w = 110 * this.scale;
    const h = 100 * this.scale;
    const instanceId = nextId++;

    this.wrapper = document.createElement('div');
    this.wrapper.setAttribute(
      'style',
      `position:fixed!important;left:0!important;top:0!important;width:${w}px!important;height:${h}px!important;pointer-events:none!important;z-index:2147483647!important;`
    );

    this.svg = document.importNode(svgTemplate, true);
    this.svg.setAttribute('width', String(w));
    this.svg.setAttribute('height', String(h));
    this.applyTheme();

    const gradientId = `eye-grad-${instanceId}`;
    const gradient = this.svg.querySelector('#eye-grad');
    if (gradient) gradient.id = gradientId;

    const clipId = `head-clip-${instanceId}`;
    const clip = this.svg.querySelector('#head-clip');
    if (clip) {
      clip.id = clipId;
      this.svg.querySelector('#head-face')?.setAttribute('clip-path', `url(#${clipId})`);
    }

    this.anim = new Animator(this, this.svg, gradientId);

    // build debug here instead of storing it in voyager
    this.debugEnabled = false;
    this._debugGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.debugRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    this.debugRect.setAttribute('x', 25);
    this.debugRect.setAttribute('y', 15);
    this.debugRect.setAttribute('width', 40);
    this.debugRect.setAttribute('height', 65);
    this.debugRect.setAttribute('fill', 'none');
    this.debugRect.setAttribute('stroke', '#ff5555');
    this.debugRect.setAttribute('stroke-width', 1 / this.scale);
    this.debugLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    this.debugLabel.setAttribute('x', 25);
    this.debugLabel.setAttribute('y', 11);
    this.debugLabel.setAttribute('fill', '#ff5555');
    this.debugLabel.setAttribute('font-size', 5 / this.scale);
    this.debugLabel.setAttribute('font-family', 'monospace');
    this._debugGroup.style.display = 'none';
    this._debugGroup.append(this.debugRect, this.debugLabel);
    this.svg.appendChild(this._debugGroup);
    this.setDebug(DEBUG);

    this.wrapper.appendChild(this.svg);
    (document.body || document.documentElement).appendChild(this.wrapper);
  }

  setDebug(enabled) {
    this.debugEnabled = enabled;
    this._debugGroup.style.display = enabled ? '' : 'none';
  }

  setBounds(target) {
    this.behavior.setBounds(target);
  }

  setYaw(rad, instant = false) {
    this.behavior.setTargetYaw(rad, instant);
    // Overrides automatic facing until resumeBehavior()
    this.behavior.manualYaw = true;
  }

  setPitch(rad) {
    this.behavior.pitch = rad;
  }

  setSnap8(on, steps = 8) {
    this.behavior.setSnap8(on, steps);
  }

  setIsometric(on, yawDeg = 45) {
    this.behavior.setIsometric(on, yawDeg);
  }

  setPose(nameOrDef) {
    if (this.anim.setPose(nameOrDef)) this.behavior.holdPose();
  }

  applyTheme(themeObj = this.theme) {
    this.theme = { ...this.theme, ...themeObj };
    const vars = Object.entries(this.theme)
      .filter(([, val]) => typeof val === 'string')
      .map(([k, val]) => `--pv-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}:${val};`);
    this.svg.setAttribute('style', `overflow:visible;display:block;${vars.join('')}`);

    const s1 = `${this.theme.eyeStop1 ?? 40}%`;
    const s2 = `${this.theme.eyeStop2 ?? 75}%`;
    const useThird = this.theme.eyeThirdColor !== false;
    const botColor = useThird
      ? 'var(--pv-eye-bottom, #d3ac3e)'
      : 'var(--pv-eye-mid, var(--pv-eye-top, #b0b0ca))';

    this.svg.querySelector('#grad-s2')?.setAttribute('offset', s1);
    this.svg.querySelector('#grad-s3')?.setAttribute('offset', s1);
    this.svg.querySelector('#grad-s4')?.setAttribute('offset', s2);
    this.svg.querySelector('#grad-s5')?.setAttribute('offset', s2);
    this.svg.querySelector('#grad-s5')?.setAttribute('stop-color', botColor);
    this.svg.querySelector('#grad-s6')?.setAttribute('stop-color', botColor);
  }

  transitionTo(nameOrDef, ticks = 12) {
    if (this.anim.transitionTo(nameOrDef, ticks)) this.behavior.holdPose();
  }

  resumeBehavior() {
    this.anim.clearPose();
    this.anim.setExpression(null);
    this.behavior.manualYaw = false;
    this.behavior.pickGoal();
  }

  setExpression(nameOrDef, frames = 0) {
    this.anim.setExpression(nameOrDef, frames);
  }

  setEyes(left, right = left, frames = 0) {
    this.anim.setExpression({ eyes: [left, right] }, frames);
  }

  setFace(parts = {}, frames = 0) {
    const base = this.anim.override ?? this.anim._expression(this.anim._lastSampled) ?? {};
    this.anim.setExpression({ ...base, ...parts }, frames);
  }

  setBrows(brows, frames = 0) {
    this.setFace({ brows }, frames);
  }

  setMouth(mouth, frames = 0) {
    this.setFace({ mouth }, frames);
  }

  setEyeStroke(width, frames = 0) {
    this.setFace({ eyeStroke: width }, frames);
  }

  setEyeWidth(multiplier, frames = 0) {
    this.setFace({ eyeWidth: multiplier }, frames);
  }

  update() {
    this.tick++;
    this.behavior.update();
    this.anim.update();

    this.wrapper.style.transform = `translate(${(this.x - 45 * this.scale).toFixed(1)}px,${(this.y - 49 * this.scale).toFixed(1)}px)`;
    if (this.debugEnabled && this.debugLabel) {
      const deg = Math.round((this.yaw * 180) / Math.PI);
      this.debugLabel.textContent = `${this.state.toUpperCase()} (${Math.round(this.x)},${Math.round(this.y)}) ${deg}°`;
    }
  }

  destroy() {
    this.wrapper.remove();
  }
}

function startLoop() {
  for (let i = activeVoyagers.length - 1; i >= 0; i--) {
    const v = activeVoyagers[i];
    if (!v.wrapper.isConnected) activeVoyagers.splice(i, 1);
    else v.update();
  }
  requestAnimationFrame(startLoop);
}

const summonVoyagers = (count = 1, theme, options = {}) => {
  const keys = Object.keys(COLOR_SCHEMES);
  return Array.from({ length: count }, (_, i) => new PocketVoyager({ theme: theme || keys[i % keys.length], ...options }));
};
const setVoyagerBounds = (target) => activeVoyagers.forEach((v) => v.setBounds(target));
const setVoyagerDebug = (enabled) => activeVoyagers.forEach((v) => v.setDebug(enabled));
const clearVoyagers = () => {
  while (activeVoyagers.length) activeVoyagers.pop().destroy();
};

async function init() {
  const response = await fetch(SVG_PATH);
  if (!response.ok) {
    console.error(`[PocketVoyagers] Could not load ${SVG_PATH} (HTTP ${response.status}). Check the file path.`);
    return;
  }

  const svgText = await response.text();
  svgTemplate = new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement;
  if (svgTemplate?.nodeName.toLowerCase() !== 'svg') {
    console.error('[PocketVoyagers] Loaded file is not a valid SVG:', svgText.slice(0, 120));
    return;
  }

  Object.assign(window, {
    PocketVoyager,
    VOYAGER_THEMES: COLOR_SCHEMES,
    VOYAGER_POSES: POSES,
    VOYAGER_EXPRESSIONS: EXPRESSIONS,
    VOYAGER_EYE_SHAPES: EYE_SHAPES,
    VOYAGER_BROWS: BROWS,
    VOYAGER_MOUTHS: MOUTHS,
    VOYAGER_FACE_POSES: FACE_POSES,
    VOYAGER_LIKES_FACING: LIKES_FACING,
    activeVoyagers,
    summonVoyagers,
    setVoyagerBounds,
    setVoyagerDebug,
    clearVoyagers,
  });

  requestAnimationFrame(startLoop);
}

await init();

export {
  PocketVoyager,
  COLOR_SCHEMES,
  COLOR_SCHEMES as VOYAGER_THEMES,
  POSES as VOYAGER_POSES,
  EXPRESSIONS as VOYAGER_EXPRESSIONS,
  EYE_SHAPES as VOYAGER_EYE_SHAPES,
  BROWS as VOYAGER_BROWS,
  MOUTHS as VOYAGER_MOUTHS,
  FACE_POSES,
  LIKES_FACING,
  activeVoyagers,
  summonVoyagers,
  setVoyagerBounds,
  setVoyagerDebug,
  clearVoyagers,
};
