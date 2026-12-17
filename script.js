/* ============================================================================
   TACTICAL STRIKE — script.js
   Game FPS 3D browser · Vanilla JavaScript + Three.js (CDN)
   ----------------------------------------------------------------------------
   Struktur:
     1. Konstanta & utilitas
     2. Cache DOM & Sound Engine (Web Audio sintetis, tanpa aset eksternal)
     3. Inisialisasi renderer, langit, pencahayaan
     4. Tekstur prosedural & geometri bersama
     5. Arena latihan 3D (bangunan, kontainer, barikade, peti, drum)
     6. Efek: partikel, tracer, decal, muzzle flash
     7. Senjata MK-7, pemain, musuh & AI
     8. HUD, radar, alur game (menu / main / jeda / game over)
   ========================================================================== */

const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const TAU = Math.PI * 2;
const ARENA_HALF = 30;
const ARENA_SIZE = 60;

const EYE_HEIGHT = 1.68;
const PLAYER_RADIUS = 0.42;
const GRAVITY = 22;
const JUMP_SPEED = 7.25;
const WALK_SPEED = 5.2;
const SPRINT_SPEED = 8.1;
const RELOAD_WALK_SPEED = 4.25;

const MAG_SIZE = 30;
const START_RESERVE = 150;
const MAX_RESERVE = 300;
const RELOAD_TIME = 1.55;
const FIRE_INTERVAL = 0.105;
const BULLET_DAMAGE = 34;
const HEAD_MULTIPLIER = 2.0;
const LIMB_MULTIPLIER = 0.72;
const INTERMISSION_TIME = 4.0;
const SPAWN_TIME = 0.8;
const RADAR_RANGE = 28;
const BEST_SCORE_KEY = 'tactical-strike-best-score';
const PLAYER_START_X = 0;
const PLAYER_START_Z = 23;

const ENEMY_TYPES = {
  grunt: {
    key: 'grunt',
    label: 'GRUNT',
    hp: 75,
    speed: 3.1,
    scale: 1.0,
    radius: 0.46,
    damage: 6,
    score: 100,
    fireInterval: [1.55, 2.15],
    preferredRange: [10, 15],
    hitBase: 0.42,
    hitFalloff: 0.008,
    colors: {
      armor: 0x28313d,
      cloth: 0x333f4d,
      trim: 0xb43c33,
      accent: 0xff5a4d,
      accentCss: '#ff6257',
      tracer: 0xff7d55
    }
  },
  heavy: {
    key: 'heavy',
    label: 'HEAVY',
    hp: 170,
    speed: 2.15,
    scale: 1.17,
    radius: 0.56,
    damage: 11,
    score: 200,
    fireInterval: [1.85, 2.4],
    preferredRange: [7.5, 11.5],
    hitBase: 0.48,
    hitFalloff: 0.009,
    colors: {
      armor: 0x322d2b,
      cloth: 0x463b31,
      trim: 0xc17b33,
      accent: 0xff9a3c,
      accentCss: '#ff9d43',
      tracer: 0xffa64d
    }
  },
  scout: {
    key: 'scout',
    label: 'SCOUT',
    hp: 48,
    speed: 4.15,
    scale: 0.93,
    radius: 0.42,
    damage: 4,
    score: 125,
    fireInterval: [1.05, 1.5],
    preferredRange: [9, 14],
    hitBase: 0.38,
    hitFalloff: 0.007,
    colors: {
      armor: 0x24323d,
      cloth: 0x294552,
      trim: 0xc29b39,
      accent: 0xffcf4a,
      accentCss: '#ffd257',
      tracer: 0xffd15c
    }
  }
};

/* Titik spawn musuh — tersebar di seluruh arena, di luar perlindungan utama. */
const SPAWN_POINTS = [
  { x: -18.5, z: -2.0 },
  { x: 18.5, z: -2.0 },
  { x: 0.0, z: -19.8 },
  { x: -20.0, z: 2.5 },
  { x: 20.5, z: 2.0 },
  { x: -12.2, z: -19.6 },
  { x: 9.0, z: -19.6 },
  { x: -25.0, z: 1.5 },
  { x: 25.0, z: 1.5 },
  { x: 15.2, z: -12.8 },
  { x: -17.0, z: -13.0 },
  { x: -15.0, z: 20.0 },
  { x: 15.8, z: 0.5 },
  { x: -16.2, z: 5.0 }
];

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const PREVENT_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/* ----------------------------------------------------------------------------
   Utilitas
   -------------------------------------------------------------------------- */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const pad2 = (n) => String(Math.max(0, Math.floor(n))).padStart(2, '0');
const formatScore = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');
const formatTime = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
};

function lerpAngle(current, target, t) {
  let diff = target - current;
  while (diff > Math.PI) diff -= TAU;
  while (diff < -Math.PI) diff += TAU;
  return current + diff * clamp(t, 0, 1);
}

/* ----------------------------------------------------------------------------
   Referensi DOM
   -------------------------------------------------------------------------- */

const ui = {};
const IDS = [
  'game-canvas', 'hud', 'crosshair', 'hitmarker', 'reload-prompt', 'damage-vignette',
  'low-health-vignette', 'damage-dir', 'kill-feed', 'wave-banner', 'wave-kicker',
  'wave-title', 'wave-sub', 'hint-lock', 'hud-score', 'hud-kills', 'hud-wave',
  'hud-hostiles', 'hud-health', 'health-fill', 'health-status', 'vitals-panel',
  'health-bar', 'hud-ammo', 'weapon-panel', 'hud-reserve', 'ammo-pips', 'reload-wrap',
  'reload-percent', 'reload-fill', 'radar', 'mute-btn', 'menu', 'pause', 'gameover',
  'boot-screen', 'boot-loader', 'boot-status', 'boot-error', 'btn-start', 'btn-resume',
  'btn-pause-restart', 'btn-pause-menu', 'btn-retry', 'btn-gameover-menu', 'best-score',
  'pause-score', 'pause-kills', 'pause-wave', 'pause-time', 'final-score', 'final-kills',
  'final-wave', 'final-accuracy', 'final-time', 'new-record'
];

function cacheUI() {
  for (const id of IDS) {
    ui[id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = document.getElementById(id);
  }
  ui.ammoPips = ui.ammoPips || document.getElementById('ammo-pips');
}

/* ----------------------------------------------------------------------------
   State global
   -------------------------------------------------------------------------- */

let THREE = null;
let engineReady = false;
let scene = null;
let camera = null;
let renderer = null;
let canvas = null;

let sharedBoxGeo = null;
let sharedSphereGeo = null;
let sharedCylinderGeo = null;
let sharedPlaneGeo = null;
let sharedBarBackGeo = null;
let sharedBarFillGeo = null;
let sharedRingGeo = null;
let sharedTorusGeo = null;

let flashTexture = null;
let sparkTexture = null;
let holeTexture = null;
let groundTexture = null;
let hazardTexture = null;

let hitMeshesDirty = false;
let menuTime = 0;
let ambientTime = 0;
let lastFrameTime = 0;
let bannerAnim = null;
let damageDirTimeout = 0;
let lockHintWasVisible = false;
let radarSweep = 0;
let radarAccum = 0;
let aimCheckTimer = 0;
let aimOnTarget = false;
let nextEnemyId = 1;
let clipCursor = 0;
let bestScoreBeforeRun = 0;

const colliders = [];
const enemies = [];
const enemyHitMeshes = [];
const beacons = [];
const keys = new Set();
let firing = false;
let dust = null;

const raycaster = { instance: null };
let tmpA = null;
let tmpB = null;
let tmpC = null;
let tmpDir = null;
let tmpRight = null;
let tmpUp = null;

const state = {
  mode: 'boot',
  locked: false,
  time: 0,
  score: 0,
  kills: 0,
  wave: 0,
  waveActive: false,
  intermissionActive: false,
  intermissionT: 0,
  best: 0,
  deathT: 0
};

const player = {
  x: PLAYER_START_X,
  z: PLAYER_START_Z,
  y: 0,
  vx: 0,
  vz: 0,
  vy: 0,
  onGround: true,
  yaw: 0,
  pitch: 0,
  health: 100,
  ammo: MAG_SIZE,
  reserve: START_RESERVE,
  reloading: false,
  reloadT: 0,
  fireCooldown: 0,
  shotsFired: 0,
  shotsHit: 0,
  bobTime: 0,
  bobAmp: 0,
  stepTimer: 0,
  speed: 0,
  moving: false,
  sprinting: false,
  recoilPitch: 0,
  recoilYaw: 0,
  weaponKick: 0,
  bloom: 0,
  shake: 0,
  swayX: 0,
  swayY: 0,
  crosshairGap: 8,
  lastGapCss: '',
  wantJump: false,
  dead: false
};

/* ============================================================================
   SOUND ENGINE — seluruh efek suara disintesis dengan Web Audio API
   ========================================================================== */

const Sound = {
  ctx: null,
  master: null,
  noiseBuf: null,
  ready: false,
  muted: false,
  masterVolume: 0.34,
  lastFootstep: 0,

  init() {
    if (this.ready) {
      this.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterVolume;
      this.master.connect(this.ctx.destination);

      const length = Math.floor(this.ctx.sampleRate * 2);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buffer;
      this.ready = true;
    } catch (error) {
      this.ready = false;
    }
  },

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  },

  suspend() {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  },

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.02);
    }
    document.body.classList.toggle('is-muted', muted);
    if (ui.muteBtn) {
      ui.muteBtn.setAttribute('aria-pressed', String(muted));
      ui.muteBtn.setAttribute('aria-label', muted ? 'Aktifkan suara' : 'Matikan suara');
    }
  },

  toggleMute() {
    this.init();
    this.setMuted(!this.muted);
    if (this.ctx) this.resume();
    if (!this.muted) this.tone({ type: 'triangle', f0: 720, f1: 980, dur: 0.06, gain: 0.05 });
  },

  tone({ type = 'sine', f0 = 440, f1 = f0, dur = 0.1, gain = 0.1, when = 0, attack = 0.006 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, f0), t0);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  },

  noise({ dur = 0.1, gain = 0.2, type = 'lowpass', freq = 1000, freqEnd = 0, q = 0.8, when = 0, attack = 0.003, rate = 1 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = rate;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.04);
  },

  shoot() {
    this.noise({ dur: 0.115, gain: 0.5, type: 'lowpass', freq: 3000, freqEnd: 620, q: 0.7, rate: 0.94 + Math.random() * 0.12 });
    this.noise({ dur: 0.032, gain: 0.18, type: 'highpass', freq: 3400, q: 0.7 });
    this.tone({ type: 'triangle', f0: 170, f1: 50, dur: 0.115, gain: 0.42 });
  },

  dry() {
    this.tone({ type: 'square', f0: 660, f1: 390, dur: 0.035, gain: 0.045 });
    this.noise({ dur: 0.025, gain: 0.05, type: 'highpass', freq: 2400, q: 0.6 });
  },

  hit(headshot) {
    this.tone({ type: 'triangle', f0: 1080, f1: 1420, dur: 0.045, gain: 0.085 });
    if (headshot) {
      this.tone({ type: 'triangle', f0: 1650, f1: 2080, dur: 0.06, gain: 0.085, when: 0.028 });
    }
  },

  kill(headshot) {
    this.tone({ type: 'triangle', f0: 540, f1: 820, dur: 0.09, gain: 0.11 });
    this.tone({ type: 'sine', f0: 170, f1: 92, dur: 0.14, gain: 0.15 });
    if (headshot) this.tone({ type: 'triangle', f0: 1450, f1: 1920, dur: 0.09, gain: 0.075, when: 0.035 });
  },

  enemyShot(dist) {
    const g = clamp(0.17 - dist * 0.0036, 0.035, 0.16);
    this.noise({ dur: 0.085, gain: g * 1.15, type: 'bandpass', freq: 1250, freqEnd: 480, q: 0.9, rate: 0.85 + Math.random() * 0.3 });
    this.tone({ type: 'sawtooth', f0: 210, f1: 72, dur: 0.09, gain: g * 0.55 });
  },

  hurt() {
    this.tone({ type: 'sawtooth', f0: 112, f1: 54, dur: 0.2, gain: 0.15 });
    this.noise({ dur: 0.14, gain: 0.14, type: 'lowpass', freq: 460, q: 0.5 });
  },

  jump() {
    this.tone({ type: 'sine', f0: 165, f1: 245, dur: 0.08, gain: 0.035 });
  },

  land() {
    this.noise({ dur: 0.085, gain: 0.085, type: 'lowpass', freq: 240, q: 0.5, rate: 0.8 });
    this.tone({ type: 'sine', f0: 84, f1: 48, dur: 0.08, gain: 0.07 });
  },

  footstep(sprinting) {
    const now = this.ctx ? this.ctx.currentTime : 0;
    if (now - this.lastFootstep < 0.12) return;
    this.lastFootstep = now;
    this.noise({
      dur: 0.07,
      gain: sprinting ? 0.058 : 0.036,
      type: 'lowpass',
      freq: 290 - Math.random() * 70,
      q: 0.5,
      rate: 0.72 + Math.random() * 0.25
    });
  },

  reloadStart() {
    this.noise({ dur: 0.04, gain: 0.075, type: 'bandpass', freq: 1450, q: 2, rate: 1.1 });
    this.tone({ type: 'triangle', f0: 440, f1: 280, dur: 0.055, gain: 0.045 });
    this.noise({ dur: 0.05, gain: 0.06, type: 'highpass', freq: 2100, q: 1, when: 0.42 });
  },

  reloadEnd() {
    this.noise({ dur: 0.045, gain: 0.09, type: 'bandpass', freq: 1550, q: 2 });
    this.tone({ type: 'triangle', f0: 460, f1: 730, dur: 0.06, gain: 0.06 });
  },

  waveStart() {
    this.tone({ type: 'sawtooth', f0: 210, f1: 330, dur: 0.16, gain: 0.065 });
    this.tone({ type: 'sawtooth', f0: 420, f1: 650, dur: 0.22, gain: 0.06, when: 0.16 });
    this.noise({ dur: 0.32, gain: 0.055, type: 'bandpass', freq: 500, freqEnd: 1900, q: 0.7 });
  },

  waveClear() {
    this.tone({ type: 'triangle', f0: 523, f1: 523, dur: 0.14, gain: 0.065 });
    this.tone({ type: 'triangle', f0: 659, f1: 659, dur: 0.14, gain: 0.065, when: 0.12 });
    this.tone({ type: 'triangle', f0: 784, f1: 784, dur: 0.22, gain: 0.07, when: 0.24 });
    this.noise({ dur: 0.32, gain: 0.04, type: 'bandpass', freq: 1600, freqEnd: 3200, q: 0.7, when: 0.2 });
  },

  gameOver() {
    this.tone({ type: 'sawtooth', f0: 230, f1: 54, dur: 1.05, gain: 0.17 });
    this.tone({ type: 'sine', f0: 116, f1: 40, dur: 1.25, gain: 0.16, when: 0.08 });
    this.noise({ dur: 1.15, gain: 0.13, type: 'lowpass', freq: 850, freqEnd: 130, q: 0.5 });
  },

  click() {
    this.tone({ type: 'triangle', f0: 690, f1: 900, dur: 0.045, gain: 0.05 });
  }
};

/* ============================================================================
   INISIALISASI ENGINE
   ========================================================================== */

function initEngine() {
  canvas = ui.gameCanvas;

  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x6b7c8f, 0.0092);

  camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.045, 260);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  tmpA = new THREE.Vector3();
  tmpB = new THREE.Vector3();
  tmpC = new THREE.Vector3();
  tmpDir = new THREE.Vector3();
  tmpRight = new THREE.Vector3();
  tmpUp = new THREE.Vector3();
  raycaster.instance = new THREE.Raycaster();

  initSharedGeometries();
  createProceduralTextures();
  buildSky();
  buildLights();
  buildArena();
  buildSkyline();
  buildDust();
  initEffects();
  weapon = createWeapon();
  camera.add(weapon.root);

  state.best = loadBestScore();
  ui.bestScore.textContent = formatScore(state.best);

  buildAmmoPips();
  resetPlayerValues();
  updateHUD(true);

  bindEvents();
  setMode('menu');
  drawRadar(0);
  updateAmbient(0);

  lastFrameTime = performance.now();
  requestAnimationFrame(animate);
}

function initSharedGeometries() {
  sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  sharedSphereGeo = new THREE.SphereGeometry(1, 14, 10);
  sharedCylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
  sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);
  sharedBarBackGeo = new THREE.PlaneGeometry(0.94, 0.11);
  sharedBarFillGeo = new THREE.PlaneGeometry(0.9, 0.06);
  sharedBarFillGeo.translate(0.45, 0, 0);
  sharedRingGeo = new THREE.RingGeometry(0.55, 0.73, 36);
  sharedTorusGeo = new THREE.TorusGeometry(1, 0.07, 6, 18);
}

function buildSky() {
  const skyGeo = new THREE.SphereGeometry(200, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x071322) },
      midColor: { value: new THREE.Color(0x394b61) },
      horizonColor: { value: new THREE.Color(0x8796a4) },
      bottomColor: { value: new THREE.Color(0x1a222b) },
      sunColor: { value: new THREE.Color(0xffc58a) },
      sunDir: { value: new THREE.Vector3(-0.52, 0.2, -0.68).normalize() }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
        col = mix(col, topColor, smoothstep(0.22, 0.9, h));
        col = mix(col, bottomColor, smoothstep(0.0, -0.18, d.y));

        float sunDot = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * pow(sunDot, 42.0) * 0.32;
        col += sunColor * pow(sunDot, 480.0) * 1.15;

        vec2 flatDir = normalize(d.xz + vec2(0.0001));
        vec2 flatSun = normalize(sunDir.xz);
        float towardSun = max(dot(flatDir, flatSun), 0.0);
        float glow = exp(-abs(d.y) * 9.0) * pow(towardSun, 4.0);
        col += sunColor * glow * 0.36;

        float haze = exp(-abs(d.y) * 22.0);
        col = mix(col, horizonColor, haze * 0.28 * (1.0 - pow(towardSun, 2.0) * 0.5));

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
}

function buildLights() {
  const hemi = new THREE.HemisphereLight(0xa9c4e4, 0x2c2d2b, 1.25);
  scene.add(hemi);

  const ambient = new THREE.AmbientLight(0x91a2b4, 0.16);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xffd2a2, 2.65);
  sun.position.set(-25, 32, -15);
  sun.target.position.set(0, 0, -3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 100;
  sun.shadow.camera.left = -39;
  sun.shadow.camera.right = 39;
  sun.shadow.camera.top = 39;
  sun.shadow.camera.bottom = -39;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);

  const fill = new THREE.DirectionalLight(0x6d9dd0, 0.5);
  fill.position.set(22, 14, 24);
  fill.target.position.set(0, 1, 0);
  scene.add(fill);
  scene.add(fill.target);
}

/* ============================================================================
   TEKSTUR PROSEDURAL
   ========================================================================== */

function finalizeTexture(texture, { repeatX = 1, repeatY = 1, clampMap = true } = {}) {
  texture.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
  } else if (clampMap) {
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
  }
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return texture;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function createProceduralTextures() {
  flashTexture = makeFlashTexture();
  sparkTexture = makeSparkTexture();
  holeTexture = makeHoleTexture();
  groundTexture = makeGroundTexture();
  hazardTexture = makeHazardTexture();
}

function makeFlashTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.translate(64, 64);

  // Inti cahaya
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, 50);
  core.addColorStop(0, 'rgba(255,255,246,1)');
  core.addColorStop(0.18, 'rgba(255,236,170,0.95)');
  core.addColorStop(0.45, 'rgba(255,168,64,0.55)');
  core.addColorStop(1, 'rgba(255,120,30,0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, 54, 0, TAU);
  ctx.fill();

  // Semburan bintang
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + (i % 2) * 0.22;
    const len = i % 2 === 0 ? 60 : 38;
    ctx.save();
    ctx.rotate(a);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, 'rgba(255,244,200,0.95)');
    g.addColorStop(0.45, 'rgba(255,180,86,0.62)');
    g.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -5.5);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  return new THREE.CanvasTexture(c);
}

function makeSparkTexture() {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,245,215,0.95)');
  g.addColorStop(0.55, 'rgba(255,190,110,0.4)');
  g.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function makeHoleTexture() {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 29);
  g.addColorStop(0, 'rgba(3,5,8,0.98)');
  g.addColorStop(0.28, 'rgba(8,10,13,0.92)');
  g.addColorStop(0.5, 'rgba(24,24,24,0.55)');
  g.addColorStop(0.72, 'rgba(62,58,52,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  // retakan tipis
  ctx.strokeStyle = 'rgba(8,9,11,0.6)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.4;
    ctx.beginPath();
    ctx.moveTo(32 + Math.cos(a) * 8, 32 + Math.sin(a) * 8);
    ctx.lineTo(32 + Math.cos(a + 0.25) * 19, 32 + Math.sin(a + 0.25) * 19);
    ctx.stroke();
  }
  return new THREE.CanvasTexture(c);
}

function makeGroundTexture() {
  const S = 2048;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const px = (v) => ((v + ARENA_HALF) / ARENA_SIZE) * S;

  ctx.fillStyle = '#2b333c';
  ctx.fillRect(0, 0, S, S);

  // Variasi tonal besar
  for (let i = 0; i < 110; i++) {
    const x = rand(0, S);
    const y = rand(0, S);
    const r = rand(70, 420);
    const light = Math.random() < 0.46;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = light ? '96,108,120' : '10,15,21';
    g.addColorStop(0, `rgba(${col},${rand(0.04, 0.1).toFixed(3)})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Bintik aspal
  for (let i = 0; i < 30000; i++) {
    const x = rand(0, S);
    const y = rand(0, S);
    const a = rand(0.025, 0.11);
    ctx.fillStyle = Math.random() < 0.55 ? `rgba(7,11,16,${a.toFixed(3)})` : `rgba(168,184,196,${(a * 0.65).toFixed(3)})`;
    const w = rand(1, 3.6);
    ctx.fillRect(x, y, w, w * rand(0.6, 1.7));
  }

  // Retakan rambut
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    ctx.strokeStyle = `rgba(7,10,14,${rand(0.2, 0.42).toFixed(2)})`;
    let x = rand(0, S);
    let y = rand(0, S);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let j = 0; j < 6; j++) {
      x += rand(-52, 52);
      y += rand(22, 74);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Grid lapangan setiap 4 meter
  ctx.strokeStyle = 'rgba(152,176,192,0.085)';
  ctx.lineWidth = 2;
  for (let m = -28; m <= 28; m += 4) {
    const p = px(m);
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, S);
    ctx.moveTo(0, p);
    ctx.lineTo(S, p);
    ctx.stroke();
  }

  // Grid mayor setiap 12 meter
  ctx.strokeStyle = 'rgba(172,192,206,0.12)';
  ctx.lineWidth = 3.5;
  for (let m = -24; m <= 24; m += 12) {
    const p = px(m);
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, S);
    ctx.moveTo(0, p);
    ctx.lineTo(S, p);
    ctx.stroke();
  }

  // Zona tempur tengah
  ctx.save();
  ctx.translate(px(0), px(0));
  const rOuter = px(9) - px(0);
  const rInner = px(7.1) - px(0);
  ctx.strokeStyle = 'rgba(222,176,76,0.42)';
  ctx.lineWidth = 10;
  ctx.setLineDash([36, 24]);
  ctx.beginPath();
  ctx.arc(0, 0, rOuter, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(222,176,76,0.25)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, rInner, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(222,176,76,0.3)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-96, 0);
  ctx.lineTo(96, 0);
  ctx.moveTo(0, -96);
  ctx.lineTo(0, 96);
  ctx.stroke();
  ctx.fillStyle = 'rgba(222,176,76,0.28)';
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Jalur pendekat dari spawn
  ctx.strokeStyle = 'rgba(226,180,86,0.4)';
  ctx.lineWidth = 11;
  ctx.setLineDash([52, 34]);
  for (const xw of [-3.25, 3.25]) {
    ctx.beginPath();
    ctx.moveTo(px(xw), px(27));
    ctx.lineTo(px(xw), px(8.4));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Pita hazard area spawn
  ctx.save();
  ctx.beginPath();
  ctx.rect(px(-5.4), px(25.2), px(5.4) - px(-5.4), px(27.3) - px(25.2));
  ctx.clip();
  ctx.fillStyle = 'rgba(12,17,22,0.55)';
  ctx.fillRect(px(-5.4), px(25.2), px(5.4) - px(-5.4), px(27.3) - px(25.2));
  ctx.strokeStyle = 'rgba(230,180,74,0.58)';
  ctx.lineWidth = 18;
  const hx = px(-5.4);
  const hy = px(25.2);
  const hw = px(5.4) - px(-5.4);
  const hh = px(27.3) - px(25.2);
  for (let i = -6; i < 20; i++) {
    ctx.beginPath();
    ctx.moveTo(hx + i * 44, hy + hh);
    ctx.lineTo(hx + i * 44 + hh, hy);
    ctx.stroke();
  }
  ctx.restore();

  // Stensil lantai
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '16px';
  ctx.font = '700 116px "Arial Narrow", Impact, "Arial", sans-serif';
  ctx.fillStyle = 'rgba(208,224,234,0.15)';
  ctx.fillText('SECTOR 07', px(0), px(19.4));
  if ('letterSpacing' in ctx) ctx.letterSpacing = '9px';
  ctx.font = '700 44px "Arial Narrow", Arial, sans-serif';
  ctx.fillStyle = 'rgba(208,224,234,0.14)';
  ctx.fillText('TRAINING GROUND // LIVE FIRE', px(0), px(20.7));

  if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
  ctx.font = '700 56px "Arial Narrow", Arial, sans-serif';
  ctx.fillStyle = 'rgba(208,224,234,0.11)';
  ctx.save();
  ctx.translate(px(-23.5), px(-5.2));
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('RESTRICTED ZONE // 07', 0, 0);
  ctx.restore();
  ctx.save();
  ctx.translate(px(25.5), px(7.5));
  ctx.rotate(Math.PI / 2);
  ctx.fillText('B-RANGE // AUTHORIZED ONLY', 0, 0);
  ctx.restore();
  ctx.restore();

  // Tanda sudut
  ctx.strokeStyle = 'rgba(226,180,86,0.3)';
  ctx.lineWidth = 8;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const cx = px(sx * 26.5);
    const cy = px(sy * 26.5);
    ctx.beginPath();
    ctx.moveTo(cx + sx * 90, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * 90);
    ctx.stroke();
  }

  return finalizeTexture(new THREE.CanvasTexture(c));
}

function makeHazardTexture() {
  const c = makeCanvas(256, 64);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d7a63b';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#171c22';
  for (let x = -64; x < 320; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 32, 64);
    ctx.lineTo(x + 80, 0);
    ctx.lineTo(x + 48, 0);
    ctx.closePath();
    ctx.fill();
  }
  // grime
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(12,14,16,${rand(0.04, 0.15).toFixed(2)})`;
    ctx.fillRect(rand(0, 256), rand(0, 64), rand(1, 5), rand(1, 6));
  }
  return finalizeTexture(new THREE.CanvasTexture(c), { repeatX: 1, repeatY: 1, clampMap: false });
}

/* ----------------------------------------------------------------------------
   Tekstur kontainer, peti, jendela, papan nama, skyline
   -------------------------------------------------------------------------- */

const textureCache = new Map();

function makeContainerMaterialSet(colorHex, label) {
  const cacheKey = `container:${colorHex}:${label}`;
  if (textureCache.has(cacheKey)) return textureCache.get(cacheKey);
  const base = '#' + new THREE.Color(colorHex).getHexString();
  const col = new THREE.Color(colorHex);
  const dark = '#' + col.clone().multiplyScalar(0.62).getHexString();
  const light = '#' + col.clone().lerp(new THREE.Color(0xffffff), 0.22).getHexString();

  const makeSideCanvas = (wide) => {
    const W = wide ? 1024 : 512;
    const H = 512;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');

    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);

    // Gelombang corrugated
    const rib = wide ? 24 : 22;
    for (let x = 0; x < W; x += rib) {
      const g = ctx.createLinearGradient(x, 0, x + rib, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.36)');
      g.addColorStop(0.22, 'rgba(255,255,255,0.08)');
      g.addColorStop(0.48, 'rgba(255,255,255,0.2)');
      g.addColorStop(0.72, 'rgba(0,0,0,0.07)');
      g.addColorStop(1, 'rgba(0,0,0,0.38)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, rib, H);
    }

    // Rangka atas/bawah/samping
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, W, 28);
    ctx.fillRect(0, H - 34, W, 34);
    ctx.fillRect(0, 0, 24, H);
    ctx.fillRect(W - 24, 0, 24, H);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, 28, W, 5);
    ctx.fillRect(0, H - 40, W, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(24, 28, W - 48, 3);

    // Casting sudut
    ctx.fillStyle = 'rgba(8,12,16,0.62)';
    for (const [x, y] of [[0, 0], [W - 38, 0], [0, H - 38], [W - 38, H - 38]]) {
      ctx.fillRect(x, y, 38, 38);
    }

    // Pintu pada sisi ujung
    if (!wide) {
      ctx.strokeStyle = 'rgba(5,9,13,0.62)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(W / 2, 30);
      ctx.lineTo(W / 2, H - 36);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(240,244,246,0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 6, 34);
      ctx.lineTo(W / 2 - 6, H - 40);
      ctx.stroke();

      // Batang kunci
      ctx.fillStyle = 'rgba(10,14,18,0.78)';
      for (const x of [W * 0.25, W * 0.39, W * 0.61, W * 0.75]) {
        ctx.fillRect(x - 4, 36, 8, H - 76);
      }
      ctx.fillStyle = dark;
      for (const x of [W * 0.25, W * 0.75]) {
        ctx.fillRect(x - 15, H * 0.48, 30, 12);
      }
    }

    // Cuaca, rust, dan tetesan
    for (let i = 0; i < 30; i++) {
      const x = rand(20, W - 20);
      const y = rand(H * 0.2, H);
      const g = ctx.createLinearGradient(x, y, x + rand(-10, 10), y + rand(40, 170));
      g.addColorStop(0, `rgba(10,15,19,${rand(0.06, 0.16).toFixed(2)})`);
      g.addColorStop(1, 'rgba(10,15,19,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 4, y, rand(3, 12), rand(40, 170));
    }
    for (let i = 0; i < 16; i++) {
      const x = rand(30, W - 30);
      const y = rand(H * 0.68, H - 40);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rand(14, 46));
      g.addColorStop(0, `rgba(128,72,32,${rand(0.16, 0.32).toFixed(2)})`);
      g.addColorStop(1, 'rgba(128,72,32,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 50, y - 50, 100, 100);
    }

    // Stensil
    ctx.save();
    ctx.translate(W / 2, H * 0.45);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) ctx.letterSpacing = wide ? '8px' : '4px';
    ctx.font = `700 ${wide ? 92 : 62}px "Arial Narrow", Impact, Arial, sans-serif`;
    ctx.fillStyle = 'rgba(240,246,248,0.74)';
    ctx.fillText(label, 0, 0);
    if ('letterSpacing' in ctx) ctx.letterSpacing = wide ? '5px' : '2px';
    ctx.font = `700 ${wide ? 25 : 20}px "Arial Narrow", Arial, sans-serif`;
    ctx.fillStyle = 'rgba(240,246,248,0.52)';
    ctx.fillText(wide ? 'TACTICAL LOGISTICS // 22G1' : 'SECTOR 07 // CARGO', 0, wide ? 62 : 46);
    ctx.restore();

    // Label hazard kecil
    ctx.fillStyle = 'rgba(232,184,76,0.82)';
    ctx.fillRect(40, H - 92, wide ? 154 : 132, 34);
    ctx.fillStyle = '#181208';
    ctx.font = '700 20px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('HEAVY LOAD', 54, H - 74);

    // Nomor seri
    ctx.fillStyle = 'rgba(240,246,248,0.42)';
    ctx.font = '700 18px "Courier New", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`TS-${String(colorHex).slice(0, 6).toUpperCase()}`, W - 40, H - 62);

    return c;
  };

  const longMat = new THREE.MeshStandardMaterial({
    map: finalizeTexture(new THREE.CanvasTexture(makeSideCanvas(true))),
    roughness: 0.68,
    metalness: 0.22
  });
  const endMat = new THREE.MeshStandardMaterial({
    map: finalizeTexture(new THREE.CanvasTexture(makeSideCanvas(false))),
    roughness: 0.7,
    metalness: 0.22
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: col.clone().multiplyScalar(0.58),
    roughness: 0.82,
    metalness: 0.18
  });
  const set = { longMat, endMat, roofMat };
  textureCache.set(cacheKey, set);
  return set;
}

function makeCrateMaterial(style) {
  const cacheKey = `crate:${style}`;
  if (textureCache.has(cacheKey)) return textureCache.get(cacheKey);

  const presets = {
    olive: { base: '#5a6748', dark: '#36412f', light: '#7a8763', text: 'AMMO', sub: '7.62 // 30 RDS' },
    wood: { base: '#78634a', dark: '#473a2b', light: '#9b8465', text: 'SUPPLY', sub: 'SECTOR 07' }
  };
  const p = presets[style] || presets.olive;
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = p.base;
  ctx.fillRect(0, 0, 256, 256);

  // Papan / panel
  for (let y = 0; y < 256; y += 42) {
    ctx.fillStyle = `rgba(0,0,0,${rand(0.04, 0.1).toFixed(2)})`;
    ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = `rgba(255,255,255,${rand(0.025, 0.07).toFixed(2)})`;
    ctx.fillRect(0, y + 3, 256, 2);
  }
  const grainCount = style === 'wood' ? 70 : 22;
  for (let i = 0; i < grainCount; i++) {
    ctx.strokeStyle = `rgba(20,14,8,${rand(0.05, 0.16).toFixed(2)})`;
    ctx.lineWidth = rand(0.6, 1.8);
    const y = rand(0, 256);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(80, y + rand(-5, 5), 170, y + rand(-8, 8), 256, y + rand(-3, 3));
    ctx.stroke();
  }

  // Rangka tepi
  ctx.fillStyle = p.dark;
  ctx.fillRect(0, 0, 256, 20);
  ctx.fillRect(0, 236, 256, 20);
  ctx.fillRect(0, 0, 20, 256);
  ctx.fillRect(236, 0, 20, 256);
  ctx.strokeStyle = p.light;
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, 208, 208);
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 216, 216);

  // Diagonal brace
  if (style === 'wood') {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = p.dark;
    ctx.translate(128, 128);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-160, -9, 320, 18);
    ctx.strokeStyle = p.light;
    ctx.lineWidth = 2;
    ctx.strokeRect(-160, -9, 320, 18);
    ctx.restore();
  }

  // Bracket logam sudut
  ctx.fillStyle = 'rgba(18,22,26,0.7)';
  for (const [x, y] of [[8, 8], [220, 8], [8, 220], [220, 220]]) ctx.fillRect(x, y, 28, 28);
  ctx.fillStyle = 'rgba(150,160,165,0.55)';
  for (const [x, y] of [[16, 16], [228, 16], [16, 228], [228, 228]]) ctx.fillRect(x, y, 10, 10);

  // Stensil
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
  ctx.font = '700 42px "Arial Narrow", Impact, Arial, sans-serif';
  ctx.fillStyle = 'rgba(238,240,228,0.8)';
  ctx.fillText(p.text, 128, 118);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
  ctx.font = '700 15px "Arial Narrow", Arial, sans-serif';
  ctx.fillStyle = 'rgba(238,240,228,0.6)';
  ctx.fillText(p.sub, 128, 154);
  ctx.restore();

  // Segel kecil
  ctx.fillStyle = 'rgba(206,158,58,0.85)';
  ctx.fillRect(88, 170, 80, 16);
  ctx.fillStyle = '#1a1408';
  ctx.font = '700 11px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('INSPECTED // 07', 128, 182);

  // Grime
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(14,12,9,${rand(0.03, 0.12).toFixed(2)})`;
    ctx.fillRect(rand(0, 256), rand(0, 256), rand(2, 10), rand(2, 10));
  }

  const mat = new THREE.MeshStandardMaterial({
    map: finalizeTexture(new THREE.CanvasTexture(c)),
    roughness: 0.82,
    metalness: 0.1
  });
  textureCache.set(cacheKey, mat);
  return mat;
}

function makeWindowMaterials() {
  if (textureCache.has('windowMats')) return textureCache.get('windowMats');
  const mats = {
    warm: new THREE.MeshBasicMaterial({ color: 0xffc273, toneMapped: false }),
    warmDim: new THREE.MeshBasicMaterial({ color: 0xd89a55, toneMapped: false }),
    cool: new THREE.MeshBasicMaterial({ color: 0x8fe3ee, toneMapped: false }),
    dark: new THREE.MeshStandardMaterial({ color: 0x132431, roughness: 0.18, metalness: 0.75 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x1b232c, roughness: 0.72, metalness: 0.4 })
  };
  textureCache.set('windowMats', mats);
  return mats;
}

function makeSignTexture(text, opts = {}) {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);
  if (opts.bg !== false) {
    ctx.fillStyle = opts.bg || 'rgba(6, 11, 17, 0.82)';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = opts.border || 'rgba(255, 180, 84, 0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 504, 120);
    ctx.fillStyle = opts.accent || '#ffb454';
    ctx.fillRect(4, 4, 12, 120);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let y = 14; y < 116; y += 12) ctx.fillRect(18, y, 488, 1);
  }
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = opts.spacing || '8px';
  ctx.font = `700 ${opts.size || 62}px "Arial Narrow", Impact, Arial, sans-serif`;
  ctx.fillStyle = opts.color || '#f2f7f9';
  ctx.shadowColor = opts.glow || 'rgba(255, 180, 84, 0.45)';
  ctx.shadowBlur = 12;
  ctx.fillText(text, 266, 68);
  ctx.restore();
  return finalizeTexture(new THREE.CanvasTexture(c));
}

function makeSignMesh(text, width, height, opts = {}) {
  const mat = new THREE.MeshBasicMaterial({
    map: makeSignTexture(text, opts),
    transparent: true,
    depthWrite: false,
    toneMapped: false
  });
  const mesh = new THREE.Mesh(sharedPlaneGeo, mat);
  mesh.scale.set(width, height, 1);
  return mesh;
}

function getSkylineMaterial(variant) {
  const key = `skyline:${variant}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const c = makeCanvas(128, 256);
  const ctx = c.getContext('2d');
  const bases = ['#182330', '#1b2836', '#16202b'];
  ctx.fillStyle = bases[variant % bases.length];
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fillRect(0, 0, 128, 6);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 20; y < 250; y += 24) ctx.fillRect(0, y, 128, 3);
  for (let y = 22; y < 240; y += 18) {
    for (let x = 10; x < 118; x += 16) {
      const r = Math.random();
      if (r < 0.24) ctx.fillStyle = 'rgba(255, 194, 112, 0.82)';
      else if (r < 0.38) ctx.fillStyle = 'rgba(126, 206, 224, 0.68)';
      else if (r < 0.45) ctx.fillStyle = 'rgba(255, 224, 168, 0.42)';
      else continue;
      ctx.fillRect(x, y, 8, 9);
    }
  }
  const tex = finalizeTexture(new THREE.CanvasTexture(c));
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshBasicMaterial({ map: tex, fog: true, color: 0xbfcbd8 });
  textureCache.set(key, mat);
  return mat;
}

/* ============================================================================
   ARENA LATIHAN 3D
   ========================================================================== */

let weapon = null;
let particleSystem = null;
const tracers = [];
const decals = [];
let decalCursor = 0;
let tracerCursor = 0;

function addBoxMesh(parent, mat, sx, sy, sz, px, py, pz, opts = {}) {
  const mesh = new THREE.Mesh(sharedBoxGeo, mat);
  mesh.scale.set(sx, sy, sz);
  mesh.position.set(px, py, pz);
  if (opts.rx) mesh.rotation.x = opts.rx;
  if (opts.ry) mesh.rotation.y = opts.ry;
  if (opts.rz) mesh.rotation.z = opts.rz;
  mesh.castShadow = opts.cast !== false;
  mesh.receiveShadow = opts.receive !== false;
  parent.add(mesh);
  return mesh;
}

function addCollider(cx, cz, w, d, h, tag) {
  const collider = {
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    h,
    tag
  };
  colliders.push(collider);
  return collider;
}

function isCircleFree(x, z, radius) {
  for (const c of colliders) {
    const nx = clamp(x, c.minX, c.maxX);
    const nz = clamp(z, c.minZ, c.maxZ);
    const dx = x - nx;
    const dz = z - nz;
    if (dx * dx + dz * dz < radius * radius) return false;
  }
  return true;
}

function resolveCircleColliders(pos, radius) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (pos.x < c.minX - radius || pos.x > c.maxX + radius || pos.z < c.minZ - radius || pos.z > c.maxZ + radius) continue;
    const nx = clamp(pos.x, c.minX, c.maxX);
    const nz = clamp(pos.z, c.minZ, c.maxZ);
    let dx = pos.x - nx;
    let dz = pos.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= radius * radius) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      const push = radius - d;
      pos.x += (dx / d) * push;
      pos.z += (dz / d) * push;
    } else {
      const left = pos.x - c.minX;
      const right = c.maxX - pos.x;
      const back = pos.z - c.minZ;
      const front = c.maxZ - pos.z;
      const m = Math.min(left, right, back, front);
      if (m === left) pos.x = c.minX - radius;
      else if (m === right) pos.x = c.maxX + radius;
      else if (m === back) pos.z = c.minZ - radius;
      else pos.z = c.maxZ + radius;
    }
  }
}

function buildArena() {
  // Tanah dasar di luar arena
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1a222b, roughness: 1, metalness: 0 });
  const base = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), baseMat);
  base.rotation.x = -Math.PI / 2;
  base.position.y = -0.055;
  scene.add(base);

  // Lantai arena bertekstur
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTexture,
    roughness: 0.93,
    metalness: 0.04
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  buildPerimeter();
  buildBuildings();
  buildContainers();
  buildCrates();
  buildBarriers();
  buildDrums();
}

/* ----------------------------------------------------------------------------
   Tembok perimeter
   -------------------------------------------------------------------------- */

function buildPerimeter() {
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x3c4651, roughness: 0.9, metalness: 0.1 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x232a32, roughness: 0.8, metalness: 0.25 });
  const pilasterMat = new THREE.MeshStandardMaterial({ color: 0x47525e, roughness: 0.86, metalness: 0.12 });

  // Dinding utama (tebal 1m, muka dalam di ±30)
  addBoxMesh(scene, wallMat, 1, 4.4, 62, -30.5, 2.2, 0);
  addBoxMesh(scene, wallMat, 1, 4.4, 62, 30.5, 2.2, 0);
  addBoxMesh(scene, wallMat, 60, 4.4, 1, 0, 2.2, -30.5);
  addBoxMesh(scene, wallMat, 60, 4.4, 1, 0, 2.2, 30.5);

  // Tutup atas
  addBoxMesh(scene, capMat, 1.42, 0.28, 62.5, -30.5, 4.5, 0);
  addBoxMesh(scene, capMat, 1.42, 0.28, 62.5, 30.5, 4.5, 0);
  addBoxMesh(scene, capMat, 60.8, 0.28, 1.42, 0, 4.5, -30.5);
  addBoxMesh(scene, capMat, 60.8, 0.28, 1.42, 0, 4.5, 30.5);

  // Pilaster berirama
  for (const t of [-25, -15, -5, 5, 15, 25]) {
    addBoxMesh(scene, pilasterMat, 0.72, 4.72, 0.36, t, 2.36, -29.82, { cast: false });
    addBoxMesh(scene, pilasterMat, 0.72, 4.72, 0.36, t, 2.36, 29.82, { cast: false });
    addBoxMesh(scene, pilasterMat, 0.36, 4.72, 0.72, -29.82, 2.36, t, { cast: false });
    addBoxMesh(scene, pilasterMat, 0.36, 4.72, 0.72, 29.82, 2.36, t, { cast: false });
  }

  // Pita hazard di sekeliling arena
  hazardTexture.repeat.set(16, 1);
  const hazardMat = new THREE.MeshStandardMaterial({ map: hazardTexture, roughness: 0.8, metalness: 0.08 });
  const addHazardStrip = (x, z, ry) => {
    const strip = new THREE.Mesh(sharedPlaneGeo, hazardMat);
    strip.scale.set(60, 0.46, 1);
    strip.position.set(x, 1.04, z);
    strip.rotation.y = ry;
    strip.receiveShadow = true;
    scene.add(strip);
  };
  addHazardStrip(0, -29.985, 0);
  addHazardStrip(0, 29.985, Math.PI);
  addHazardStrip(-29.985, 0, Math.PI / 2);
  addHazardStrip(29.985, 0, -Math.PI / 2);

  // Lampu sorot dekoratif di atas tembok
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0, toneMapped: false });
  const lampHousing = new THREE.MeshStandardMaterial({ color: 0x1a2027, roughness: 0.6, metalness: 0.5 });
  const addWallLamp = (x, y, z, ry) => {
    addBoxMesh(scene, lampHousing, 0.9, 0.24, 0.28, x, y, z, { ry, cast: false, receive: false });
    addBoxMesh(scene, lampMat, 0.72, 0.07, 0.2, x, y - 0.14, z, { ry, cast: false, receive: false });
  };
  addWallLamp(-18, 4.12, -29.72, 0);
  addWallLamp(18, 4.12, -29.72, 0);
  addWallLamp(-18, 4.12, 29.72, 0);
  addWallLamp(18, 4.12, 29.72, 0);
  addWallLamp(-29.72, 4.12, -18, Math.PI / 2);
  addWallLamp(-29.72, 4.12, 18, Math.PI / 2);
  addWallLamp(29.72, 4.12, -18, -Math.PI / 2);
  addWallLamp(29.72, 4.12, 18, -Math.PI / 2);

  // Collider tembok
  addCollider(-30.5, 0, 1, 62, 4.65, 'wall');
  addCollider(30.5, 0, 1, 62, 4.65, 'wall');
  addCollider(0, -30.5, 60, 1, 4.65, 'wall');
  addCollider(0, 30.5, 60, 1, 4.65, 'wall');
}

/* ----------------------------------------------------------------------------
   Bangunan
   -------------------------------------------------------------------------- */

const BUILDING_CONFIGS = [
  {
    id: 'warehouse',
    x: -20.5, z: -21.5, w: 13, d: 9, h: 7.2,
    wall: 0x4b5664, trim: 0xb58b4a, style: 'warehouse',
    sign: 'GUDANG 04', signY: 6.0, signW: 4.5, signH: 1.05, signSize: 58,
    doorX: 3.5, doorW: 3.2, doorH: 2.95,
    windows: {
      front: { cols: 3, rows: 1, y: 4.95, rowGap: 1.4, winW: 1.15, winH: 0.8, marginX: 2.1 },
      side: { cols: 3, rows: 1, y: 4.95, rowGap: 1.4, winW: 1.1, winH: 0.8, marginZ: 1.6 },
      inward: [1], seed: 3
    },
    roofUnits: [{ x: -3.6, z: -1.8, w: 2.0, d: 1.4, h: 0.9 }, { x: 0.7, z: 2.2, w: 1.4, d: 1.2, h: 0.7 }],
    antennas: [{ x: 4.9, z: 2.8, h: 2.8, color: 0xff4136 }],
    pipes: true
  },
  {
    id: 'office',
    x: 20.0, z: -22.0, w: 11, d: 8.5, h: 6.6,
    wall: 0x3f4b5a, trim: 0x4f9ba8, style: 'office',
    sign: 'KOMANDO', signY: 5.68, signW: 3.85, signH: 0.86, signSize: 58,
    doorX: -3.4, doorW: 1.8, doorH: 2.2,
    windows: {
      front: { cols: 3, rows: 2, y: 3.28, rowGap: 1.32, winW: 1.25, winH: 0.82, marginX: 1.6 },
      side: { cols: 2, rows: 2, y: 3.28, rowGap: 1.32, winW: 1.05, winH: 0.82, marginZ: 1.5 },
      inward: [-1], seed: 5
    },
    roofUnits: [{ x: 2.6, z: 1.2, w: 1.8, d: 1.4, h: 0.8 }, { x: -1.5, z: -2.0, w: 1.2, d: 1.0, h: 0.6 }],
    antennas: [{ x: -4.4, z: -2.2, h: 3.4, color: 0xff4136 }],
    pipes: true
  },
  {
    id: 'command',
    x: 0.0, z: -24.6, w: 7.4, d: 5.0, h: 5.6,
    wall: 0x3b4654, trim: 0xcf9548, style: 'command',
    sign: 'SEKTOR 07', signY: 4.68, signW: 4.3, signH: 0.95, signSize: 60, signSpacing: '10px',
    doorX: 0, doorW: 1.7, doorH: 2.15,
    windows: {
      front: { cols: 3, rows: 1, y: 3.2, rowGap: 1.2, winW: 1.25, winH: 0.8, marginX: 0.8 },
      side: { cols: 1, rows: 1, y: 3.2, rowGap: 1.2, winW: 0.95, winH: 0.72, marginZ: 1.1 },
      inward: [1, -1], seed: 8
    },
    roofUnits: [{ x: -2.2, z: 0.6, w: 1.5, d: 1.2, h: 0.7 }],
    antennas: [{ x: 2.3, z: -1.0, h: 4.2, color: 0xff4136 }, { x: -2.5, z: -1.4, h: 2.1, color: 0xffb454 }],
    pipes: false
  },
  {
    id: 'guardpost',
    x: -23.4, z: 12.0, w: 6.0, d: 5.2, h: 4.4,
    wall: 0x515a63, trim: 0xb58b4a, style: 'guard',
    sign: 'POS JAGA', signY: 3.78, signW: 2.8, signH: 0.5, signSize: 52,
    doorX: 1.5, doorW: 1.35, doorH: 2.15,
    windows: {
      front: { cols: 2, rows: 1, y: 3.15, rowGap: 1.2, winW: 0.9, winH: 0.64, marginX: 1.25 },
      side: { cols: 2, rows: 1, y: 3.15, rowGap: 1.2, winW: 0.85, winH: 0.6, marginZ: 1.2 },
      inward: [1], seed: 11
    },
    roofUnits: [{ x: -1.2, z: 0.4, w: 1.5, d: 1.1, h: 0.65 }],
    antennas: [{ x: 2.0, z: -1.4, h: 2.0, color: 0xff4136 }],
    pipes: true
  },
  {
    id: 'bunker',
    x: 23.2, z: 14.2, w: 6.4, d: 5.0, h: 3.9,
    wall: 0x454f59, trim: 0xc07a3e, style: 'bunker',
    sign: 'BUNKER', signY: 3.33, signW: 2.6, signH: 0.5, signSize: 54,
    doorX: -1.8, doorW: 1.4, doorH: 2.05,
    windows: {
      front: { cols: 2, rows: 1, y: 2.82, rowGap: 1.2, winW: 0.95, winH: 0.34, marginX: 1.2 },
      side: { cols: 2, rows: 1, y: 2.82, rowGap: 1.2, winW: 0.85, winH: 0.32, marginZ: 1.15 },
      inward: [-1], seed: 17
    },
    roofUnits: [{ x: 0.9, z: -0.2, w: 2.0, d: 1.3, h: 0.55 }],
    antennas: [{ x: 2.3, z: 1.6, h: 1.5, color: 0xff4136 }],
    pipes: false
  }
];

function createBuilding(cfg) {
  const winMats = makeWindowMaterials();
  const g = new THREE.Group();
  g.position.set(cfg.x, 0, cfg.z);
  scene.add(g);

  const wallMat = new THREE.MeshStandardMaterial({ color: cfg.wall, roughness: 0.86, metalness: 0.12 });
  const trimMat = new THREE.MeshStandardMaterial({ color: cfg.trim, roughness: 0.58, metalness: 0.3 });
  const roofSlabMat = new THREE.MeshStandardMaterial({ color: 0x252d36, roughness: 0.82, metalness: 0.22 });
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x2b333c, roughness: 0.92, metalness: 0.08 });
  const cornerMat = new THREE.MeshStandardMaterial({ color: 0x36414c, roughness: 0.84, metalness: 0.16 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x27313c, roughness: 0.52, metalness: 0.5 });
  const doorLineMat = new THREE.MeshStandardMaterial({ color: 0x141a21, roughness: 0.6, metalness: 0.4 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x434f5b, roughness: 0.55, metalness: 0.5 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x1a2027, roughness: 0.62, metalness: 0.5 });
  const roofUnitMat = new THREE.MeshStandardMaterial({ color: 0x53606c, roughness: 0.6, metalness: 0.42 });
  const neonMat = new THREE.MeshBasicMaterial({ color: 0x78f2e4, toneMapped: false });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd38c, toneMapped: false });

  const w = cfg.w;
  const d = cfg.d;
  const h = cfg.h;
  const zf = d / 2;

  // Badan utama
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    [wallMat, wallMat, roofSlabMat, wallMat, wallMat, wallMat]
  );
  body.position.y = h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Plint dasar & sabuk aksen
  addBoxMesh(g, plinthMat, w + 0.18, 0.5, d + 0.18, 0, 0.25, 0);
  addBoxMesh(g, trimMat, w + 0.06, 0.2, d + 0.06, 0, 1.38, 0, { cast: false });

  // Pelat atap
  addBoxMesh(g, roofSlabMat, w + 0.5, 0.24, d + 0.5, 0, h + 0.12, 0);
  // Lis atap tipis
  addBoxMesh(g, cornerMat, w + 0.62, 0.1, 0.2, 0, h - 0.1, zf + 0.17, { cast: false });
  addBoxMesh(g, cornerMat, w + 0.62, 0.1, 0.2, 0, h - 0.1, -zf - 0.17, { cast: false });
  addBoxMesh(g, cornerMat, 0.2, 0.1, d + 0.62, w / 2 + 0.17, h - 0.1, 0, { cast: false });
  addBoxMesh(g, cornerMat, 0.2, 0.1, d + 0.62, -w / 2 - 0.17, h - 0.1, 0, { cast: false });

  // Kolom sudut
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBoxMesh(g, cornerMat, 0.38, h, 0.38, sx * (w / 2 - 0.08), h / 2, sz * (d / 2 - 0.08), { cast: false });
    }
  }

  // ---------- Jendela ----------
  const pickWindowMat = (index, seed) => {
    const n = (index * 37 + seed * 53 + 11) % 17;
    if (n < 3) return winMats.dark;
    if (n === 3 || n === 4) return winMats.cool;
    if (n < 7) return winMats.warmDim;
    return winMats.warm;
  };
  const addFrontWindow = (x, y, ww, wh, mat) => {
    addBoxMesh(g, winMats.frame, ww + 0.17, wh + 0.17, 0.06, x, y, zf + 0.035, { cast: false, receive: false });
    addBoxMesh(g, mat, ww, wh, 0.035, x, y, zf + 0.075, { cast: false, receive: false });
    addBoxMesh(g, winMats.frame, 0.055, wh, 0.045, x, y, zf + 0.092, { cast: false, receive: false });
    addBoxMesh(g, cornerMat, ww + 0.28, 0.07, 0.16, x, y - wh / 2 - 0.12, zf + 0.09, { cast: false, receive: false });
  };
  const addSideWindow = (side, zPos, y, ww, wh, mat) => {
    addBoxMesh(g, winMats.frame, 0.06, wh + 0.17, ww + 0.17, side * (w / 2 + 0.035), y, zPos, { cast: false, receive: false });
    addBoxMesh(g, mat, 0.035, wh, ww, side * (w / 2 + 0.075), y, zPos, { cast: false, receive: false });
    addBoxMesh(g, winMats.frame, 0.045, wh, 0.055, side * (w / 2 + 0.092), y, zPos, { cast: false, receive: false });
    addBoxMesh(g, cornerMat, 0.15, 0.07, ww + 0.28, side * (w / 2 + 0.09), y - wh / 2 - 0.12, zPos, { cast: false, receive: false });
  };

  const winCfg = cfg.windows;
  if (winCfg.front) {
    const f = winCfg.front;
    const usable = w - f.marginX * 2;
    for (let r = 0; r < f.rows; r++) {
      for (let c = 0; c < f.cols; c++) {
        const x = -w / 2 + f.marginX + (usable / f.cols) * (c + 0.5);
        const y = f.y + r * f.rowGap;
        addFrontWindow(x, y, f.winW, f.winH, pickWindowMat(r * f.cols + c, winCfg.seed));
      }
    }
  }
  if (winCfg.side) {
    const s = winCfg.side;
    const usable = d - s.marginZ * 2;
    for (const side of winCfg.inward) {
      for (let r = 0; r < s.rows; r++) {
        for (let c = 0; c < s.cols; c++) {
          const zPos = -d / 2 + s.marginZ + (usable / s.cols) * (c + 0.5);
          const y = s.y + r * s.rowGap;
          addSideWindow(side, zPos, y, s.winW, s.winH, pickWindowMat(r * s.cols + c + 23, winCfg.seed));
        }
      }
    }
  }

  // ---------- Pintu ----------
  const dw = cfg.doorW;
  const dh = cfg.doorH;
  const dx = cfg.doorX;
  addBoxMesh(g, cornerMat, dw + 0.3, dh + 0.2, 0.13, dx, (dh + 0.2) / 2, zf + 0.055, { cast: false });
  addBoxMesh(g, doorMat, dw, dh, 0.1, dx, dh / 2, zf + 0.09, { cast: false });
  addBoxMesh(g, darkMetalMat, 0.12, 0.075, 0.05, dx + dw * 0.33, dh * 0.48, zf + 0.14, { cast: false, receive: false });
  if (cfg.style === 'warehouse') {
    for (let sy = 0.3; sy < dh - 0.08; sy += 0.34) {
      addBoxMesh(g, doorLineMat, dw - 0.08, 0.035, 0.03, dx, sy, zf + 0.145, { cast: false, receive: false });
    }
    addBoxMesh(g, trimMat, 0.1, dh * 0.88, 0.045, dx - dw * 0.45, dh * 0.46, zf + 0.148, { cast: false, receive: false });
    addBoxMesh(g, trimMat, 0.1, dh * 0.88, 0.045, dx + dw * 0.45, dh * 0.46, zf + 0.148, { cast: false, receive: false });
  } else {
    addBoxMesh(g, doorLineMat, 0.03, dh - 0.18, 0.03, dx, dh / 2, zf + 0.145, { cast: false, receive: false });
  }
  // Kanopi & lampu pintu
  addBoxMesh(g, cornerMat, dw + 0.6, 0.09, 0.6, dx, dh + 0.52, zf + 0.26);
  addBoxMesh(g, darkMetalMat, 0.52, 0.17, 0.12, dx, dh + 0.31, zf + 0.11, { cast: false, receive: false });
  addBoxMesh(g, lampMat, 0.4, 0.07, 0.04, dx, dh + 0.28, zf + 0.18, { cast: false, receive: false });

  // ---------- Papan nama ----------
  if (cfg.sign) {
    const sign = makeSignMesh(cfg.sign, cfg.signW, cfg.signH, {
      size: cfg.signSize || 58,
      spacing: cfg.signSpacing || '8px',
      accent: cfg.style === 'command' ? '#5eead4' : '#ffb454',
      border: cfg.style === 'command' ? 'rgba(94,234,212,.5)' : 'rgba(255,180,84,.5)',
      glow: cfg.style === 'command' ? 'rgba(94,234,212,.35)' : 'rgba(255,180,84,.4)'
    });
    sign.position.set(cfg.signX || 0, cfg.signY, zf + 0.1);
    sign.renderOrder = 2;
    g.add(sign);
  }

  // ---------- Detail atap ----------
  const roofBase = h + 0.24;
  for (const u of cfg.roofUnits) {
    addBoxMesh(g, roofUnitMat, u.w, u.h, u.d, u.x, roofBase + u.h / 2, u.z);
    addBoxMesh(g, darkMetalMat, u.w * 0.6, 0.035, u.d * 0.6, u.x, roofBase + u.h + 0.018, u.z, { cast: false, receive: false });
    for (let k = -1; k <= 1; k++) {
      addBoxMesh(g, darkMetalMat, u.w * 0.58, 0.025, 0.025, u.x, roofBase + u.h * 0.55 + k * 0.13, u.z + u.d / 2 + 0.012, { cast: false, receive: false });
    }
    addBoxMesh(g, cornerMat, u.w + 0.16, 0.12, u.d + 0.16, u.x, roofBase + 0.06, u.z, { cast: false });
  }
  if (cfg.antennas) {
    for (const a of cfg.antennas) {
      const topY = roofBase + a.h;
      const pole = new THREE.Mesh(sharedCylinderGeo, darkMetalMat);
      pole.scale.set(0.055, a.h, 0.055);
      pole.position.set(a.x, roofBase + a.h / 2, a.z);
      pole.rotation.z = 0.035;
      pole.castShadow = true;
      g.add(pole);
      addBoxMesh(g, metalMat, 0.78, 0.045, 0.045, a.x, roofBase + a.h * 0.68, a.z, { cast: false, receive: false });
      addBoxMesh(g, metalMat, 0.5, 0.045, 0.045, a.x, roofBase + a.h * 0.86, a.z, { cast: false, receive: false });
      addBoxMesh(g, darkMetalMat, 0.26, 0.16, 0.26, a.x, roofBase + 0.08, a.z, { cast: false });
      const beaconMesh = new THREE.Mesh(sharedSphereGeo, new THREE.MeshBasicMaterial({ color: a.color, toneMapped: false }));
      beaconMesh.scale.setScalar(0.13);
      beaconMesh.position.set(a.x + 0.01, topY + 0.06, a.z);
      g.add(beaconMesh);
      beacons.push({ mat: beaconMesh.material, base: new THREE.Color(a.color), phase: rand(0, TAU), speed: rand(2.1, 3.1) });
    }
  }
  if (cfg.pipes) {
    for (const px of [-w / 2 + 0.42, w / 2 - 0.42]) {
      const pipe = new THREE.Mesh(sharedCylinderGeo, metalMat);
      const ph = h - 0.7;
      pipe.scale.set(0.075, ph, 0.075);
      pipe.position.set(px, 0.45 + ph / 2, zf + 0.1);
      pipe.castShadow = true;
      g.add(pipe);
      addBoxMesh(g, metalMat, 0.22, 0.12, 0.2, px, 0.42, zf + 0.08, { cast: false });
      addBoxMesh(g, metalMat, 0.22, 0.12, 0.2, px, h - 0.32, zf + 0.08, { cast: false });
    }
  }

  // ---------- Detail khusus command center ----------
  if (cfg.style === 'command') {
    addBoxMesh(g, neonMat, 0.07, 2.15, 0.05, -1.24, 1.15, zf + 0.08, { cast: false, receive: false });
    addBoxMesh(g, neonMat, 0.07, 2.15, 0.05, 1.24, 1.15, zf + 0.08, { cast: false, receive: false });
    addBoxMesh(g, neonMat, 2.55, 0.055, 0.05, 0, 2.34, zf + 0.08, { cast: false, receive: false });
    addBoxMesh(g, neonMat, 4.8, 0.055, 0.05, 0, 2.7, zf + 0.08, { cast: false, receive: false });
    addBoxMesh(g, neonMat, 0.07, 0.07, 0.05, -2.4, 2.7, zf + 0.08, { cast: false, receive: false });
    addBoxMesh(g, neonMat, 0.07, 0.07, 0.05, 2.4, 2.7, zf + 0.08, { cast: false, receive: false });
    addBoxMesh(g, neonMat, w * 0.66, 0.06, 0.06, 0, h - 0.045, zf + 0.06, { cast: false, receive: false });
    for (const side of cfg.windows.inward) {
      addBoxMesh(g, neonMat, 0.055, 0.06, d * 0.62, side * (w / 2 + 0.075), h - 0.45, 0, { cast: false, receive: false });
    }
  } else {
    // strip aksen tipis di atas pintu
    addBoxMesh(g, trimMat, Math.min(dw + 0.5, w * 0.5), 0.045, 0.04, dx, dh + 0.68, zf + 0.08, { cast: false, receive: false });
  }

  // Collider bangunan
  addCollider(cfg.x, cfg.z, w, d, h + 0.25, 'building');
}

function buildBuildings() {
  for (const cfg of BUILDING_CONFIGS) createBuilding(cfg);
}

/* ----------------------------------------------------------------------------
   Kontainer
   -------------------------------------------------------------------------- */

function createContainer(cx, cz, alongX, stacks, colorHex, label) {
  const set = makeContainerMaterialSet(colorHex, label);
  const L = 6.4;
  const W = 2.6;
  const H = 2.7;
  const step = 2.73;

  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  scene.add(g);

  const geo = new THREE.BoxGeometry(alongX ? L : W, H, alongX ? W : L);
  const mats = alongX
    ? [set.endMat, set.endMat, set.roofMat, set.roofMat, set.longMat, set.longMat]
    : [set.longMat, set.longMat, set.roofMat, set.roofMat, set.endMat, set.endMat];

  for (let i = 0; i < stacks; i++) {
    const mesh = new THREE.Mesh(geo, mats);
    mesh.position.y = H / 2 + i * step;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  }

  // Kait atap tipis agar tumpukan terlihat terkunci
  if (stacks > 1) {
    const lockMat = new THREE.MeshStandardMaterial({ color: 0x1b2229, roughness: 0.6, metalness: 0.5 });
    for (const sx of alongX ? [-L / 2 + 0.35, L / 2 - 0.35] : [-W / 2 + 0.35, W / 2 - 0.35]) {
      for (const sz of alongX ? [-W / 2 + 0.22, W / 2 - 0.22] : [-L / 2 + 0.35, L / 2 - 0.35]) {
        addBoxMesh(g, lockMat, alongX ? 0.26 : 0.2, 0.22, alongX ? 0.2 : 0.26, sx, H + 0.14, sz, { cast: false });
      }
    }
  }

  const totalH = H + (stacks - 1) * step;
  addCollider(cx, cz, alongX ? L : W, alongX ? W : L, totalH, 'container');
}

function buildContainers() {
  createContainer(-9.5, 4.0, true, 2, 0x2c6b73, 'TR-07');
  createContainer(9.6, 5.5, false, 2, 0x8b4634, 'CARGO 4B');
  createContainer(-14.0, -8.0, false, 1, 0x5a6b3c, 'SUPPLY 12');
  createContainer(13.0, -7.5, true, 1, 0x2f4c63, 'SECTOR 07');
  createContainer(-7.5, -14.0, true, 1, 0x7a6a52, 'HARBOR 9');
}

/* ----------------------------------------------------------------------------
   Peti
   -------------------------------------------------------------------------- */

const CRATE_LAYOUT = [
  { x: -4.6, z: 7.1, size: 1.35, stacks: 2, style: 'olive' },
  { x: 4.2, z: 6.0, size: 1.3, stacks: 1, style: 'wood' },
  { x: 10.4, z: -2.3, size: 1.5, stacks: 1, style: 'olive' },
  { x: 12.3, z: -3.3, size: 1.05, stacks: 1, style: 'wood' },
  { x: -2.9, z: -17.6, size: 1.4, stacks: 2, style: 'wood' },
  { x: 4.7, z: -18.1, size: 1.25, stacks: 1, style: 'olive' },
  { x: 17.8, z: 4.5, size: 1.5, stacks: 1, style: 'olive' },
  { x: -18.4, z: 4.2, size: 1.4, stacks: 1, style: 'wood' },
  { x: -10.3, z: 11.2, size: 1.2, stacks: 1, style: 'olive' }
];

function buildCrates() {
  for (const c of CRATE_LAYOUT) {
    const mat = makeCrateMaterial(c.style);
    const g = new THREE.Group();
    g.position.set(c.x, 0, c.z);
    scene.add(g);
    const step = c.size + 0.014;
    for (let i = 0; i < c.stacks; i++) {
      const mesh = new THREE.Mesh(sharedBoxGeo, mat);
      mesh.scale.set(c.size, c.size, c.size);
      mesh.position.y = c.size / 2 + i * step;
      if (i > 0) mesh.rotation.y = i % 2 ? 0.05 : -0.04;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    addCollider(c.x, c.z, c.size, c.size, c.size + (c.stacks - 1) * step, 'crate');
  }
}

/* ----------------------------------------------------------------------------
   Barikade beton (Jersey barrier)
   -------------------------------------------------------------------------- */

const BARRIER_LAYOUT = [
  { x: -3.2, z: 18.0, alongX: true },
  { x: 3.4, z: 15.8, alongX: true },
  { x: 0.0, z: 11.8, alongX: true },
  { x: -7.9, z: 12.4, alongX: false },
  { x: 7.4, z: 12.6, alongX: false },
  { x: 5.6, z: 9.8, alongX: true },
  { x: -3.0, z: 3.6, alongX: true },
  { x: 3.2, z: 0.4, alongX: true },
  { x: -6.6, z: -6.5, alongX: true },
  { x: 6.0, z: -3.0, alongX: true },
  { x: -1.6, z: -11.4, alongX: true },
  { x: 5.5, z: -12.8, alongX: true }
];

function buildBarriers() {
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8b9190, roughness: 0.94, metalness: 0.03 });
  const concreteTopMat = new THREE.MeshStandardMaterial({ color: 0x9aa09e, roughness: 0.94, metalness: 0.03 });
  const barrierHazard = hazardTexture.clone();
  barrierHazard.wrapS = THREE.RepeatWrapping;
  barrierHazard.wrapT = THREE.RepeatWrapping;
  barrierHazard.repeat.set(2.2, 1);
  barrierHazard.needsUpdate = true;
  const hazardMat = new THREE.MeshStandardMaterial({ map: barrierHazard, roughness: 0.78, metalness: 0.08 });
  const midMats = [concreteMat, concreteMat, concreteMat, concreteMat, hazardMat, hazardMat];

  for (const b of BARRIER_LAYOUT) {
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    if (!b.alongX) g.rotation.y = Math.PI / 2;
    scene.add(g);

    addBoxMesh(g, concreteMat, 2.6, 0.4, 0.72, 0, 0.2, 0);
    const mid = new THREE.Mesh(sharedBoxGeo, midMats);
    mid.scale.set(2.6, 0.52, 0.54);
    mid.position.set(0, 0.66, 0);
    mid.castShadow = true;
    mid.receiveShadow = true;
    g.add(mid);
    addBoxMesh(g, concreteTopMat, 2.6, 0.36, 0.4, 0, 1.1, 0);
    // Kaki karet
    addBoxMesh(g, new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.9, metalness: 0.05 }), 0.2, 0.14, 0.76, -1.05, 0.07, 0, { cast: false });
    addBoxMesh(g, new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.9, metalness: 0.05 }), 0.2, 0.14, 0.76, 1.05, 0.07, 0, { cast: false });

    addCollider(b.x, b.z, b.alongX ? 2.6 : 0.74, b.alongX ? 0.74 : 2.6, 1.28, 'barrier');
  }
}

/* ----------------------------------------------------------------------------
   Drum logam
   -------------------------------------------------------------------------- */

const DRUM_LAYOUT = [
  { x: -12.4, z: -16.3, color: 0x3b5b6e },
  { x: -11.5, z: -16.5, color: 0x6a4a3a },
  { x: 12.9, z: -16.2, color: 0x55634b },
  { x: 13.9, z: -16.4, color: 0x3b5b6e },
  { x: -17.9, z: 8.7, color: 0x6a4a3a },
  { x: 17.6, z: 8.9, color: 0x55634b }
];

function buildDrums() {
  const drumGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.15, 18);
  const ringGeo = new THREE.TorusGeometry(0.432, 0.028, 6, 18);
  const bandGeo = new THREE.CylinderGeometry(0.425, 0.425, 0.18, 18, 1, true);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x1a2026, roughness: 0.5, metalness: 0.5 });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0xd7a63b, roughness: 0.64, metalness: 0.2 });

  for (const d of DRUM_LAYOUT) {
    const g = new THREE.Group();
    g.position.set(d.x, 0, d.z);
    scene.add(g);
    const bodyMat = new THREE.MeshStandardMaterial({ color: d.color, roughness: 0.55, metalness: 0.42 });
    const body = new THREE.Mesh(drumGeo, bodyMat);
    body.position.y = 0.575;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    for (const y of [0.3, 0.85]) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      ring.castShadow = true;
      g.add(ring);
    }
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.y = 0.58;
    g.add(band);
    addCollider(d.x, d.z, 0.78, 0.78, 1.16, 'drum');
  }
}

/* ----------------------------------------------------------------------------
   Skyline & debu atmosfer
   -------------------------------------------------------------------------- */

function buildSkyline() {
  const specs = [
    { x: -36, z: -52, w: 14, d: 14, h: 27, m: 0 },
    { x: -18, z: -58, w: 12, d: 12, h: 35, m: 1 },
    { x: 2, z: -60, w: 16, d: 14, h: 23, m: 2 },
    { x: 22, z: -55, w: 13, d: 13, h: 31, m: 0 },
    { x: 42, z: -47, w: 15, d: 15, h: 25, m: 1 },
    { x: -52, z: -34, w: 14, d: 14, h: 21, m: 2 },
    { x: 52, z: -23, w: 14, d: 16, h: 27, m: 0 },
    { x: -58, z: -8, w: 15, d: 15, h: 18, m: 1 },
    { x: 56, z: 5, w: 16, d: 14, h: 20, m: 2 },
    { x: -49, z: 23, w: 13, d: 13, h: 15, m: 0 },
    { x: 45, z: 35, w: 15, d: 15, h: 19, m: 1 },
    { x: -23, z: 51, w: 16, d: 14, h: 17, m: 2 },
    { x: 10, z: 55, w: 14, d: 14, h: 21, m: 0 }
  ];
  for (const s of specs) {
    const mesh = new THREE.Mesh(sharedBoxGeo, getSkylineMaterial(s.m));
    mesh.scale.set(s.w, s.h, s.d);
    mesh.position.set(s.x, s.h / 2 - 0.05, s.z);
    scene.add(mesh);
  }
}

function buildDust() {
  const count = 280;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = rand(-29, 29);
    positions[i * 3 + 1] = rand(0.4, 12);
    positions[i * 3 + 2] = rand(-29, 29);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.075,
    map: sparkTexture,
    color: 0xffe4c0,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  dust = new THREE.Points(geo, mat);
  dust.frustumCulled = false;
  scene.add(dust);
}

function updateAmbient(dt) {
  ambientTime += dt;
  if (dust) dust.rotation.y += dt * 0.004;
  for (const b of beacons) {
    const pulse = Math.pow(0.5 + 0.5 * Math.sin(ambientTime * b.speed + b.phase), 2.2);
    b.mat.color.copy(b.base).multiplyScalar(0.28 + 0.72 * pulse);
  }
}

/* ============================================================================
   EFEK: PARTIKEL, TRACER, DECAL, MUZZLE FLASH
   ========================================================================== */

function initEffects() {
  // ---------- Partikel (Points) ----------
  const max = 220;
  const positions = new Float32Array(max * 3);
  const colors = new Float32Array(max * 3);
  for (let i = 0; i < max; i++) positions[i * 3 + 1] = -100;
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  const mat = new THREE.PointsMaterial({
    size: 0.115,
    map: sparkTexture,
    vertexColors: true,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  particleSystem = {
    max, cursor: 0, points, posAttr, colAttr,
    positions, colors,
    baseColors: new Float32Array(max * 3),
    velocities: new Float32Array(max * 3),
    life: new Float32Array(max),
    maxLife: new Float32Array(max)
  };

  // ---------- Tracer ----------
  const tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
  for (let i = 0; i < 20; i++) {
    const tMat = new THREE.MeshBasicMaterial({
      color: 0xffefc2,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(tracerGeo, tMat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    tracers.push({ mesh, mat: tMat, life: 0, maxLife: 0.08 });
  }

  // ---------- Decal lubang peluru ----------
  const decalGeo = new THREE.PlaneGeometry(0.14, 0.14);
  const decalMat = new THREE.MeshBasicMaterial({
    map: holeTexture,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    toneMapped: false
  });
  for (let i = 0; i < 30; i++) {
    const mesh = new THREE.Mesh(decalGeo, decalMat);
    mesh.visible = false;
    scene.add(mesh);
    decals.push(mesh);
  }
}

function spawnSparks(point, colorHex = 0xffc06a, count = 6, speed = 3.4) {
  const ps = particleSystem;
  if (!ps) return;
  const col = new THREE.Color(colorHex);
  for (let i = 0; i < count; i++) {
    const idx = ps.cursor++ % ps.max;
    const i3 = idx * 3;
    ps.positions[i3] = point.x + rand(-0.05, 0.05);
    ps.positions[i3 + 1] = point.y + rand(-0.05, 0.05);
    ps.positions[i3 + 2] = point.z + rand(-0.05, 0.05);
    const theta = Math.random() * TAU;
    const phi = Math.acos(rand(-0.35, 1));
    const sp = speed * rand(0.25, 1.0);
    ps.velocities[i3] = Math.sin(phi) * Math.cos(theta) * sp;
    ps.velocities[i3 + 1] = Math.cos(phi) * sp + rand(0.2, 1.1);
    ps.velocities[i3 + 2] = Math.sin(phi) * Math.sin(theta) * sp;
    const life = rand(0.18, 0.48);
    ps.life[idx] = life;
    ps.maxLife[idx] = life;
    const dim = rand(0.65, 1.0);
    ps.baseColors[i3] = col.r * dim;
    ps.baseColors[i3 + 1] = col.g * dim;
    ps.baseColors[i3 + 2] = col.b * dim;
    ps.colors[i3] = col.r * dim;
    ps.colors[i3 + 1] = col.g * dim;
    ps.colors[i3 + 2] = col.b * dim;
  }
}

function spawnTracer(start, end, colorHex = 0xffefc2, width = 0.019, life = 0.085) {
  if (!tracers.length) return;
  const t = tracers[tracerCursor++ % tracers.length];
  tmpC.subVectors(end, start);
  const len = tmpC.length();
  if (len < 0.08) return;
  tmpC.multiplyScalar(1 / len);
  t.mesh.position.copy(start).addScaledVector(tmpC, len * 0.5);
  t.mesh.quaternion.setFromUnitVectors(tmpUp.set(0, 1, 0), tmpC);
  t.mesh.scale.set(width, len, width);
  t.mat.color.setHex(colorHex);
  t.mat.opacity = 0.95;
  t.mesh.visible = true;
  t.life = life;
  t.maxLife = life;
}

function spawnDecal(point, normal) {
  if (!decals.length) return;
  const mesh = decals[decalCursor++ % decals.length];
  mesh.position.copy(point).addScaledVector(normal, 0.012);
  mesh.quaternion.setFromUnitVectors(tmpUp.set(0, 0, 1), normal);
  mesh.rotateZ(Math.random() * TAU);
  const s = rand(0.75, 1.25);
  mesh.scale.set(s, s, s);
  mesh.visible = true;
}

function updateParticles(dt) {
  const ps = particleSystem;
  if (!ps) return;
  const { max, positions, velocities, colors, baseColors, life, maxLife } = ps;
  let anyStarted = false;
  for (let i = 0; i < max; i++) {
    if (life[i] <= 0) continue;
    anyStarted = true;
    life[i] -= dt;
    const i3 = i * 3;
    if (life[i] <= 0) {
      life[i] = 0;
      positions[i3 + 1] = -100;
      colors[i3] = colors[i3 + 1] = colors[i3 + 2] = 0;
      continue;
    }
    velocities[i3 + 1] -= 9.8 * dt;
    const drag = Math.max(0, 1 - 2.0 * dt);
    velocities[i3] *= drag;
    velocities[i3 + 1] *= drag;
    velocities[i3 + 2] *= drag;
    positions[i3] += velocities[i3] * dt;
    positions[i3 + 1] += velocities[i3 + 1] * dt;
    positions[i3 + 2] += velocities[i3 + 2] * dt;
    if (positions[i3 + 1] < 0.025) {
      positions[i3 + 1] = 0.025;
      velocities[i3 + 1] *= -0.28;
      velocities[i3] *= 0.6;
      velocities[i3 + 2] *= 0.6;
    }
    const f = Math.pow(life[i] / maxLife[i], 1.35);
    colors[i3] = baseColors[i3] * f;
    colors[i3 + 1] = baseColors[i3 + 1] * f;
    colors[i3 + 2] = baseColors[i3 + 2] * f;
  }
  if (anyStarted) {
    ps.posAttr.needsUpdate = true;
    ps.colAttr.needsUpdate = true;
  }
}

function updateTracers(dt) {
  for (const t of tracers) {
    if (t.life <= 0) continue;
    t.life -= dt;
    if (t.life <= 0) {
      t.life = 0;
      t.mesh.visible = false;
      t.mat.opacity = 0;
    } else {
      t.mat.opacity = (t.life / t.maxLife) * 0.95;
    }
  }
}

function updateMuzzleFlash(dt) {
  if (!weapon) return;
  if (weapon.flashT > 0) {
    weapon.flashT -= dt;
    if (weapon.flashT <= 0) {
      weapon.flashT = 0;
      weapon.flash.visible = false;
      weapon.flashLight.intensity = 0;
    }
  }
}

function updateEffects(dt) {
  updateParticles(dt);
  updateTracers(dt);
  updateMuzzleFlash(dt);
}

function clearEffects() {
  if (particleSystem) {
    const ps = particleSystem;
    for (let i = 0; i < ps.max; i++) {
      ps.life[i] = 0;
      ps.positions[i * 3 + 1] = -100;
      ps.colors[i * 3] = ps.colors[i * 3 + 1] = ps.colors[i * 3 + 2] = 0;
    }
    ps.posAttr.needsUpdate = true;
    ps.colAttr.needsUpdate = true;
  }
  for (const t of tracers) {
    t.life = 0;
    t.mesh.visible = false;
    t.mat.opacity = 0;
  }
  for (const d of decals) d.visible = false;
  if (weapon) {
    weapon.flashT = 0;
    weapon.flash.visible = false;
    weapon.flashLight.intensity = 0;
    weapon.magazine.position.set(weapon.magRest.x, weapon.magRest.y, weapon.magRest.z);
    weapon.magazine.rotation.x = weapon.magRestRotX;
  }
}

/* ============================================================================
   SENJATA MK-7 CARBINE
   ========================================================================== */

function createWeapon() {
  const root = new THREE.Group();
  const gun = new THREE.Group();
  root.add(gun);

  const matMetal = new THREE.MeshStandardMaterial({ color: 0x2e3845, roughness: 0.46, metalness: 0.5 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x151b22, roughness: 0.52, metalness: 0.46 });
  const matPolymer = new THREE.MeshStandardMaterial({ color: 0x222a33, roughness: 0.78, metalness: 0.12 });
  const matAccent = new THREE.MeshStandardMaterial({
    color: 0x5eead4, emissive: 0x2bb8a8, emissiveIntensity: 0.9, roughness: 0.38, metalness: 0.3
  });
  const matGlove = new THREE.MeshStandardMaterial({ color: 0x1a2027, roughness: 0.9, metalness: 0.02 });
  const matSleeve = new THREE.MeshStandardMaterial({ color: 0x2c3934, roughness: 0.95, metalness: 0.02 });

  const box = (parent, mat, sx, sy, sz, px, py, pz, rx = 0, ry = 0, rz = 0, cast = false) => {
    const mesh = new THREE.Mesh(sharedBoxGeo, mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = cast;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };
  const cyl = (parent, mat, radius, length, px, py, pz, rx = Math.PI / 2, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(sharedCylinderGeo, mat);
    mesh.scale.set(radius, length, radius);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  // Receiver
  box(gun, matMetal, 0.105, 0.13, 0.46, 0, 0, 0.02);
  box(gun, matDark, 0.085, 0.065, 0.24, 0, -0.075, 0.0);
  box(gun, matDark, 0.066, 0.026, 0.5, 0, 0.079, 0.02);
  // Gigi rel atas
  for (let i = 0; i < 9; i++) {
    box(gun, matMetal, 0.074, 0.014, 0.028, 0, 0.098, -0.2 + i * 0.06);
  }

  // Handguard
  box(gun, matPolymer, 0.09, 0.086, 0.34, 0, 0.006, -0.37);
  box(gun, matDark, 0.072, 0.02, 0.3, 0, 0.058, -0.37);
  for (const side of [-1, 1]) {
    for (const z of [-0.46, -0.39, -0.32]) {
      box(gun, matDark, 0.006, 0.024, 0.055, side * 0.047, 0.0, z);
    }
    box(gun, matAccent, 0.004, 0.014, 0.17, side * 0.046, 0.034, -0.37);
  }
  // Sling mount
  box(gun, matMetal, 0.025, 0.025, 0.065, 0.056, 0.0, -0.48);

  // Laras & muzzle brake
  cyl(gun, matDark, 0.017, 0.32, 0, 0.01, -0.68);
  cyl(gun, matMetal, 0.03, 0.12, 0, 0.01, -0.87);
  cyl(gun, matDark, 0.035, 0.024, 0, 0.01, -0.922);
  cyl(gun, matDark, 0.027, 0.02, 0, 0.01, -0.85);

  // Stock
  cyl(gun, matDark, 0.022, 0.25, 0, 0.018, 0.35);
  box(gun, matPolymer, 0.082, 0.135, 0.25, 0, -0.02, 0.5);
  box(gun, matPolymer, 0.07, 0.035, 0.2, 0, 0.068, 0.49);
  box(gun, matDark, 0.096, 0.158, 0.036, 0, -0.025, 0.64);
  box(gun, matDark, 0.09, 0.022, 0.09, 0, 0.06, 0.33);

  // Grip & trigger guard
  box(gun, matPolymer, 0.056, 0.16, 0.08, 0, -0.132, 0.112, -0.3, 0, 0);
  box(gun, matAccent, 0.058, 0.014, 0.083, 0, -0.195, 0.13, -0.3, 0, 0);
  box(gun, matDark, 0.018, 0.012, 0.115, 0, -0.095, 0.02);
  box(gun, matDark, 0.018, 0.05, 0.016, 0, -0.075, -0.035);
  box(gun, matMetal, 0.012, 0.042, 0.014, 0, -0.108, 0.04, 0.25, 0, 0);

  // Magazine (bergerak saat reload)
  const mag = new THREE.Group();
  mag.position.set(0, -0.155, -0.03);
  gun.add(mag);
  box(mag, matDark, 0.06, 0.14, 0.1, 0, -0.04, 0, 0.12, 0, 0);
  box(mag, matDark, 0.056, 0.13, 0.095, 0, -0.152, -0.028, 0.3, 0, 0);
  box(mag, matAccent, 0.064, 0.016, 0.1, 0, -0.095, -0.002, 0.2, 0, 0);
  box(mag, matMetal, 0.064, 0.022, 0.104, 0, 0.02, 0, 0.02, 0, 0);

  // Bidikan
  box(gun, matDark, 0.03, 0.026, 0.06, 0, 0.098, -0.47);
  box(gun, matMetal, 0.012, 0.068, 0.014, 0, 0.143, -0.47);
  box(gun, matMetal, 0.032, 0.02, 0.016, 0, 0.172, -0.47);
  box(gun, matDark, 0.06, 0.028, 0.046, 0, 0.112, 0.2);
  box(gun, matMetal, 0.012, 0.03, 0.018, -0.022, 0.139, 0.2);
  box(gun, matMetal, 0.012, 0.03, 0.018, 0.022, 0.139, 0.2);

  // Panel aksen & layar amunisi kecil
  box(gun, matAccent, 0.004, 0.022, 0.15, 0.054, 0.028, 0.01);
  box(gun, matDark, 0.008, 0.044, 0.09, -0.053, 0.04, 0.115);
  box(gun, matAccent, 0.004, 0.026, 0.064, -0.058, 0.04, 0.115);
  box(gun, matMetal, 0.034, 0.022, 0.06, 0, 0.052, 0.285);
  box(gun, matDark, 0.016, 0.03, 0.026, 0, 0.03, 0.26);

  // Tangan & lengan (perspektif orang pertama)
  box(gun, matGlove, 0.092, 0.112, 0.125, 0.004, -0.155, 0.105, -0.3, 0, 0.05);
  box(gun, matDark, 0.094, 0.026, 0.062, 0.004, -0.132, 0.075, -0.3, 0, 0.05);
  box(gun, matGlove, 0.086, 0.082, 0.12, -0.012, -0.032, -0.345, 0.1, 0, 0.12);
  box(gun, matDark, 0.088, 0.022, 0.05, -0.012, -0.006, -0.34, 0.1, 0, 0.12);
  box(gun, matSleeve, 0.105, 0.105, 0.46, 0.075, -0.255, 0.33, 0.44, 0.04, -0.14);
  box(gun, matSleeve, 0.098, 0.098, 0.44, -0.095, -0.17, -0.07, 0.5, 0.05, 0.36);
  box(gun, matDark, 0.108, 0.03, 0.12, 0.062, -0.2, 0.27, 0.44, 0.04, -0.14);
  box(gun, matDark, 0.1, 0.03, 0.09, -0.078, -0.135, -0.005, 0.5, 0.05, 0.36);

  // Muzzle & flash
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.01, -0.95);
  gun.add(muzzle);

  const flashMat = new THREE.MeshBasicMaterial({
    map: flashTexture,
    color: 0xffe2b0,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  const flash = new THREE.Group();
  flash.visible = false;
  const flashGeo = new THREE.PlaneGeometry(1, 1);
  const f1 = new THREE.Mesh(flashGeo, flashMat);
  f1.scale.set(0.5, 0.5, 1);
  f1.renderOrder = 30;
  const f2 = new THREE.Mesh(flashGeo, flashMat);
  f2.scale.set(0.38, 0.38, 1);
  f2.rotation.z = Math.PI / 4;
  f2.renderOrder = 30;
  const f3 = new THREE.Mesh(flashGeo, flashMat);
  f3.scale.set(0.34, 0.58, 1);
  f3.rotation.y = Math.PI / 2;
  f3.renderOrder = 30;
  flash.add(f1, f2, f3);
  muzzle.add(flash);

  const flashLight = new THREE.PointLight(0xffc27a, 0, 14, 2);
  flashLight.position.set(0, 0.05, 0.12);
  muzzle.add(flashLight);

  return {
    root,
    gun,
    muzzle,
    flash,
    flashMat,
    flashLight,
    flashT: 0,
    magazine: mag,
    magRest: new THREE.Vector3(0, -0.155, -0.03),
    magRestRotX: 0,
    basePos: new THREE.Vector3(0.25, -0.2, -0.62),
    baseRot: new THREE.Euler(0.012, 0.03, 0.018)
  };
}

/* ============================================================================
   PEMBAWA STATE PEMAIN, HUD & UMPAN BALIK
   ========================================================================== */

let lastAmmoPips = -1;
let radarContext = null;

function resetPlayerValues() {
  player.x = PLAYER_START_X;
  player.z = PLAYER_START_Z;
  player.y = 0;
  player.vx = 0;
  player.vz = 0;
  player.vy = 0;
  player.onGround = true;
  player.yaw = 0;
  player.pitch = 0;
  player.health = 100;
  player.ammo = MAG_SIZE;
  player.reserve = START_RESERVE;
  player.reloading = false;
  player.reloadT = 0;
  player.fireCooldown = 0;
  player.shotsFired = 0;
  player.shotsHit = 0;
  player.bobTime = 0;
  player.bobAmp = 0;
  player.stepTimer = 0;
  player.speed = 0;
  player.moving = false;
  player.sprinting = false;
  player.recoilPitch = 0;
  player.recoilYaw = 0;
  player.weaponKick = 0;
  player.bloom = 0;
  player.shake = 0;
  player.swayX = 0;
  player.swayY = 0;
  player.crosshairGap = 8;
  player.lastGapCss = '';
  player.wantJump = false;
  player.dead = false;
  aimCheckTimer = 0;
  aimOnTarget = false;
  if (ui.crosshair) {
    ui.crosshair.style.setProperty('--gap', '8px');
    player.lastGapCss = '8.0px';
  }
}

function buildAmmoPips() {
  ui.ammoPips.innerHTML = '';
  for (let i = 0; i < MAG_SIZE; i++) {
    const pip = document.createElement('span');
    pip.className = 'ammo-pip';
    ui.ammoPips.appendChild(pip);
  }
  lastAmmoPips = -1;
}

function updateAmmoPips() {
  if (lastAmmoPips === player.ammo) return;
  lastAmmoPips = player.ammo;
  const pips = ui.ammoPips.children;
  for (let i = 0; i < pips.length; i++) {
    pips[i].classList.toggle('is-spent', i >= player.ammo);
  }
}

function updateHUD(force = false) {
  if (!ui.hud) return;
  const scoreStr = formatScore(state.score);
  if (ui.hudScore.textContent !== scoreStr) ui.hudScore.textContent = scoreStr;

  const killsStr = pad2(state.kills);
  if (ui.hudKills.textContent !== killsStr) ui.hudKills.textContent = killsStr;

  const waveStr = pad2(Math.max(1, state.wave));
  if (ui.hudWave.textContent !== waveStr) ui.hudWave.textContent = waveStr;

  let alive = 0;
  for (const e of enemies) if (!e.dead && !e.removed) alive++;
  const hostilesStr = pad2(alive);
  if (ui.hudHostiles.textContent !== hostilesStr) ui.hudHostiles.textContent = hostilesStr;

  const hp = Math.max(0, Math.ceil(player.health));
  const hpStr = String(hp);
  if (ui.hudHealth.textContent !== hpStr) ui.hudHealth.textContent = hpStr;
  const hpWidth = `${clamp(hp, 0, 100)}%`;
  if (ui.healthFill.style.width !== hpWidth) ui.healthFill.style.width = hpWidth;
  if (force) {
    ui.healthBar.setAttribute('aria-valuenow', String(hp));
  } else {
    ui.healthBar.setAttribute('aria-valuenow', String(hp));
  }
  const critical = hp > 0 && hp <= 30;
  const statusText = hp <= 0 ? 'OFFLINE' : hp <= 30 ? 'KRITIS' : hp <= 60 ? 'TERLUKA' : 'STABIL';
  if (ui.healthStatus.textContent !== statusText) ui.healthStatus.textContent = statusText;
  ui.vitalsPanel.classList.toggle('is-critical', critical);
  document.body.classList.toggle('is-critical', critical);

  const ammoStr = pad2(player.ammo);
  if (ui.hudAmmo.textContent !== ammoStr) {
    ui.hudAmmo.textContent = ammoStr;
    updateAmmoPips();
  }
  const reserveStr = String(player.reserve);
  if (ui.hudReserve.textContent !== reserveStr) ui.hudReserve.textContent = reserveStr;

  ui.weaponPanel.classList.toggle('is-low', player.ammo > 0 && player.ammo <= 8);
  ui.weaponPanel.classList.toggle('is-empty', player.ammo <= 0);
  ui.weaponPanel.classList.toggle('is-reloading', player.reloading);
  ui.reloadPrompt.classList.toggle('show', state.mode === 'playing' && player.ammo <= 0 && !player.reloading);
}

function updateCrosshair(dt) {
  const targetGap = 7
    + (player.moving ? 3.5 : 0)
    + (player.sprinting ? 3 : 0)
    + (player.onGround ? 0 : 9)
    + player.bloom * 7;
  player.crosshairGap = damp(player.crosshairGap, targetGap, 16, dt);
  const gapCss = `${player.crosshairGap.toFixed(1)}px`;
  if (gapCss !== player.lastGapCss) {
    player.lastGapCss = gapCss;
    ui.crosshair.style.setProperty('--gap', gapCss);
  }
}

function showHitmarker(kind) {
  const hm = ui.hitmarker;
  hm.classList.remove('is-hit', 'is-head', 'is-kill');
  void hm.offsetWidth;
  hm.classList.add('is-hit');
  if (kind === 'head') hm.classList.add('is-head');
  else if (kind === 'kill') hm.classList.add('is-kill');
}

function addFeed(text, value = null, classes = []) {
  const item = document.createElement('div');
  item.className = 'feed-item' + (classes.length ? ' ' + classes.join(' ') : '');
  const label = document.createElement('span');
  label.textContent = text;
  item.appendChild(label);
  if (value) {
    const val = document.createElement('b');
    val.textContent = value;
    item.appendChild(val);
  }
  ui.killFeed.appendChild(item);
  while (ui.killFeed.children.length > 5) ui.killFeed.firstElementChild.remove();
  window.setTimeout(() => {
    item.classList.add('is-leaving');
    window.setTimeout(() => item.remove(), 380);
  }, 2600);
}

function showWaveBanner(kicker, title, sub, variant = '') {
  ui.waveKicker.textContent = kicker;
  ui.waveTitle.textContent = title;
  ui.waveSub.textContent = sub;
  ui.waveBanner.classList.remove('is-danger', 'is-clear');
  if (variant === 'danger') ui.waveBanner.classList.add('is-danger');
  else if (variant === 'clear') ui.waveBanner.classList.add('is-clear');

  if (bannerAnim) {
    try { bannerAnim.cancel(); } catch (err) { /* noop */ }
    bannerAnim = null;
  }
  if (typeof ui.waveBanner.animate !== 'function') return;
  bannerAnim = ui.waveBanner.animate([
    { opacity: 0, transform: 'translate(-50%, 16px)' },
    { opacity: 1, transform: 'translate(-50%, 0px)', offset: 0.12 },
    { opacity: 1, transform: 'translate(-50%, 0px)', offset: 0.8 },
    { opacity: 0, transform: 'translate(-50%, -10px)', offset: 1 }
  ], {
    duration: 2900,
    easing: 'cubic-bezier(0.16, 1, 0.3, 1)'
  });
  bannerAnim.onfinish = () => { bannerAnim = null; };
}

function flashDamageUI(sourceEnemy) {
  const v = ui.damageVignette;
  v.classList.remove('is-active');
  void v.offsetWidth;
  v.classList.add('is-active');
  if (!sourceEnemy) return;

  const dx = sourceEnemy.group.position.x - player.x;
  const dz = sourceEnemy.group.position.z - player.z;
  const forwardX = -Math.sin(player.yaw);
  const forwardZ = -Math.cos(player.yaw);
  const rightX = Math.cos(player.yaw);
  const rightZ = -Math.sin(player.yaw);
  const fDot = dx * forwardX + dz * forwardZ;
  const rDot = dx * rightX + dz * rightZ;
  const deg = Math.atan2(rDot, fDot) * 180 / Math.PI;
  ui.damageDir.style.setProperty('--dir', `${deg.toFixed(1)}deg`);
  ui.damageDir.classList.add('is-active');
  window.clearTimeout(damageDirTimeout);
  damageDirTimeout = window.setTimeout(() => ui.damageDir.classList.remove('is-active'), 130);
}

function updateAimTarget(dt) {
  aimCheckTimer -= dt;
  if (aimCheckTimer > 0) return;
  aimCheckTimer = 0.075;
  camera.updateMatrixWorld(true);
  camera.getWorldDirection(tmpDir);
  const origin = camera.position;
  for (const e of enemies) {
    if (!e.dead && !e.removed) e.group.updateMatrixWorld(true);
  }

  let worldT = 150;
  for (const c of colliders) {
    const hit = rayAABB(origin, tmpDir, c, worldT);
    if (hit) worldT = hit.t;
  }
  if (tmpDir.y < -1e-5) {
    const tg = -origin.y / tmpDir.y;
    if (tg > 0 && tg < worldT) {
      const gx = origin.x + tmpDir.x * tg;
      const gz = origin.z + tmpDir.z * tg;
      if (Math.abs(gx) <= ARENA_HALF + 0.05 && Math.abs(gz) <= ARENA_HALF + 0.05) worldT = tg;
    }
  }

  const rc = raycaster.instance;
  rc.set(origin, tmpDir);
  rc.far = worldT + 0.04;
  const hits = rc.intersectObjects(enemyHitMeshes, false);
  let onTarget = false;
  for (const h of hits) {
    const e = h.object.userData.enemy;
    if (e && !e.dead && !e.removed && h.distance <= worldT + 0.04) {
      onTarget = true;
      break;
    }
  }
  if (onTarget !== aimOnTarget) {
    aimOnTarget = onTarget;
    document.body.classList.toggle('is-on-target', onTarget);
  }
}

/* ============================================================================
   GERAKAN PEMAIN, KAMERA, DAN SENJATA
   ========================================================================== */

function resolvePlayerEnemyOverlap() {
  for (const e of enemies) {
    if (e.dead || e.removed || e.spawnT > 0.45) continue;
    const minD = PLAYER_RADIUS + e.radius + 0.06;
    let dx = player.x - e.group.position.x;
    let dz = player.z - e.group.position.z;
    let d = Math.hypot(dx, dz);
    if (d < minD) {
      if (d < 1e-4) {
        dx = 0;
        dz = 1;
        d = 1;
      }
      const push = minD - d;
      player.x += (dx / d) * push;
      player.z += (dz / d) * push;
    }
  }
}

function updatePlayerMovement(dt) {
  player.fireCooldown = Math.max(0, player.fireCooldown - dt);
  player.recoilPitch = damp(player.recoilPitch, 0, 11, dt);
  player.recoilYaw = damp(player.recoilYaw, 0, 11, dt);
  player.weaponKick = damp(player.weaponKick, 0, 13, dt);
  player.bloom = damp(player.bloom, 0, 5.5, dt);
  player.shake = damp(player.shake, 0, 9, dt);
  player.swayX = damp(player.swayX, 0, 10, dt);
  player.swayY = damp(player.swayY, 0, 10, dt);

  let inputF = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  let inputR = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const len = Math.hypot(inputF, inputR);
  if (len > 0) {
    inputF /= len;
    inputR /= len;
  }

  const fwdX = -Math.sin(player.yaw);
  const fwdZ = -Math.cos(player.yaw);
  const rightX = Math.cos(player.yaw);
  const rightZ = -Math.sin(player.yaw);
  const wishX = fwdX * inputF + rightX * inputR;
  const wishZ = fwdZ * inputF + rightZ * inputR;

  const wantsSprint = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && inputF > 0.2 && !player.reloading;
  player.sprinting = wantsSprint && player.onGround && len > 0;
  const maxSpeed = player.reloading ? RELOAD_WALK_SPEED : (player.sprinting ? SPRINT_SPEED : WALK_SPEED);
  const accel = player.onGround ? 14 : 4.5;
  player.vx = damp(player.vx, wishX * maxSpeed, accel, dt);
  player.vz = damp(player.vz, wishZ * maxSpeed, accel, dt);

  if (player.wantJump) {
    if (player.onGround) {
      player.vy = JUMP_SPEED;
      player.onGround = false;
      player.shake = Math.min(1, player.shake + 0.12);
      Sound.jump();
    }
    player.wantJump = false;
  }

  if (!player.onGround) {
    player.vy -= GRAVITY * dt;
    player.y += player.vy * dt;
    if (player.y <= 0) {
      player.y = 0;
      player.vy = 0;
      player.onGround = true;
      player.shake = Math.min(1.2, player.shake + 0.24);
      Sound.land();
    }
  } else {
    player.y = 0;
    player.vy = 0;
  }

  player.x += player.vx * dt;
  player.z += player.vz * dt;
  resolveCircleColliders(player, PLAYER_RADIUS);
  resolvePlayerEnemyOverlap();
  resolveCircleColliders(player, PLAYER_RADIUS);
  player.x = clamp(player.x, -ARENA_HALF + 0.58, ARENA_HALF - 0.58);
  player.z = clamp(player.z, -ARENA_HALF + 0.58, ARENA_HALF - 0.58);

  player.speed = Math.hypot(player.vx, player.vz);
  player.moving = len > 0 && player.speed > 0.45;

  const bobTarget = player.onGround
    ? clamp(player.speed / WALK_SPEED, 0, 1.15) * (player.sprinting ? 1.15 : 0.82)
    : 0;
  player.bobAmp = damp(player.bobAmp, bobTarget, 9, dt);
  if (player.bobAmp > 0.02) {
    player.bobTime += dt * (player.sprinting ? 12.2 : 9.4) * Math.max(0.45, player.speed / WALK_SPEED);
  }

  if (player.onGround && player.moving) {
    player.stepTimer -= dt * (player.sprinting ? 1.5 : 1.0);
    if (player.stepTimer <= 0) {
      Sound.footstep(player.sprinting);
      player.stepTimer = player.sprinting ? 0.3 : 0.42;
    }
  } else if (player.stepTimer > 0.12) {
    player.stepTimer = 0.12;
  }
}

function syncCamera() {
  const rightX = Math.cos(player.yaw);
  const rightZ = -Math.sin(player.yaw);
  const lateralVel = player.vx * rightX + player.vz * rightZ;
  const bobY = Math.sin(player.bobTime * 2) * 0.026 * player.bobAmp;
  const bobX = Math.cos(player.bobTime) * 0.018 * player.bobAmp;
  const sh = player.shake;
  const shakePitch = (Math.random() - 0.5) * 0.014 * sh;
  const shakeYaw = (Math.random() - 0.5) * 0.012 * sh;
  const shakeRoll = (Math.random() - 0.5) * 0.016 * sh;

  camera.position.set(player.x + bobX * rightX, EYE_HEIGHT + player.y + bobY, player.z + bobX * rightZ);
  camera.rotation.set(
    player.pitch + player.recoilPitch + shakePitch,
    player.yaw + player.recoilYaw + shakeYaw,
    -lateralVel * 0.0022 + shakeRoll
  );
}

function updateWeapon(dt) {
  if (!weapon) return;
  const reloadP = player.reloading ? clamp(1 - player.reloadT / RELOAD_TIME, 0, 1) : 0;
  const rs = player.reloading ? Math.sin(reloadP * Math.PI) : 0;
  const bobX = Math.cos(player.bobTime) * 0.011 * player.bobAmp;
  const bobY = Math.abs(Math.sin(player.bobTime)) * 0.012 * player.bobAmp;
  const rightX = Math.cos(player.yaw);
  const rightZ = -Math.sin(player.yaw);
  const lateralVel = player.vx * rightX + player.vz * rightZ;
  const airOffset = player.onGround ? 0 : clamp(player.vy * 0.006, -0.035, 0.045);

  weapon.root.position.set(
    weapon.basePos.x + bobX + player.swayX + rs * 0.035,
    weapon.basePos.y - bobY + player.swayY - player.weaponKick * 0.012 - rs * 0.23 - airOffset * 0.6,
    weapon.basePos.z + player.weaponKick * 0.1
  );
  weapon.root.rotation.set(
    weapon.baseRot.x + player.weaponKick * 0.078 + player.swayY * 2.2 - rs * 0.36 - airOffset,
    weapon.baseRot.y + player.swayX * 2.8 + rs * 0.16,
    weapon.baseRot.z + player.swayX * 1.5 + rs * 0.5 - lateralVel * 0.003
  );

  const magDrop = player.reloading
    ? smoothstep(0.08, 0.28, reloadP) * (1 - smoothstep(0.64, 0.88, reloadP))
    : 0;
  weapon.magazine.position.set(
    weapon.magRest.x,
    weapon.magRest.y - magDrop * 0.36,
    weapon.magRest.z + magDrop * 0.05
  );
  weapon.magazine.rotation.x = weapon.magRestRotX + magDrop * 0.5;
}

function triggerMuzzleFlash() {
  if (!weapon) return;
  weapon.flashT = 0.055;
  weapon.flash.visible = true;
  weapon.flash.rotation.z = Math.random() * TAU;
  const s = rand(0.86, 1.26);
  weapon.flash.scale.setScalar(s);
  weapon.flashLight.intensity = 36;
}

/* ============================================================================
   RELOAD & TEMBAKAN PEMAIN
   ========================================================================== */

function startReload() {
  if (state.mode !== 'playing' || player.dead || player.reloading) return;
  if (player.ammo >= MAG_SIZE) return;
  if (player.reserve <= 0) {
    if (player.ammo > 0) return;
    player.reserve = 15;
    addFeed('AMMO DARURAT DISALURKAN', '+15', ['is-alert']);
  }
  player.reloading = true;
  player.reloadT = RELOAD_TIME;
  ui.weaponPanel.classList.add('is-reloading');
  ui.reloadFill.style.width = '0%';
  ui.reloadPercent.textContent = '0%';
  ui.reloadPrompt.classList.remove('show');
  Sound.reloadStart();
  updateHUD();
}

function finishReload() {
  const need = Math.min(MAG_SIZE - player.ammo, player.reserve);
  player.ammo += need;
  player.reserve -= need;
  player.reloading = false;
  player.reloadT = 0;
  ui.weaponPanel.classList.remove('is-reloading');
  ui.reloadFill.style.width = '0%';
  ui.reloadPercent.textContent = '0%';
  ui.reloadPrompt.classList.remove('show');
  lastAmmoPips = -1;
  Sound.reloadEnd();
  updateHUD();
}

function rayAABB(origin, dir, c, maxT) {
  const mins = [c.minX, 0, c.minZ];
  const maxs = [c.maxX, c.h, c.maxZ];
  const ox = [origin.x, origin.y, origin.z];
  const dx = [dir.x, dir.y, dir.z];
  let tmin = 0.0001;
  let tmax = maxT;
  let axis = -1;
  let sign = 0;
  for (let a = 0; a < 3; a++) {
    const o = ox[a];
    const d = dx[a];
    if (Math.abs(d) < 1e-8) {
      if (o < mins[a] || o > maxs[a]) return null;
      continue;
    }
    let t1 = (mins[a] - o) / d;
    let t2 = (maxs[a] - o) / d;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = a;
      sign = s;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (axis === -1) return null;
  const normal = new THREE.Vector3(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
  return { t: tmin, normal };
}

function tryShoot() {
  if (state.mode !== 'playing' || player.dead || player.reloading) return;
  if (player.fireCooldown > 0) return;

  if (player.ammo <= 0) {
    if (player.reserve <= 0) {
      player.reserve = 15;
      addFeed('AMMO DARURAT DISALURKAN', '+15', ['is-alert']);
      Sound.dry();
      startReload();
      return;
    }
    Sound.dry();
    player.fireCooldown = 0.22;
    ui.reloadPrompt.classList.add('show');
    return;
  }

  player.ammo -= 1;
  player.shotsFired += 1;
  player.fireCooldown = FIRE_INTERVAL;
  player.recoilPitch = Math.min(0.095, player.recoilPitch + 0.0115 + Math.random() * 0.0045);
  player.recoilYaw += (Math.random() - 0.5) * 0.008;
  player.weaponKick = Math.min(1.5, player.weaponKick + 0.82);
  player.bloom = Math.min(1.5, player.bloom + 0.27);
  player.shake = Math.min(1.2, player.shake + 0.28);

  triggerMuzzleFlash();
  Sound.shoot();
  lastAmmoPips = -1;
  updateAmmoPips();

  camera.updateMatrixWorld(true);
  const origin = camera.position;
  camera.getWorldDirection(tmpDir);
  tmpRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
  tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
  const speedSpread = (player.moving ? 0.0022 : 0) + (player.sprinting ? 0.0024 : 0) + (!player.onGround ? 0.008 : 0);
  const spread = 0.0015 + speedSpread + player.bloom * 0.0032;
  const ang = Math.random() * TAU;
  const rad = Math.sqrt(Math.random()) * spread;
  tmpDir.addScaledVector(tmpRight, Math.cos(ang) * rad).addScaledVector(tmpUp, Math.sin(ang) * rad).normalize();

  const muzzlePos = new THREE.Vector3();
  weapon.muzzle.getWorldPosition(muzzlePos);

  // Hit dunia (collider + lantai)
  let worldT = Infinity;
  let worldNormal = null;
  for (const c of colliders) {
    const hit = rayAABB(origin, tmpDir, c, Math.min(worldT, 160));
    if (hit) {
      worldT = hit.t;
      worldNormal = hit.normal;
    }
  }
  if (tmpDir.y < -1e-5) {
    const tg = -origin.y / tmpDir.y;
    if (tg > 0 && tg < worldT) {
      const gx = origin.x + tmpDir.x * tg;
      const gz = origin.z + tmpDir.z * tg;
      if (Math.abs(gx) <= ARENA_HALF + 0.05 && Math.abs(gz) <= ARENA_HALF + 0.05) {
        worldT = tg;
        worldNormal = new THREE.Vector3(0, 1, 0);
      }
    }
  }

  // Hit musuh
  for (const e of enemies) {
    if (!e.dead && !e.removed) e.group.updateMatrixWorld(true);
  }
  const rc = raycaster.instance;
  rc.set(origin, tmpDir);
  rc.far = Math.min(worldT, 160);
  const hits = rc.intersectObjects(enemyHitMeshes, false);
  let enemyHit = null;
  for (const h of hits) {
    const e = h.object.userData.enemy;
    if (e && !e.dead && !e.removed && h.distance <= worldT + 0.03) {
      enemyHit = h;
      break;
    }
  }

  if (enemyHit) {
    const hitEnemy = enemyHit.object.userData.enemy;
    const part = enemyHit.object.userData.part || 'body';
    const mult = part === 'head' ? HEAD_MULTIPLIER : part === 'limb' ? LIMB_MULTIPLIER : 1;
    const falloff = clamp(1 - Math.max(0, enemyHit.distance - 26) * 0.012, 0.78, 1);
    const dmg = Math.max(1, Math.round(BULLET_DAMAGE * mult * falloff));
    player.shotsHit += 1;
    spawnSparks(enemyHit.point, 0xffa25a, 5, 3.0);
    spawnTracer(muzzlePos, enemyHit.point, 0xffefc2, 0.019, 0.08);
    damageEnemy(hitEnemy, dmg, part === 'head');
  } else if (worldT < Infinity) {
    const endPoint = tmpB.copy(origin).addScaledVector(tmpDir, worldT);
    spawnSparks(endPoint, 0xffd08a, 4, 2.6);
    if (worldNormal) spawnDecal(endPoint, worldNormal);
    spawnTracer(muzzlePos, endPoint, 0xffefc2, 0.019, 0.08);
  } else {
    const endPoint = tmpB.copy(origin).addScaledVector(tmpDir, 140);
    spawnTracer(muzzlePos, endPoint, 0xffefc2, 0.019, 0.08);
  }

  if (state.mode === 'playing') updateHUD();
}

/* ============================================================================
   MUSUH — MODEL, AI, SERANGAN
   ========================================================================== */

function buildEnemyModel(enemy) {
  const cfg = enemy.cfg;
  const c = cfg.colors;
  const model = enemy.model;
  enemy.group.add(model);

  const mats = {
    armor: new THREE.MeshStandardMaterial({ color: c.armor, roughness: 0.6, metalness: 0.36 }),
    cloth: new THREE.MeshStandardMaterial({ color: c.cloth, roughness: 0.88, metalness: 0.06 }),
    trim: new THREE.MeshStandardMaterial({ color: c.trim, roughness: 0.56, metalness: 0.3 }),
    accent: new THREE.MeshStandardMaterial({
      color: c.accent, emissive: c.accent, emissiveIntensity: 1.45, roughness: 0.36, metalness: 0.2
    }),
    gun: new THREE.MeshStandardMaterial({ color: 0x141a21, roughness: 0.5, metalness: 0.55 }),
    boot: new THREE.MeshStandardMaterial({ color: 0x101419, roughness: 0.82, metalness: 0.14 })
  };
  enemy.mats = mats;
  enemy.materials.push(...Object.values(mats));

  const addPart = (parent, mat, sx, sy, sz, px, py, pz, opts = {}) => {
    const mesh = new THREE.Mesh(sharedBoxGeo, mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = false;
    if (opts.tag) {
      mesh.userData.enemy = enemy;
      mesh.userData.part = opts.tag;
      enemy.hitMeshes.push(mesh);
    }
    parent.add(mesh);
    return mesh;
  };
  const addSphere = (parent, mat, sx, sy, sz, px, py, pz, opts = {}) => {
    const mesh = new THREE.Mesh(sharedSphereGeo, mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(px, py, pz);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = false;
    if (opts.tag) {
      mesh.userData.enemy = enemy;
      mesh.userData.part = opts.tag;
      enemy.hitMeshes.push(mesh);
    }
    parent.add(mesh);
    return mesh;
  };
  const addCyl = (parent, mat, radius, height, px, py, pz, opts = {}) => {
    const mesh = new THREE.Mesh(sharedCylinderGeo, mat);
    mesh.scale.set(radius, height, radius);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = false;
    if (opts.tag) {
      mesh.userData.enemy = enemy;
      mesh.userData.part = opts.tag;
      enemy.hitMeshes.push(mesh);
    }
    parent.add(mesh);
    return mesh;
  };

  // ---------- Badan ----------
  addPart(model, mats.cloth, 0.46, 0.2, 0.3, 0, 0.93, 0, { tag: 'body' });
  addPart(model, mats.cloth, 0.4, 0.24, 0.27, 0, 1.1, 0, { tag: 'body' });
  addPart(model, mats.trim, 0.49, 0.075, 0.32, 0, 1.2, 0, { tag: 'body' });
  addPart(model, mats.armor, 0.64, 0.44, 0.36, 0, 1.42, 0, { tag: 'body' });
  addPart(model, mats.trim, 0.42, 0.25, 0.05, 0, 1.44, 0.195, { tag: 'body' });
  addPart(model, mats.armor, 0.58, 0.13, 0.38, 0, 1.6, 0, { tag: 'body' });
  addPart(model, mats.accent, 0.13, 0.045, 0.02, -0.13, 1.5, 0.227, { tag: 'body', cast: false });
  addPart(model, mats.gun, 0.05, 0.05, 0.025, 0.12, 1.5, 0.227, { tag: 'body', cast: false });

  // Kantong perlengkapan
  for (const px of [-0.14, 0, 0.14]) {
    addPart(model, mats.trim, 0.115, 0.13, 0.075, px, 1.08, 0.17, { tag: 'body', cast: false });
  }

  // Ransel
  addPart(model, mats.trim, 0.42, 0.42, 0.2, 0, 1.4, -0.27, { tag: 'body' });
  addPart(model, mats.cloth, 0.36, 0.15, 0.22, 0, 1.62, -0.28, { tag: 'body' });
  addPart(model, mats.accent, 0.1, 0.04, 0.02, 0, 1.52, -0.375, { tag: 'body', cast: false });
  addCyl(model, mats.gun, 0.012, 0.36, 0.14, 1.86, -0.29, { rz: 0.12 });
  addSphere(model, mats.accent, 0.032, 0.032, 0.032, 0.162, 2.04, -0.29, { cast: false });

  // Leher
  addCyl(model, mats.cloth, 0.085, 0.13, 0, 1.65, 0, { tag: 'body' });

  // ---------- Kepala ----------
  const head = new THREE.Group();
  head.position.set(0, 1.83, 0);
  model.add(head);
  addSphere(head, mats.armor, 0.195, 0.215, 0.2, 0, 0.02, 0.01, { tag: 'head' });
  addSphere(head, mats.trim, 0.225, 0.135, 0.23, 0, 0.105, 0.005, { tag: 'head' });
  addPart(head, mats.gun, 0.3, 0.075, 0.08, 0, 0.03, 0.16, { tag: 'head', cast: false });
  addPart(head, mats.accent, 0.28, 0.052, 0.045, 0, 0.035, 0.205, { tag: 'head', cast: false });
  addPart(head, mats.gun, 0.18, 0.11, 0.12, 0, -0.085, 0.145, { tag: 'head', cast: false });
  for (const sx of [-1, 1]) {
    addPart(head, mats.trim, 0.055, 0.12, 0.13, sx * 0.2, 0.02, 0, { tag: 'head', cast: false });
  }

  // ---------- Bahu ----------
  for (const sx of [-1, 1]) {
    addPart(model, mats.armor, 0.27, 0.19, 0.36, sx * 0.43, 1.58, 0, { tag: 'limb' });
    addPart(model, mats.trim, 0.29, 0.055, 0.38, sx * 0.43, 1.5, 0, { tag: 'limb', cast: false });
  }

  // ---------- Lengan ----------
  const armR = new THREE.Group();
  armR.position.set(0.42, 1.53, 0);
  armR.rotation.set(-1.04, -0.14, -0.08);
  model.add(armR);
  const armL = new THREE.Group();
  armL.position.set(-0.42, 1.53, 0);
  armL.rotation.set(-1.22, 0.34, 0.26);
  model.add(armL);

  for (const arm of [armR, armL]) {
    addPart(arm, mats.cloth, 0.155, 0.48, 0.18, 0, -0.24, 0, { tag: 'limb' });
    addPart(arm, mats.trim, 0.17, 0.12, 0.2, 0, -0.42, 0.01, { tag: 'limb' });
    addPart(arm, mats.gun, 0.15, 0.12, 0.16, 0, -0.57, 0, { tag: 'limb' });
  }

  // ---------- Senapan musuh ----------
  const gunGroup = new THREE.Group();
  gunGroup.position.set(0.2, 1.32, 0.3);
  model.add(gunGroup);
  addPart(gunGroup, mats.gun, 0.08, 0.115, 0.36, 0, 0, 0.12, { cast: false });
  addPart(gunGroup, mats.trim, 0.07, 0.075, 0.2, 0, 0.005, 0.35, { cast: false });
  addCyl(gunGroup, mats.gun, 0.022, 0.26, 0, 0.018, 0.52, { rx: Math.PI / 2, cast: false });
  addPart(gunGroup, mats.gun, 0.05, 0.16, 0.08, 0, -0.11, 0.07, { rx: 0.22, cast: false });
  addPart(gunGroup, mats.gun, 0.06, 0.1, 0.22, 0, -0.01, -0.12, { cast: false });
  addPart(gunGroup, mats.accent, 0.087, 0.016, 0.13, 0, 0.02, 0.14, { cast: false });
  addPart(gunGroup, mats.gun, 0.05, 0.1, 0.06, 0, -0.09, -0.02, { rx: -0.25, cast: false });

  const muzzleMarker = new THREE.Object3D();
  muzzleMarker.position.set(0.2, 1.338, 1.0);
  model.add(muzzleMarker);

  const flashMat = new THREE.SpriteMaterial({
    map: flashTexture,
    color: c.accent,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const muzzleFlash = new THREE.Sprite(flashMat);
  muzzleFlash.position.set(0.2, 1.34, 1.045);
  muzzleFlash.scale.set(0.8, 0.8, 1);
  muzzleFlash.visible = false;
  model.add(muzzleFlash);
  enemy.materials.push(flashMat);

  // ---------- Kaki ----------
  const legL = new THREE.Group();
  legL.position.set(-0.17, 0.9, 0);
  model.add(legL);
  const legR = new THREE.Group();
  legR.position.set(0.17, 0.9, 0);
  model.add(legR);
  for (const leg of [legL, legR]) {
    addPart(leg, mats.cloth, 0.235, 0.46, 0.26, 0, -0.23, 0, { tag: 'limb' });
    addPart(leg, mats.trim, 0.21, 0.115, 0.26, 0, -0.44, 0.025, { tag: 'limb' });
    addPart(leg, mats.armor, 0.2, 0.36, 0.23, 0, -0.63, 0, { tag: 'limb' });
    addPart(leg, mats.boot, 0.245, 0.16, 0.36, 0, -0.8, 0.055, { tag: 'limb' });
    addPart(leg, mats.gun, 0.25, 0.045, 0.38, 0, -0.858, 0.06, { tag: 'limb', cast: false });
  }

  enemy.parts = { head, armL, armR, legL, legR, gunGroup, muzzleMarker, muzzleFlash };

  // Ring spawn
  const ringMat = new THREE.MeshBasicMaterial({
    color: c.accent,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  const ring = new THREE.Mesh(sharedRingGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.045;
  enemy.group.add(ring);
  enemy.ring = ring;
  enemy.ringMat = ringMat;
  enemy.materials.push(ringMat);
}

function createEnemyBar(enemy) {
  const bar = new THREE.Group();
  const backMat = new THREE.MeshBasicMaterial({ color: 0x04080d, transparent: true, opacity: 0.82, depthWrite: false });
  const fillMat = new THREE.MeshBasicMaterial({ color: enemy.cfg.colors.accent, depthWrite: false, toneMapped: false });
  const back = new THREE.Mesh(sharedBarBackGeo, backMat);
  back.renderOrder = 4;
  const fill = new THREE.Mesh(sharedBarFillGeo, fillMat);
  fill.position.set(-0.45, 0, 0.002);
  fill.renderOrder = 5;
  bar.add(back, fill);
  bar.visible = false;
  bar.renderOrder = 3;
  scene.add(bar);
  enemy.bar = bar;
  enemy.barFill = fill;
  enemy.materials.push(backMat, fillMat);
}

function spawnEnemy(typeKey, point) {
  const cfg = ENEMY_TYPES[typeKey];
  const waveScale = Math.max(0, state.wave - 1);
  const hp = Math.round(cfg.hp * (1 + 0.075 * waveScale));
  const enemy = {
    id: nextEnemyId++,
    type: typeKey,
    cfg,
    group: new THREE.Group(),
    model: new THREE.Group(),
    hp,
    maxHp: hp,
    radius: cfg.radius,
    speed: cfg.speed * (1 + Math.min(0.12, 0.012 * waveScale)),
    baseScale: cfg.scale,
    damage: cfg.damage * (1 + 0.05 * waveScale),
    scoreValue: cfg.score,
    dead: false,
    removed: false,
    spawnT: SPAWN_TIME,
    spawnDuration: SPAWN_TIME,
    yaw: Math.atan2(player.x - point.x, player.z - point.z),
    strafeDir: Math.random() < 0.5 ? -1 : 1,
    strafeTimer: rand(0.8, 2.2),
    fireCooldown: rand(1.15, 2.2),
    meleeCooldown: 0.5,
    losTimer: rand(0, 0.15),
    hasLOS: false,
    walkPhase: rand(0, TAU),
    moveAmp: 0,
    flash: 0,
    shootKick: 0,
    flashT: 0,
    deathT: 0,
    stuckT: 0,
    lunge: 0,
    hitMeshes: [],
    materials: [],
    bar: null,
    barFill: null,
    parts: null,
    ring: null,
    ringMat: null
  };

  enemy.group.position.set(point.x, 0, point.z);
  enemy.group.rotation.order = 'YXZ';
  enemy.group.rotation.y = enemy.yaw;
  enemy.group.scale.setScalar(enemy.baseScale * 0.35);
  buildEnemyModel(enemy);
  scene.add(enemy.group);
  createEnemyBar(enemy);

  enemies.push(enemy);
  for (const mesh of enemy.hitMeshes) enemyHitMeshes.push(mesh);
  return enemy;
}

function removeEnemyHitMeshes(enemy) {
  for (let i = enemyHitMeshes.length - 1; i >= 0; i--) {
    if (enemyHitMeshes[i].userData.enemy === enemy) enemyHitMeshes.splice(i, 1);
  }
}

function removeEnemy(enemy) {
  if (enemy.removed) return;
  enemy.removed = true;
  scene.remove(enemy.group);
  if (enemy.bar) scene.remove(enemy.bar);
  for (const mat of enemy.materials) {
    if (mat && typeof mat.dispose === 'function') mat.dispose();
  }
  enemy.materials.length = 0;
  hitMeshesDirty = true;
}

function cleanupEnemyList() {
  let write = 0;
  for (let i = 0; i < enemies.length; i++) {
    if (!enemies[i].removed) enemies[write++] = enemies[i];
  }
  enemies.length = write;
  if (hitMeshesDirty) {
    for (let i = enemyHitMeshes.length - 1; i >= 0; i--) {
      if (enemyHitMeshes[i].userData.enemy && enemyHitMeshes[i].userData.enemy.removed) enemyHitMeshes.splice(i, 1);
    }
    hitMeshesDirty = false;
  }
}

function clearEnemies() {
  for (let i = enemies.length - 1; i >= 0; i--) removeEnemy(enemies[i]);
  enemies.length = 0;
  enemyHitMeshes.length = 0;
  hitMeshesDirty = false;
}

function hasLineOfSight(from, to) {
  tmpDir.subVectors(to, from);
  const dist = tmpDir.length();
  if (dist < 0.001) return true;
  tmpDir.multiplyScalar(1 / dist);
  for (const c of colliders) {
    const hit = rayAABB(from, tmpDir, c, dist);
    if (hit && hit.t < dist - 0.18) return false;
  }
  return true;
}

function enemyFire(enemy, dist) {
  enemy.group.updateMatrixWorld(true);
  enemy.parts.muzzleMarker.getWorldPosition(tmpA);

  const speedPenalty = (player.sprinting ? 0.09 : 0)
    + (!player.onGround ? 0.07 : 0)
    + (player.speed > 6.2 && player.onGround ? 0.03 : 0);
  const hitChance = clamp(
    enemy.cfg.hitBase - dist * enemy.cfg.hitFalloff + Math.min(0.05, (state.wave - 1) * 0.006) - speedPenalty,
    0.08, 0.55
  );
  const didHit = Math.random() < hitChance;
  const tx = player.x;
  const ty = 1.02 + player.y;
  const tz = player.z;

  if (didHit) {
    tmpB.set(tx + rand(-0.2, 0.2), ty + rand(-0.25, 0.25), tz + rand(-0.2, 0.2));
  } else {
    const ang = Math.random() * TAU;
    const off = rand(0.7, 1.25);
    tmpB.set(tx + Math.cos(ang) * off, ty + rand(-0.25, 0.3), tz + Math.sin(ang) * off);
    if (Math.random() < 0.35) tmpB.y = ty + rand(0.95, 1.35);
  }

  spawnTracer(tmpA, tmpB, enemy.cfg.colors.tracer, 0.02, 0.095);
  enemy.flashT = 0.055;
  enemy.parts.muzzleFlash.visible = true;
  enemy.parts.muzzleFlash.material.rotation = Math.random() * TAU;
  const fs = rand(0.6, 0.95);
  enemy.parts.muzzleFlash.scale.set(fs, fs, 1);
  enemy.shootKick = 1;
  Sound.enemyShot(dist);

  if (didHit) {
    applyDamage(Math.max(1, Math.round(enemy.damage)), enemy);
  }
}

function updateEnemies(dt) {
  const px = player.x;
  const pz = player.z;
  const targetY = 1.02 + player.y;

  for (const e of enemies) {
    if (e.removed) continue;

    if (e.dead) {
      e.deathT += dt;
      const f = clamp(e.deathT / 0.42, 0, 1);
      const ease = 1 - Math.pow(1 - f, 3);
      e.group.rotation.x = -ease * Math.PI * 0.5;
      if (e.deathT > 1.45) {
        const sink = clamp((e.deathT - 1.45) / 0.8, 0, 1);
        e.group.position.y = -sink * 0.55;
      }
      if (e.deathT > 2.25) removeEnemy(e);
      continue;
    }

    // Kilau saat terkena tembakan
    if (e.flash > 0) e.flash = Math.max(0, e.flash - dt * 7.5);
    const f = e.flash;
    e.mats.armor.emissive.setRGB(f * 0.85, f * 0.8, f * 0.72);
    e.mats.cloth.emissive.setRGB(f * 0.55, f * 0.55, f * 0.52);
    e.mats.trim.emissive.setRGB(f * 0.65, f * 0.45, f * 0.28);
    if (e.flashT > 0) {
      e.flashT -= dt;
      if (e.flashT <= 0) {
        e.flashT = 0;
        e.parts.muzzleFlash.visible = false;
      }
    }
    e.shootKick = damp(e.shootKick, 0, 14, dt);
    if (e.lunge > 0) e.lunge = Math.max(0, e.lunge - dt * 1.6);

    const ex = e.group.position.x;
    const ez = e.group.position.z;
    const dx = px - ex;
    const dz = pz - ez;
    const dist = Math.hypot(dx, dz) || 0.0001;

    // Menghadap pemain
    const wantYaw = Math.atan2(dx, dz);
    e.yaw = lerpAngle(e.yaw, wantYaw, 1 - Math.exp(-7 * dt));
    e.group.rotation.y = e.yaw;

    // Animasi & skala spawn
    if (e.spawnT > 0) {
      e.spawnT = Math.max(0, e.spawnT - dt);
      const grow = 1 - e.spawnT / e.spawnDuration;
      const es = 1 - Math.pow(1 - grow, 3);
      e.group.scale.setScalar(e.baseScale * (0.35 + 0.65 * es));
      if (e.ring) {
        e.ring.scale.setScalar(1 + grow * 1.9);
        e.ringMat.opacity = Math.max(0, 0.85 * (1 - grow * grow));
        if (e.spawnT <= 0) e.ring.visible = false;
      }
      if (e.bar) e.bar.visible = false;
      continue;
    }
    if (e.group.scale.x !== e.baseScale) e.group.scale.setScalar(e.baseScale);

    // Cek garis pandang berkala
    e.losTimer -= dt;
    if (e.losTimer <= 0) {
      tmpB.set(ex, 1.62 * e.baseScale + Math.max(0, e.group.position.y), ez);
      tmpC.set(px, targetY, pz);
      e.hasLOS = hasLineOfSight(tmpB, tmpC);
      e.losTimer = rand(0.16, 0.24);
    }

    // Timer
    e.fireCooldown = Math.max(0, e.fireCooldown - dt);
    e.meleeCooldown = Math.max(0, e.meleeCooldown - dt);
    e.strafeTimer -= dt;
    if (e.strafeTimer <= 0) {
      e.strafeDir *= -1;
      e.strafeTimer = rand(1.3, 2.7);
    }

    const [minRange, maxRange] = e.cfg.preferredRange;
    let fwd = 0.06;
    let sideFactor = 0.58;
    if (!e.hasLOS) {
      fwd = 0.95;
      sideFactor = 0.36;
    } else if (dist > maxRange) {
      fwd = 1;
      sideFactor = 0.3;
    } else if (dist < minRange) {
      fwd = -0.8;
      sideFactor = 0.5;
    }
    if (dist < 2.6) {
      fwd = Math.min(fwd, -0.22);
      sideFactor *= 0.45;
    }

    const toX = dx / dist;
    const toZ = dz / dist;
    const perpX = -toZ;
    const perpZ = toX;
    let mvx = (toX * fwd + perpX * e.strafeDir * sideFactor) * e.speed;
    let mvz = (toZ * fwd + perpZ * e.strafeDir * sideFactor) * e.speed;

    // Pemisahan dari musuh lain
    for (const other of enemies) {
      if (other === e || other.dead || other.removed || other.spawnT > 0.3) continue;
      const ox = e.group.position.x - other.group.position.x;
      const oz = e.group.position.z - other.group.position.z;
      const od2 = ox * ox + oz * oz;
      const want = e.radius + other.radius + 0.38;
      if (od2 > 0.0001 && od2 < want * want) {
        const od = Math.sqrt(od2);
        const push = (want - od) * 2.4;
        mvx += (ox / od) * push;
        mvz += (oz / od) * push;
      }
    }

    const oldX = e.group.position.x;
    const oldZ = e.group.position.z;
    e.group.position.x += mvx * dt;
    e.group.position.z += mvz * dt;
    resolveCircleColliders(e.group.position, e.radius);

    // Tidak menembus pemain
    {
      let ddx = e.group.position.x - px;
      let ddz = e.group.position.z - pz;
      let dd = Math.hypot(ddx, ddz);
      const minD = e.radius + PLAYER_RADIUS + 0.2;
      if (dd < minD) {
        if (dd < 1e-4) {
          ddx = 0;
          ddz = 1;
          dd = 1;
        }
        const push = minD - dd;
        e.group.position.x += (ddx / dd) * push;
        e.group.position.z += (ddz / dd) * push;
        resolveCircleColliders(e.group.position, e.radius);
      }
    }

    const moved = Math.hypot(e.group.position.x - oldX, e.group.position.z - oldZ);
    const movedSpeed = moved / Math.max(dt, 0.0001);
    const intended = Math.hypot(mvx, mvz);
    if (!e.hasLOS && intended > 0.4 && movedSpeed < intended * 0.3) {
      e.stuckT += dt;
      if (e.stuckT > 0.35) {
        e.strafeDir *= -1;
        e.strafeTimer = rand(1.1, 1.9);
        e.stuckT = 0;
      }
    } else if (e.stuckT > 0) {
      e.stuckT = Math.max(0, e.stuckT - dt * 0.5);
    }

    // Animasi jalan
    const targetAmp = movedSpeed > 0.35 ? clamp(movedSpeed / 2.8, 0, 1) : 0;
    e.moveAmp = damp(e.moveAmp, targetAmp, 8, dt);
    e.walkPhase += dt * (4.2 + movedSpeed * 1.7);
    const swing = Math.sin(e.walkPhase) * 0.62 * e.moveAmp;
    const p = e.parts;
    p.legL.rotation.x = swing;
    p.legR.rotation.x = -swing;
    p.armL.rotation.x = -1.22 + swing * 0.08 - e.shootKick * 0.1;
    p.armR.rotation.x = -1.04 - swing * 0.07 - e.shootKick * 0.14;
    e.model.position.y = Math.abs(Math.sin(e.walkPhase)) * 0.035 * e.moveAmp;
    e.model.rotation.z = Math.sin(e.walkPhase) * 0.018 * e.moveAmp;
    e.model.position.z = e.lunge - e.shootKick * 0.02;
    p.gunGroup.position.z = 0.3 - e.shootKick * 0.06;

    // Bilah kesehatan
    if (e.bar) {
      const show = e.hp < e.maxHp;
      e.bar.visible = show;
      if (show) {
        e.bar.position.set(e.group.position.x, Math.max(0, e.group.position.y) + 2.31 * e.baseScale + 0.08, e.group.position.z);
        e.bar.quaternion.copy(camera.quaternion);
        e.barFill.scale.x = clamp(e.hp / e.maxHp, 0, 1);
      }
    }

    if (state.mode !== 'playing') break;

    // Serangan
    if (e.fireCooldown <= 0 && dist < 34) {
      tmpB.set(e.group.position.x, 1.62 * e.baseScale, e.group.position.z);
      tmpC.set(px, targetY, pz);
      e.hasLOS = hasLineOfSight(tmpB, tmpC);
      e.losTimer = rand(0.16, 0.24);
      if (e.hasLOS) {
        if (dist < 2.15) {
          if (e.meleeCooldown <= 0) {
            e.meleeCooldown = 1.15;
            e.fireCooldown = Math.max(e.fireCooldown, 0.4);
            e.shootKick = 1;
            e.lunge = 0.17;
            Sound.enemyShot(dist);
            applyDamage(Math.max(1, Math.round(e.damage * 1.55)), e);
          }
        } else {
          enemyFire(e, dist);
          e.fireCooldown = rand(e.cfg.fireInterval[0], e.cfg.fireInterval[1]);
        }
      }
    }

    if (state.mode !== 'playing') break;
  }

  cleanupEnemyList();
}

function applyDamage(amount, sourceEnemy) {
  if (state.mode !== 'playing' || player.dead) return;
  player.health = Math.max(0, player.health - amount);
  Sound.hurt();
  flashDamageUI(sourceEnemy);
  player.shake = Math.min(1.4, player.shake + 0.55);
  if (player.health <= 0) {
    triggerGameOver();
    return;
  }
  updateHUD();
}

function damageEnemy(enemy, dmg, headshot) {
  if (enemy.dead) return;
  enemy.hp -= dmg;
  enemy.flash = 1;
  const killed = enemy.hp <= 0;
  if (killed) killEnemy(enemy, headshot);
  if (headshot) {
    showHitmarker('head');
    if (killed) Sound.kill(true);
    else Sound.hit(true);
  } else if (killed) {
    showHitmarker('kill');
    Sound.kill(false);
  } else {
    showHitmarker('hit');
    Sound.hit(false);
  }
}

function killEnemy(enemy, headshot) {
  if (enemy.dead) return;
  enemy.dead = true;
  enemy.deathT = 0;
  enemy.hp = 0;
  enemy.flash = 0;
  enemy.flashT = 0;
  if (enemy.bar) enemy.bar.visible = false;
  if (enemy.ring) enemy.ring.visible = false;
  if (enemy.parts && enemy.parts.muzzleFlash) enemy.parts.muzzleFlash.visible = false;
  removeEnemyHitMeshes(enemy);

  state.kills += 1;
  const gain = enemy.scoreValue + (headshot ? 50 : 0);
  state.score += gain;
  player.reserve = Math.min(MAX_RESERVE, player.reserve + 8);
  addFeed(`${enemy.cfg.label} DINETRALISASI${headshot ? ' · HEADSHOT' : ''}`, `+${gain}`, headshot ? ['is-head'] : []);

  tmpA.set(enemy.group.position.x, 1.25 * enemy.baseScale, enemy.group.position.z);
  spawnSparks(tmpA, enemy.cfg.colors.accent, 12, 4.4);
  updateHUD();
  checkWaveClear();
}

function checkWaveClear() {
  if (state.mode !== 'playing' || !state.waveActive || state.intermissionActive) return;
  for (const e of enemies) {
    if (!e.dead && !e.removed) return;
  }
  beginIntermission();
}

function beginIntermission() {
  if (!state.waveActive || state.intermissionActive) return;
  state.waveActive = false;
  state.intermissionActive = true;
  state.intermissionT = INTERMISSION_TIME;

  const bonus = 200 + state.wave * 100;
  state.score += bonus;
  const healed = Math.min(25, 100 - player.health);
  player.health += healed;
  const reserveBefore = player.reserve;
  player.reserve = Math.min(MAX_RESERVE, player.reserve + 45);
  const ammoAdded = player.reserve - reserveBefore;

  addFeed(`GELOMBANG ${pad2(state.wave)} DIBERSIHKAN`, `+${bonus}`);
  const supplyParts = [];
  if (healed > 0) supplyParts.push(`+${Math.round(healed)} HP`);
  if (ammoAdded > 0) supplyParts.push(`+${ammoAdded} AMMO`);
  if (supplyParts.length) addFeed(`PASOKAN TAKTIS · ${supplyParts.join(' · ')}`, null);

  Sound.waveClear();
  const supplySub = supplyParts.length ? `  •  ${supplyParts.join('  •  ')}` : '';
  showWaveBanner('// SEKTOR AMAN', `GELOMBANG ${pad2(state.wave)} DIBERSIHKAN`, `+${bonus} BONUS SKOR${supplySub}`, 'clear');
  updateHUD();
}

function updateWave(dt) {
  if (!state.intermissionActive) return;
  state.intermissionT -= dt;
  if (state.intermissionT <= 0) {
    state.intermissionT = 0;
    state.intermissionActive = false;
    state.wave += 1;
    startWave(state.wave);
  }
}

function chooseSpawnPoints(count) {
  const valid = SPAWN_POINTS.filter((p) => isCircleFree(p.x, p.z, 0.95));
  const pool = valid
    .map((p) => ({ x: p.x, z: p.z, d: Math.hypot(p.x - player.x, p.z - player.z), r: Math.random() }))
    .filter((p) => p.d > 8.5)
    .sort((a, b) => (b.d + b.r * 7) - (a.d + a.r * 7));
  const chosen = [];
  for (const p of pool) {
    if (chosen.length >= count) break;
    if (chosen.every((c) => Math.hypot(c.x - p.x, c.z - p.z) > 2.1)) chosen.push(p);
  }
  if (chosen.length < count) {
    for (const p of pool) {
      if (chosen.length >= count) break;
      if (!chosen.some((c) => c.x === p.x && c.z === p.z)) chosen.push(p);
    }
  }
  if (chosen.length < count) {
    for (const p of valid) {
      if (chosen.length >= count) break;
      if (!chosen.some((c) => c.x === p.x && c.z === p.z)) chosen.push({ x: p.x, z: p.z });
    }
  }
  let guard = 0;
  while (chosen.length < count && valid.length > 0 && guard++ < 50) {
    const base = valid[chosen.length % valid.length];
    const ang = Math.random() * TAU;
    const r = rand(1.1, 2.2);
    const x = base.x + Math.cos(ang) * r;
    const z = base.z + Math.sin(ang) * r;
    if (isCircleFree(x, z, 0.7) && chosen.every((c) => Math.hypot(c.x - x, c.z - z) > 1.15)) {
      chosen.push({ x, z });
    }
  }
  return chosen;
}

function startWave(n) {
  cleanupEnemyList();
  state.wave = n;
  state.waveActive = true;
  state.intermissionActive = false;
  state.intermissionT = 0;

  const total = Math.min(5 + n, 10);
  let heavy = n === 1 ? 1 : Math.min(3, Math.floor(n / 2));
  let scout = n === 1 ? 1 : Math.min(3, 1 + Math.floor((n - 1) / 2));
  if (heavy + scout > total - 1) scout = Math.max(0, total - 1 - heavy);
  const grunt = total - heavy - scout;

  const list = [];
  for (let i = 0; i < grunt; i++) list.push('grunt');
  for (let i = 0; i < heavy; i++) list.push('heavy');
  for (let i = 0; i < scout; i++) list.push('scout');
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }

  const points = chooseSpawnPoints(total);
  for (let i = 0; i < total; i++) {
    const point = points[i] || SPAWN_POINTS[i % SPAWN_POINTS.length];
    spawnEnemy(list[i] || 'grunt', point);
  }

  showWaveBanner(
    '// HOSTILES TERDETEKSI',
    `GELOMBANG ${pad2(n)}`,
    `${total} TARGET  •  ${heavy} HEAVY  •  ${scout} SCOUT  •  ${grunt} GRUNT`,
    'danger'
  );
  Sound.waveStart();
  updateHUD();
}

/* ============================================================================
   RADAR TAKTIS
   ========================================================================== */

function drawRadar(dt) {
  if (!ui.radar) return;
  if (!radarContext) radarContext = ui.radar.getContext('2d');
  const ctx = radarContext;
  if (!ctx) return;

  radarSweep += (dt || 0) * 1.5;
  const S = 320;
  const c = S / 2;
  const R = 146;
  const range = RADAR_RANGE;

  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, TAU);
  ctx.clip();

  const bg = ctx.createRadialGradient(c, c, 8, c, c, R);
  bg.addColorStop(0, 'rgba(21, 60, 64, 0.74)');
  bg.addColorStop(0.62, 'rgba(7, 23, 30, 0.86)');
  bg.addColorStop(1, 'rgba(3, 9, 14, 0.96)');
  ctx.fillStyle = bg;
  ctx.fillRect(c - R, c - R, R * 2, R * 2);

  // Sapuan radar
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(radarSweep);
  const sweepGrad = ctx.createLinearGradient(0, 0, R, 0);
  sweepGrad.addColorStop(0, 'rgba(94, 234, 212, 0.28)');
  sweepGrad.addColorStop(1, 'rgba(94, 234, 212, 0)');
  ctx.fillStyle = sweepGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, R, -0.62, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(94, 234, 212, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(R, 0);
  ctx.stroke();
  ctx.restore();

  // Cincin & sumbu
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(94, 234, 212, 0.16)';
  for (const f of [0.34, 0.67, 1]) {
    ctx.beginPath();
    ctx.arc(c, c, R * f, 0, TAU);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(c - R, c);
  ctx.lineTo(c + R, c);
  ctx.moveTo(c, c - R);
  ctx.lineTo(c, c + R);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(160, 226, 232, 0.32)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * (R - 8), c + Math.sin(a) * (R - 8));
    ctx.lineTo(c + Math.cos(a) * (R - 2), c + Math.sin(a) * (R - 2));
    ctx.stroke();
  }

  // Perlindungan / bangunan
  ctx.fillStyle = 'rgba(94, 234, 212, 0.11)';
  ctx.strokeStyle = 'rgba(130, 222, 216, 0.3)';
  ctx.lineWidth = 1.6;
  for (const b of colliders) {
    const x1 = c + ((b.minX - player.x) / range) * R;
    const x2 = c + ((b.maxX - player.x) / range) * R;
    const y1 = c + ((b.minZ - player.z) / range) * R;
    const y2 = c + ((b.maxZ - player.z) / range) * R;
    if (x2 < c - R || x1 > c + R || y2 < c - R || y1 > c + R) continue;
    const w = Math.max(2, x2 - x1);
    const h = Math.max(2, y2 - y1);
    ctx.fillRect(x1, y1, w, h);
    ctx.strokeRect(x1 + 0.5, y1 + 0.5, w - 1, h - 1);
  }

  // Musuh
  for (const e of enemies) {
    if (e.dead || e.removed) continue;
    let dx = e.group.position.x - player.x;
    let dz = e.group.position.z - player.z;
    const dist = Math.hypot(dx, dz);
    const edge = dist > range - 1.2;
    if (edge && dist > 0.001) {
      const k = (range - 1.2) / dist;
      dx *= k;
      dz *= k;
    }
    const x = c + (dx / range) * R;
    const y = c + (dz / range) * R;
    ctx.save();
    ctx.fillStyle = e.cfg.colors.accentCss;
    ctx.shadowColor = e.cfg.colors.accentCss;
    ctx.shadowBlur = 10;
    if (edge) {
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(dz, dx));
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-6, -6);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fill();
    } else {
      const rr = e.type === 'heavy' ? 8 : e.type === 'scout' ? 5.2 : 6.4;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, TAU);
      ctx.fill();
      if (e.hasLOS) {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(x, y, rr + 4.5, 0, TAU);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Pemain & kerucut pandang
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(-player.yaw);
  const cone = ctx.createLinearGradient(0, 0, 0, -64);
  cone.addColorStop(0, 'rgba(94, 234, 212, 0.22)');
  cone.addColorStop(1, 'rgba(94, 234, 212, 0)');
  ctx.fillStyle = cone;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 64, -Math.PI / 2 - 0.52, -Math.PI / 2 + 0.52);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#b8fff6';
  ctx.strokeStyle = 'rgba(4, 11, 17, 0.95)';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.lineTo(10, 11);
  ctx.lineTo(0, 6);
  ctx.lineTo(-10, 11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // akhir clip

  // Rim luar
  ctx.strokeStyle = 'rgba(94, 234, 212, 0.35)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, R, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(94, 234, 212, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(c, c, R - 7, 0, TAU);
  ctx.stroke();
}

/* ============================================================================
   LOOP GAME
   ========================================================================== */

function updateGame(dt) {
  state.time += dt;
  updatePlayerMovement(dt);
  syncCamera();
  camera.updateMatrixWorld(true);
  updateWeapon(dt);
  updateCrosshair(dt);

  if (player.reloading) {
    player.reloadT -= dt;
    const p = clamp(1 - player.reloadT / RELOAD_TIME, 0, 1);
    ui.reloadFill.style.width = `${(p * 100).toFixed(1)}%`;
    ui.reloadPercent.textContent = `${Math.round(p * 100)}%`;
    if (player.reloadT <= 0) finishReload();
  }
  if (state.mode !== 'playing') return;

  if (firing && state.locked && !player.reloading && player.fireCooldown <= 0) {
    tryShoot();
    if (state.mode !== 'playing') return;
  }

  updateEnemies(dt);
  if (state.mode !== 'playing') return;

  updateWave(dt);
  if (state.mode !== 'playing') return;

  updateAimTarget(dt);
  updateHUD();
}

function updateMenuCamera(dt) {
  menuTime += dt;
  const t = menuTime;
  const angle = 0.6 + Math.sin(t * 0.065) * 0.45;
  const radius = 26.5;
  camera.position.set(
    Math.sin(angle) * radius,
    12.4 + Math.sin(t * 0.1) * 0.7,
    Math.cos(angle) * radius - 2.5
  );
  camera.lookAt(0, 2.6, -4.5);
}

function updateGameOverCamera(dt) {
  state.deathT += dt;
  const t = clamp(state.deathT / 0.9, 0, 1);
  const e = 1 - Math.pow(1 - t, 2);
  camera.position.set(player.x, EYE_HEIGHT + player.y - e * (EYE_HEIGHT - 0.5), player.z);
  camera.rotation.set(
    player.pitch + player.recoilPitch - e * 0.15,
    player.yaw + player.recoilYaw,
    e * 0.6
  );
  if (weapon) {
    weapon.root.position.set(
      weapon.basePos.x + e * 0.05,
      weapon.basePos.y - e * 0.3,
      weapon.basePos.z + e * 0.05
    );
    weapon.root.rotation.set(
      weapon.baseRot.x - e * 0.35,
      weapon.baseRot.y,
      weapon.baseRot.z + e * 0.4
    );
  }
}

function animate(now) {
  requestAnimationFrame(animate);
  let dt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  if (!Number.isFinite(dt) || dt <= 0) dt = 0.016;
  dt = Math.min(dt, 0.05);

  if (state.mode === 'playing') {
    updateGame(dt);
    updateAmbient(dt);
    updateEffects(dt);
    if (state.mode === 'playing') {
      radarAccum += dt;
      if (radarAccum >= 0.05) {
        drawRadar(radarAccum);
        radarAccum = 0;
      }
    }
  } else if (state.mode === 'gameover') {
    updateGameOverCamera(dt);
    updateAmbient(dt);
    updateEffects(dt);
  } else if (state.mode === 'menu') {
    updateMenuCamera(dt);
    updateAmbient(dt);
  }

  updateHintLockVisibility();
  if (renderer && scene && camera) renderer.render(scene, camera);
}

function updateHintLockVisibility() {
  const show = state.mode === 'playing' && !state.locked;
  if (show !== lockHintWasVisible) {
    lockHintWasVisible = show;
    if (ui.hintLock) ui.hintLock.setAttribute('aria-hidden', String(!show));
  }
}

/* ============================================================================
   ALUR GAME: MODE, MULAI, JEDA, GAME OVER
   ========================================================================== */

function setMode(next) {
  state.mode = next;
  document.body.dataset.state = next;
  ui.menu.classList.toggle('is-active', next === 'menu');
  ui.pause.classList.toggle('is-active', next === 'paused');
  ui.gameover.classList.toggle('is-active', next === 'gameover');
  ui.menu.setAttribute('aria-hidden', String(next !== 'menu'));
  ui.pause.setAttribute('aria-hidden', String(next !== 'paused'));
  ui.gameover.setAttribute('aria-hidden', String(next !== 'gameover'));
  ui.hud.setAttribute('aria-hidden', String(next !== 'playing' && next !== 'paused'));
  ui.crosshair.setAttribute('aria-hidden', String(next !== 'playing'));

  if (next === 'menu') {
    camera.fov = 52;
    camera.updateProjectionMatrix();
    if (weapon) weapon.root.visible = false;
    menuTime = 0;
    updateMenuCamera(0);
  } else if (next === 'playing') {
    camera.fov = 74;
    camera.updateProjectionMatrix();
    if (weapon) weapon.root.visible = true;
  }

  if (next !== 'playing') {
    firing = false;
    keys.clear();
    aimOnTarget = false;
    document.body.classList.remove('is-on-target');
    ui.reloadPrompt.classList.remove('show');
    ui.hitmarker.classList.remove('is-hit', 'is-head', 'is-kill');
  }
}

function resetGame() {
  clearEnemies();
  clearEffects();
  resetPlayerValues();
  state.time = 0;
  state.score = 0;
  state.kills = 0;
  state.wave = 0;
  state.waveActive = false;
  state.intermissionActive = false;
  state.intermissionT = 0;
  state.deathT = 0;
  nextEnemyId = 1;
  lastAmmoPips = -1;
  radarSweep = 0;
  radarAccum = 0;
  bestScoreBeforeRun = state.best;
  firing = false;
  keys.clear();
  window.clearTimeout(damageDirTimeout);
  ui.damageDir.classList.remove('is-active');
  ui.damageVignette.classList.remove('is-active');
  ui.killFeed.innerHTML = '';
  document.body.classList.remove('is-critical', 'is-on-target');
  ui.weaponPanel.classList.remove('is-low', 'is-empty', 'is-reloading');
  ui.vitalsPanel.classList.remove('is-critical');
  ui.reloadPrompt.classList.remove('show');
  ui.reloadFill.style.width = '0%';
  ui.reloadPercent.textContent = '0%';
  ui.hitmarker.classList.remove('is-hit', 'is-head', 'is-kill');
  ui.newRecord.classList.remove('is-visible');
  if (bannerAnim) {
    try { bannerAnim.cancel(); } catch (err) { /* noop */ }
    bannerAnim = null;
  }
  ui.waveBanner.classList.remove('is-danger', 'is-clear');
  updateAmmoPips();
}

function startGame() {
  if (!engineReady) return;
  Sound.init();
  Sound.resume();
  resetGame();
  setMode('playing');
  syncCamera();
  camera.updateMatrixWorld(true);
  updateWeapon(0);
  startWave(1);
  updateHUD(true);
  lastFrameTime = performance.now();
  radarAccum = 0;
  requestPointerLock();
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
}

function releasePointerLock() {
  if (document.pointerLockElement === canvas) {
    try {
      const result = document.exitPointerLock();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch (err) { /* noop */ }
  }
}

function requestPointerLock() {
  if (state.mode !== 'playing' || document.pointerLockElement === canvas) return;
  try {
    const result = canvas.requestPointerLock();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        state.locked = false;
        document.body.dataset.locked = 'false';
      });
    }
  } catch (err) {
    state.locked = false;
    document.body.dataset.locked = 'false';
  }
}

function pauseGame() {
  if (state.mode !== 'playing') return;
  firing = false;
  keys.clear();
  setMode('paused');
  ui.pauseScore.textContent = formatScore(state.score);
  ui.pauseKills.textContent = pad2(state.kills);
  ui.pauseWave.textContent = pad2(Math.max(1, state.wave));
  ui.pauseTime.textContent = formatTime(state.time);
  if (bannerAnim && bannerAnim.playState === 'running') {
    try { bannerAnim.pause(); } catch (err) { /* noop */ }
  }
  Sound.suspend();
  releasePointerLock();
  window.setTimeout(() => {
    if (state.mode === 'paused') {
      try { ui.btnResume.focus({ preventScroll: true }); } catch (err) { /* noop */ }
    }
  }, 90);
}

function resumeGame() {
  if (state.mode !== 'paused') return;
  Sound.click();
  Sound.resume();
  setMode('playing');
  if (bannerAnim && bannerAnim.playState === 'paused') {
    try { bannerAnim.play(); } catch (err) { /* noop */ }
  }
  lastFrameTime = performance.now();
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  requestPointerLock();
}

function goToMenu() {
  releasePointerLock();
  clearEnemies();
  clearEffects();
  resetPlayerValues();
  state.time = 0;
  state.score = 0;
  state.kills = 0;
  state.wave = 0;
  state.waveActive = false;
  state.intermissionActive = false;
  state.intermissionT = 0;
  state.deathT = 0;
  firing = false;
  keys.clear();
  window.clearTimeout(damageDirTimeout);
  ui.killFeed.innerHTML = '';
  ui.damageDir.classList.remove('is-active');
  ui.damageVignette.classList.remove('is-active');
  document.body.classList.remove('is-critical', 'is-on-target');
  ui.weaponPanel.classList.remove('is-low', 'is-empty', 'is-reloading');
  ui.vitalsPanel.classList.remove('is-critical');
  ui.reloadPrompt.classList.remove('show');
  ui.reloadFill.style.width = '0%';
  ui.reloadPercent.textContent = '0%';
  ui.hitmarker.classList.remove('is-hit', 'is-head', 'is-kill');
  ui.newRecord.classList.remove('is-visible');
  if (bannerAnim) {
    try { bannerAnim.cancel(); } catch (err) { /* noop */ }
    bannerAnim = null;
  }
  ui.waveBanner.classList.remove('is-danger', 'is-clear');
  ui.bestScore.textContent = formatScore(state.best);
  Sound.suspend();
  setMode('menu');
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  lastAmmoPips = -1;
  updateAmmoPips();
}

function triggerGameOver() {
  if (state.mode !== 'playing') return;
  player.dead = true;
  firing = false;
  keys.clear();
  if (player.reloading) {
    player.reloading = false;
    player.reloadT = 0;
    ui.weaponPanel.classList.remove('is-reloading');
  }
  if (bannerAnim) {
    try { bannerAnim.cancel(); } catch (err) { /* noop */ }
    bannerAnim = null;
  }

  const accuracy = player.shotsFired > 0 ? Math.round((player.shotsHit / player.shotsFired) * 100) : 0;
  const isRecord = state.score > state.best && state.score > 0;
  if (isRecord) {
    state.best = state.score;
    saveBestScore(state.best);
  }
  ui.finalScore.textContent = formatScore(state.score);
  ui.finalKills.textContent = pad2(state.kills);
  ui.finalWave.textContent = pad2(Math.max(1, state.wave));
  ui.finalAccuracy.textContent = `${clamp(accuracy, 0, 100)}%`;
  ui.finalTime.textContent = formatTime(state.time);
  ui.newRecord.classList.toggle('is-visible', isRecord);
  ui.bestScore.textContent = formatScore(state.best);

  document.body.classList.remove('is-critical', 'is-on-target');
  state.deathT = 0;
  setMode('gameover');
  releasePointerLock();
  Sound.gameOver();
  window.setTimeout(() => {
    if (state.mode === 'gameover') {
      try { ui.btnRetry.focus({ preventScroll: true }); } catch (err) { /* noop */ }
    }
  }, 480);
}

/* ============================================================================
   INPUT & EVENT
   ========================================================================== */

function onCanvasMouseDown(event) {
  if (event.button !== 0 || state.mode !== 'playing') return;
  event.preventDefault();
  if (document.pointerLockElement !== canvas) {
    requestPointerLock();
    return;
  }
  firing = true;
  tryShoot();
}

function onWindowMouseUp(event) {
  if (event.button === 0) firing = false;
}

function onMouseMove(event) {
  if (state.mode !== 'playing' || document.pointerLockElement !== canvas) return;
  const mx = event.movementX || 0;
  const my = event.movementY || 0;
  const sens = 0.0022;
  player.yaw -= mx * sens;
  player.pitch -= my * sens;
  player.pitch = clamp(player.pitch, -1.45, 1.45);
  player.swayX = clamp(player.swayX - mx * 0.00028, -0.03, 0.03);
  player.swayY = clamp(player.swayY - my * 0.00024, -0.022, 0.022);
}

function onKeyDown(event) {
  if (event.code === 'Enter' && state.mode === 'menu' && engineReady) {
    event.preventDefault();
    Sound.init();
    Sound.click();
    startGame();
    return;
  }
  if (event.code === 'KeyM' && (state.mode === 'playing' || state.mode === 'paused')) {
    if (!event.repeat) Sound.toggleMute();
    return;
  }
  if (state.mode !== 'playing') return;
  if (PREVENT_KEYS.has(event.code)) event.preventDefault();
  if (MOVE_KEYS.has(event.code) || event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
    keys.add(event.code);
  }
  if (event.repeat) return;
  if (event.code === 'Space') player.wantJump = true;
  else if (event.code === 'KeyR') startReload();
  else if (event.code === 'Escape') pauseGame();
}

function onKeyUp(event) {
  keys.delete(event.code);
}

function onPointerLockChange() {
  const locked = document.pointerLockElement === canvas;
  state.locked = locked;
  document.body.dataset.locked = String(locked);
  if (locked && state.mode !== 'playing') {
    releasePointerLock();
    return;
  }
  if (!locked) {
    firing = false;
    if (state.mode === 'playing') pauseGame();
  }
}

function onPointerLockError() {
  state.locked = false;
  document.body.dataset.locked = 'false';
}

function onWindowBlur() {
  keys.clear();
  firing = false;
  if (state.mode === 'playing') pauseGame();
}

function onVisibilityChange() {
  if (document.hidden && state.mode === 'playing') pauseGame();
}

function onResize() {
  if (!renderer || !camera) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
}

function loadBestScore() {
  try {
    const v = parseInt(localStorage.getItem(BEST_SCORE_KEY) || '0', 10);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch (err) {
    return 0;
  }
}

function saveBestScore(value) {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(value));
  } catch (err) { /* penyimpanan tidak tersedia */ }
}

function bindEvents() {
  ui.btnStart.addEventListener('click', () => {
    Sound.init();
    Sound.click();
    startGame();
  });
  ui.btnResume.addEventListener('click', resumeGame);
  ui.btnPauseRestart.addEventListener('click', () => {
    Sound.init();
    Sound.click();
    startGame();
  });
  ui.btnPauseMenu.addEventListener('click', () => {
    Sound.click();
    goToMenu();
  });
  ui.btnRetry.addEventListener('click', () => {
    Sound.init();
    Sound.click();
    startGame();
  });
  ui.btnGameoverMenu.addEventListener('click', () => {
    Sound.click();
    goToMenu();
  });
  ui.muteBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    Sound.toggleMute();
  });

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('mousedown', onCanvasMouseDown);
  window.addEventListener('mouseup', onWindowMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', onResize);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', onPointerLockError);
  document.addEventListener('visibilitychange', onVisibilityChange);
}

/* ============================================================================
   BOOT
   ========================================================================== */

async function boot() {
  try {
    THREE = await import(THREE_CDN);
    initEngine();
    engineReady = true;
    ui.bootScreen.classList.remove('is-active');
    ui.bootScreen.setAttribute('aria-hidden', 'true');
  } catch (error) {
    console.error('[Tactical Strike] Gagal memulai engine:', error);
    if (ui.bootLoader) ui.bootLoader.hidden = true;
    if (ui.bootStatus) ui.bootStatus.textContent = 'GAGAL MEMUAT ENGINE 3D';
    if (ui.bootError) {
      const isWebGL = /webgl|context/i.test(String(error && error.message ? error.message : error));
      const msg = ui.bootError.querySelector('p');
      if (msg) {
        msg.textContent = isWebGL
          ? 'WebGL tidak tersedia atau diblokir di browser ini. Aktifkan akselerasi grafis / WebGL lalu muat ulang halaman.'
          : 'Engine 3D gagal dimuat dari CDN. Periksa koneksi internet lalu muat ulang halaman.';
      }
      ui.bootError.hidden = false;
    }
    if (ui.bootScreen) ui.bootScreen.classList.add('is-active');
  }
}

cacheUI();
boot();
