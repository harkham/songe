// world.js — Le Trait. On ne pilote pas l'esprit : on peint, en temps réel, le chemin sous sa
// planche. Ce module tient le rouleau (ce qui y est déjà peint, ce qu'on y trace), la physique
// de l'esprit sur les traits, les trois encres, les règles (encre comptée, réceptions, lasso,
// inspiration, survie) et la synchronisation avec le GPU (relative à la caméra).

import * as THREE from 'three';
import {
  PAPER_VERT, PAPER_FRAG, STROKE_VERT, STROKE_FRAG, FRAME_VERT, FRAME_FRAG,
  SPIRIT_VERT, SPIRIT_FRAG, TRAIL_VERT, TRAIL_FRAG, PARTICLE_VERT, PARTICLE_FRAG,
} from './shaders.js';
import { TABLEAU_LEN, TABLEAU_COUNT, tableau, tableauIndex } from './tableaux.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const rand = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

/* -------------------------------------------------------------------------- */
/*  Le rouleau et ses encres                                                   */
/* -------------------------------------------------------------------------- */

export const BOTTOM = -20, TOP = 32;                  // bords du rouleau
export const INK = 0, RED = 1, BLUE = 2;              // encres du joueur : glisser, s'élancer, rebondir
const GOLD = 3, MASTER = 4, WALL = 5, GUIDE = 6;      // or (inspiration, filet), trait du maître, barre, guide
export const INK_MAX = [70, 28, 28];
const INK_COL = [[0.105, 0.085, 0.09], [0.86, 0.20, 0.09], [0.10, 0.22, 0.68], [1.0, 0.78, 0.30]];
const GOLD_COL = [1.0, 0.78, 0.32];
const BLOT_COL = [0.07, 0.04, 0.08];

const G = 34;                     // gravité
const RAD = 0.5, THICK = 0.18;    // rayon de l'esprit, demi-épaisseur d'un trait
const R = RAD + THICK;            // distance du centre de l'esprit à l'axe du trait
const CRUISE = 20;                // vitesse à laquelle un trait d'encre porte l'esprit
const MAX_S = 62, GRACE_SPEED = 38;
const STEP = 1 / 240;             // pas de simulation : jamais plus d'un quart d'unité par pas

const START_LIVES = 3, MAX_LIVES = 4;
const INVULN = 2.2;
const GRACE_TIME = 6.5;
const BLANC_START = 60, BLANC_MAX = 72;
const CHUNK = 120;
const PER_TAB = TABLEAU_LEN / CHUNK;

const TRAIL_MAX = 44;
const MAX_PART = 900, MAX_ORBS = 300, MAX_GADGETS = 64, MAX_PIGS = 40, MAX_SPLATS = 200;
const MAX_SV = 16000;             // sommets de traits affichables
const GADGET_KIND = { pad: 3, swirl: 4, bumper: 5, shaft: 6, boost: 7, blot: 8 };

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PREMULTIPLIED = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
};

/* -------------------------------------------------------------------------- */
/*  Un trait : une ligne de points lissés, sur laquelle l'esprit peut glisser   */
/* -------------------------------------------------------------------------- */

class Stroke {
  constructor(type, birth, seed, owner) {
    this.type = type;
    this.birth = birth;
    this.seed = seed;
    this.owner = owner;            // 'joueur' | 'monde' | 'filet'
    this.rx = []; this.ry = [];    // points bruts, tels que tracés
    this.px = []; this.py = [];    // points lissés : la ligne de glisse
    this.hw = [];                  // demi-largeur visible
    this.L = [];                   // longueur cumulée
    this.tx = []; this.ty = []; this.sl = [];   // par segment : tangente, longueur
    this.turn = [];                // angle de virage à chaque sommet (positif : vers la gauche)
    this.kap = [];                 // courbure moyenne de chaque segment
    this.gilt = [];                // dorure laissée par l'esprit
    this.n = 0;
    this.total = 0;
    this.minX = Infinity; this.maxX = -Infinity; this.minY = Infinity; this.maxY = -Infinity;
    this.solid = type !== GUIDE;
    this.alpha = 1;
    this.dying = false;            // en train de se dissoudre
    this.erased = false;           // avalé par le Blanc
    this.pulse = 0;
    this.flight = -1;              // vol de l'esprit pendant lequel il a été tracé
  }

  add(x, y, hw) {
    this.rx.push(x); this.ry.push(y); this.px.push(x); this.py.push(y);
    this.hw.push(hw); this.gilt.push(0); this.L.push(0); this.turn.push(0);
    this.n++;
    this._refresh(this.n - 1);
  }

  // Recalcule ce qui dépend des derniers points (le lissage déplace l'avant-dernier)
  _refresh(i) {
    const n = this.n;
    for (let k = Math.max(1, i - 1); k < n - 1; k++) {
      this.px[k] = (this.rx[k - 1] + 2 * this.rx[k] + this.rx[k + 1]) * 0.25;
      this.py[k] = (this.ry[k - 1] + 2 * this.ry[k] + this.ry[k + 1]) * 0.25;
    }
    for (let j = Math.max(0, i - 2); j < n - 1; j++) {
      const dx = this.px[j + 1] - this.px[j], dy = this.py[j + 1] - this.py[j];
      const l = Math.hypot(dx, dy) || 1e-6;
      this.tx[j] = dx / l; this.ty[j] = dy / l; this.sl[j] = l;
    }
    for (let k = Math.max(1, i - 2); k < n; k++) this.L[k] = this.L[k - 1] + this.sl[k - 1];
    this.total = n > 1 ? this.L[n - 1] : 0;
    for (let k = Math.max(1, i - 2); k < n - 1; k++) {
      this.turn[k] = Math.atan2(this.tx[k - 1] * this.ty[k] - this.ty[k - 1] * this.tx[k],
        this.tx[k - 1] * this.tx[k] + this.ty[k - 1] * this.ty[k]);
    }
    if (n > 0) this.turn[n - 1] = 0;
    for (let j = Math.max(0, i - 3); j < n - 1; j++) {
      this.kap[j] = 0.5 * (this.turn[j] + this.turn[j + 1]) / Math.max(this.sl[j], 0.25);
    }
    for (let k = Math.max(0, i - 1); k < n; k++) {
      if (this.px[k] < this.minX) this.minX = this.px[k];
      if (this.px[k] > this.maxX) this.maxX = this.px[k];
      if (this.py[k] < this.minY) this.minY = this.py[k];
      if (this.py[k] > this.maxY) this.maxY = this.py[k];
    }
  }
}

function inPolygon(x, y, st) {
  let inside = false;
  for (let i = 0, j = st.n - 1; i < st.n; j = i++) {
    const xi = st.px[i], yi = st.py[i], xj = st.px[j], yj = st.py[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Trois défis par tableau : recevoir l'esprit au vol, cueillir les lumières, peindre peu
function makeDefis(i) {
  return [
    { type: 'receptions', goal: 3 + Math.min(2, Math.floor(i / 4)), val: 0, done: false },
    { type: 'lumieres', goal: Math.min(42, 24 + i * 2), val: 0, done: false },
    { type: 'economie', goal: 18, val: 18, done: false },
  ];
}

const _c = { st: null, j: 0, u: 0, qx: 0, qy: 0, d: 0 };

/* -------------------------------------------------------------------------- */
/*  Le monde                                                                   */
/* -------------------------------------------------------------------------- */

export class World {
  constructor(scene) {
    this.uniforms = {
      uTime: { value: 0 }, uCamTex: { value: new THREE.Vector2() },
      uHalfH: { value: 17 }, uBaseH: { value: 17 }, uAspect: { value: 0 },   // 0 : les astres restent ancrés au rouleau
      uStyleA: { value: 0 }, uStyleB: { value: 4 },
      uSeam: { value: 1e6 }, uSeamOn: { value: 0 },
      uProgA: { value: 0 }, uSeedA: { value: 0 }, uSeedB: { value: 0 },
      uGrace: { value: 0 }, uFever: { value: 0 }, uAlt: { value: 0 },
      uBands: { value: new THREE.Vector3() }, uPulse: { value: 0 },
      uPlayer: { value: new THREE.Vector2() }, uSpeed: { value: 0 },
      uAmp: { value: 4 }, uRadiance: { value: 0 },
    };
    this.events = [];
    this._spare = [];
    this.rider = {};
    this.view = { x: 0, y: 0, speed: 0, angle: 0, on: true };
    this.cursor = { x: 0, y: 0, down: false, lx: 0, ly: 0, plx: 0, ply: 0, blocked: false };   // pinceau du joueur

    this.trailX = new Float64Array(TRAIL_MAX);
    this.trailY = new Float64Array(TRAIL_MAX);

    this.pX = new Float64Array(MAX_PART); this.pY = new Float64Array(MAX_PART);
    this.pVX = new Float32Array(MAX_PART); this.pVY = new Float32Array(MAX_PART);
    this.pLife = new Float32Array(MAX_PART); this.pMax = new Float32Array(MAX_PART);
    this.pSize = new Float32Array(MAX_PART); this.pCol = new Float32Array(MAX_PART * 4);
    this.pKind = new Float32Array(MAX_PART); this.pGrav = new Float32Array(MAX_PART);
    this.pDrag = new Float32Array(MAX_PART); this.pStretch = new Float32Array(MAX_PART);

    this._buildPaper(scene);
    this._buildStrokes(scene);
    this._buildFrame(scene);
    this._buildTrail(scene);
    this._buildInstances(scene);
    this._buildSpirit(scene);

    this.autopilot = true;
    this.reset('paisible');
  }

  /* ------------------------------ nouvelle partie ------------------------ */

  reset(mode, seed = (Math.random() * 1e6) | 0) {
    this.mode = mode;                     // 'paisible' | 'survie'
    this.runSeed = seed;
    this.time = 0; this.acc = 0;
    this.events.length = 0;

    this.strokes = [];                    // traits présents sur le rouleau, du plus ancien au plus récent
    this.archive = [];                    // traits sortis du champ, gardés pour la contemplation finale
    this.orbs = []; this.pigs = []; this.gadgets = []; this.splats = []; this.notes = [];
    this.nextChunk = 0;
    this.noted = new Set();

    this.ink = [INK_MAX[0], 10, 10];
    this.inkSel = INK;
    this.cur = null;                      // trait en cours de tracé
    this.cursor.down = false;
    this.hwCur = 0.44;
    this.plan = null; this.botLast = -9;

    this.alive = true; this.finished = false; this.endView = false;
    this.lives = START_LIVES; this.maxLives = MAX_LIVES;
    this.invuln = 0;
    this.lifeLights = 0; this.lifeGoal = 70;
    this.blancX = -BLANC_START;
    this.blancOn = mode === 'survie';

    this.chain = 0; this.graceMeter = 0; this.grace = 0; this.radiance = 0; this.fever = 0;
    this.tabIndex = 0; this.tabStrokes = 0;
    this.score = 0; this.lastX = 0;
    this.defis = makeDefis(0);
    this.stats = { lights: 0, receptions: 0, bestChain: 0, strokes: 0, ink: 0, lassos: 0 };

    this.angle = 0; this.flip = 1; this.wing = 0; this.squash = 0;
    this.trailN = 0;
    this.pLife.fill(0); this.pHead = 0;
    this.emitAcc = 0; this.moteAcc = 0;
    this.spirit.visible = true;

    this._generate(260);
    // l'esprit attend en haut de la rampe peinte par le maître
    const s0 = this.strokes[0];
    Object.assign(this.rider, {
      x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0,
      st: s0, si: 3, su: 0, side: 1, s: 11,
      airT: 0, flight: 0, noAttach: 0, lastSt: null,
    });
    this._place();
    this.rider.px = this.rider.x; this.rider.py = this.rider.y;
    this.view.x = this.rider.x; this.view.y = this.rider.y;
  }

  get playing() { return !this.autopilot && this.alive && !this.finished; }
  get vulnerable() { return this.mode === 'survie' && this.playing && this.invuln <= 0 && this.grace <= 0; }

  /* ------------------------------ construction --------------------------- */

  _buildPaper(scene) {
    this.paperUniforms = {
      ...this.uniforms,
      uCover: { value: 40 }, uFront: { value: 0 }, uBlancX: { value: -1e6 }, uBlancOn: { value: 0 },
      uReveal: { value: 0 }, uScale: { value: 0.42 }, uBand: { value: new THREE.Vector2(BOTTOM, TOP) },
      uSunA: { value: new THREE.Vector2() }, uSunB: { value: new THREE.Vector2() },
    };
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.paperUniforms, vertexShader: PAPER_VERT, fragmentShader: PAPER_FRAG,
      depthTest: false, depthWrite: false,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    scene.add(mesh);
  }

  _buildStrokes(scene) {
    this.skPos = new Float32Array(MAX_SV * 3);
    this.skS = new Float32Array(MAX_SV * 4);
    this.skT = new Float32Array(MAX_SV * 4);
    this.skM = new Float32Array(MAX_SV * 2);
    this.skIdx = new Uint16Array(MAX_SV * 3);
    const geo = new THREE.BufferGeometry();
    this.skAttr = {
      pos: new THREE.BufferAttribute(this.skPos, 3).setUsage(THREE.DynamicDrawUsage),
      s: new THREE.BufferAttribute(this.skS, 4).setUsage(THREE.DynamicDrawUsage),
      t: new THREE.BufferAttribute(this.skT, 4).setUsage(THREE.DynamicDrawUsage),
      m: new THREE.BufferAttribute(this.skM, 2).setUsage(THREE.DynamicDrawUsage),
      idx: new THREE.BufferAttribute(this.skIdx, 1).setUsage(THREE.DynamicDrawUsage),
    };
    geo.setAttribute('position', this.skAttr.pos);
    geo.setAttribute('aS', this.skAttr.s);
    geo.setAttribute('aT', this.skAttr.t);
    geo.setAttribute('aM', this.skAttr.m);
    geo.setIndex(this.skAttr.idx);
    geo.setDrawRange(0, 0);
    this.skGeo = geo;
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uTime: this.uniforms.uTime }, vertexShader: STROKE_VERT, fragmentShader: STROKE_FRAG,
      side: THREE.DoubleSide, ...PREMULTIPLIED,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    scene.add(mesh);
  }

  // Montant de cadre doré, dressé entre deux tableaux
  _buildFrame(scene) {
    this.frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: FRAME_VERT, fragmentShader: FRAME_FRAG,
      transparent: true, depthTest: false, depthWrite: false,
    }));
    this.frame.frustumCulled = false;
    this.frame.renderOrder = 0;
    scene.add(this.frame);
  }

  _buildTrail(scene) {
    const n = TRAIL_MAX;
    this.ribPos = new Float32Array(n * 2 * 3);
    this.ribUV = new Float32Array(n * 2 * 2);
    const idx = new Uint16Array((n - 1) * 6);
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], i * 6); }
    this.ribGeo = new THREE.BufferGeometry();
    this.ribPosAttr = new THREE.BufferAttribute(this.ribPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.ribUVAttr = new THREE.BufferAttribute(this.ribUV, 2).setUsage(THREE.DynamicDrawUsage);
    this.ribGeo.setAttribute('position', this.ribPosAttr);
    this.ribGeo.setAttribute('aUV', this.ribUVAttr);
    this.ribGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.ribGeo.setDrawRange(0, 0);
    this.trailMesh = new THREE.Mesh(this.ribGeo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, side: THREE.DoubleSide, ...PREMULTIPLIED,
    }));
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 3;
    scene.add(this.trailMesh);
  }

  _buildInstances(scene) {
    const cap = MAX_PART + MAX_ORBS + MAX_GADGETS + MAX_PIGS + MAX_SPLATS;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    ]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.iPos = new Float32Array(cap * 3); this.iSize = new Float32Array(cap * 2);
    this.iColor = new Float32Array(cap * 4); this.iKind = new Float32Array(cap * 2);
    this.iPosAttr = new THREE.InstancedBufferAttribute(this.iPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.iSizeAttr = new THREE.InstancedBufferAttribute(this.iSize, 2).setUsage(THREE.DynamicDrawUsage);
    this.iColorAttr = new THREE.InstancedBufferAttribute(this.iColor, 4).setUsage(THREE.DynamicDrawUsage);
    this.iKindAttr = new THREE.InstancedBufferAttribute(this.iKind, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.iPosAttr);
    geo.setAttribute('iSize', this.iSizeAttr);
    geo.setAttribute('iColor', this.iColorAttr);
    geo.setAttribute('iKind', this.iKindAttr);
    geo.instanceCount = 0;
    this.instGeo = geo;
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uTime: this.uniforms.uTime }, vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG, ...PREMULTIPLIED,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
  }

  _buildSpirit(scene) {
    this.spiritUniforms = {
      ...this.uniforms,
      uWing: { value: 0 }, uDive: { value: 0 }, uSquash: { value: 0 }, uGhost: { value: 0 },
    };
    this.spirit = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), new THREE.ShaderMaterial({
      uniforms: this.spiritUniforms, vertexShader: SPIRIT_VERT, fragmentShader: SPIRIT_FRAG, side: THREE.DoubleSide, ...PREMULTIPLIED,
    }));
    this.spirit.frustumCulled = false;
    this.spirit.renderOrder = 4;
    scene.add(this.spirit);
  }

  /* ---------------------------- tracer au pinceau ------------------------ */

  selectInk(type) {
    if (type === this.inkSel) return;
    this.inkSel = type;
    if (this.cur) this.endStroke();
    this.events.push({ type: 'ink', ink: type });
  }

  beginStroke(x, y) {
    if (this.cur) this.endStroke();
    const free = this.grace > 0;
    if (!free && this.ink[this.inkSel] < 1.5) { this.events.push({ type: 'dry' }); return false; }
    const st = new Stroke(free ? GOLD : this.inkSel, this.time, Math.random(), 'joueur');
    st.flight = this.rider.st ? -1 : this.rider.flight;
    st.ink = this.inkSel;
    st.add(clamp(x, -1e9, 1e9), clamp(y, BOTTOM + 0.4, TOP - 0.4), 0.3);
    this.strokes.push(st);
    this.cur = st;
    this.tabStrokes++;
    this.stats.strokes++;
    return true;
  }

  // Prolonge le trait en cours jusqu'à (x, y). Renvoie false si l'encre manque.
  _extend(x, y, hw) {
    const st = this.cur;
    if (!st) return false;
    const p = this.rider;
    // on ne peint pas à travers l'esprit : le pinceau le contourne
    let dx = x - p.x, dy = y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < R + 0.14) {
      if (d < 1e-3) { dx = 0; dy = -1; } else { dx /= d; dy /= d; }
      x = p.x + dx * (R + 0.14); y = p.y + dy * (R + 0.14);
    }
    y = clamp(y, BOTTOM + 0.4, TOP - 0.4);
    const seg = Math.hypot(x - st.rx[st.n - 1], y - st.ry[st.n - 1]);
    if (st.type <= BLUE) {
      if (this.ink[st.type] < seg) { this.events.push({ type: 'dry' }); this.endStroke(); return false; }
      this.ink[st.type] -= seg;
    }
    if (st.total + seg > 95) { this.endStroke(); return false; }
    st.add(x, y, hw);
    if (this.playing) this.stats.ink += seg;
    return true;
  }

  endStroke() {
    const st = this.cur;
    this.cur = null;
    if (!st) return;
    if (st.n < 2) {
      // un simple point n'est pas un trait
      st.solid = false; st.alpha = 0; st.dying = true;
      this.tabStrokes--; this.stats.strokes--;
      return;
    }
    this._lasso(st);
  }

  // Un trait refermé sur lui-même cueille ce qu'il entoure : lumières, pigments… et efface les taches
  _lasso(st) {
    if (st.n < 8 || st.total < 7) return;
    const gap = Math.hypot(st.px[0] - st.px[st.n - 1], st.py[0] - st.py[st.n - 1]);
    if (gap > Math.max(1.8, st.total * 0.15)) return;
    let n = 0;
    for (const o of this.orbs) {
      if (!o.got && o.x >= st.minX && o.x <= st.maxX && inPolygon(o.x, o.y, st)) { o.got = true; this._collect(o, true); n++; }
    }
    for (const o of this.pigs) {
      if (!o.got && o.x >= st.minX && o.x <= st.maxX && inPolygon(o.x, o.y, st)) { o.got = true; this._pigment(o); n++; }
    }
    for (const g of this.gadgets) {
      if (g.type === 'blot' && !g.dead && inPolygon(g.x, g.y, st)) {
        g.dead = true; n++;
        this._gain(60);
        this._inkBurst(g.x, g.y, BLOT_COL, 22);
        this.events.push({ type: 'blotPop', x: g.x, y: g.y });
      }
    }
    if (n === 0) return;
    // le lasso a servi : il se défait en poussière d'or
    st.solid = false; st.dying = true; st.type = GOLD;
    if (this.rider.st === st) this._detach();
    this._gain(40 + 15 * n);
    this._addGrace(0.05 * n);
    if (this.playing) this.stats.lassos++;
    for (let i = 0; i < st.n; i += 2) {
      this._spawn(st.px[i], st.py[i], rand(-2, 2), rand(-1, 3), rand(0.4, 0.9), rand(0.14, 0.26), GOLD_COL, 1.3, 1, -2, 1.5);
    }
    this.events.push({ type: 'lasso', n });
  }

  // Le joueur : son pinceau suit le curseur tant que le bouton est tenu
  _pointer(dt) {
    const c = this.cursor;
    if (c.down && !this.cur && !c.blocked) { if (!this.beginStroke(c.x, c.y)) c.blocked = true; }
    if (!c.down) { c.blocked = false; if (this.cur) this.endStroke(); }
    if (this.cur) {
      const st = this.cur;
      // geste lent, trait épais ; geste vif, trait fin et sec
      const sp = Math.hypot(c.lx - c.plx, c.ly - c.ply) / Math.max(dt, 1e-3);
      this.hwCur += (clamp(0.56 - sp * 0.0055, 0.26, 0.56) - this.hwCur) * 0.3;
      const lx = st.rx[st.n - 1], ly = st.ry[st.n - 1];
      const d = Math.hypot(c.x - lx, c.y - ly);
      const n = Math.min(60, Math.floor(d / 0.45));
      for (let k = 1; k <= n; k++) {
        if (!this._extend(lx + (c.x - lx) * k / n, ly + (c.y - ly) * k / n, this.hwCur)) { c.blocked = true; break; }
      }
    }
    c.plx = c.lx; c.ply = c.ly;
  }

  // Le peintre automatique (écran d'accueil, essais) : il reçoit l'esprit au vol sur un U,
  // puis le relance. Il obéit aux mêmes règles d'encre que le joueur.
  _bot(dt) {
    const p = this.rider;
    if (this.plan) {
      const pl = this.plan;
      let budget = 170 * dt;
      while (budget > 0 && pl.i < pl.pts.length) {
        const q = pl.pts[pl.i++];
        if (!this._extend(q[0], q[1], 0.42)) { pl.i = pl.pts.length; break; }
        budget -= 0.6;
      }
      if (pl.i >= pl.pts.length) { this.endStroke(); this.plan = null; }
      return;
    }
    if (p.st || p.vy > 5 || p.airT < 0.1 || this.time - this.botLast < 0.22) return;
    const t = p.y < BOTTOM + 9 ? 0.10 : 0.24;                  // où sera-t-il dans un instant ?
    const fx = p.x + p.vx * t, fy = p.y + p.vy * t - 0.5 * G * t * t;
    const fvx = Math.max(p.vx, 7), fvy = p.vy - G * t;
    if (this._contact(fx, fy - 1.2, null, 2.2)) return;         // un trait l'attend déjà
    let th = clamp(Math.atan2(fvy, fvx), -1.2, -0.16);
    const low = p.y < -6 || Math.hypot(p.vx, p.vy) < 15;
    const type = low && this.ink[RED] > 14 ? RED : INK;
    const len = Math.min(22, (this.grace > 0 ? 99 : this.ink[type]) - 1);
    if (len < 5) return;
    const thEnd = type === RED ? 0.85 : clamp(0.42 + (6 - p.y) * 0.03, 0.12, 0.8);
    let x = fx - Math.cos(th) * 2.4 + Math.sin(th) * (R + 0.03);
    let y = fy - Math.sin(th) * 2.4 - Math.cos(th) * (R + 0.03);
    const pts = [];
    for (let l = 0; l < len; l += 0.6) {
      const a = l < len * 0.28 ? th : th + (thEnd - th) * smoothstep(len * 0.28, len, l);
      x += Math.cos(a) * 0.6; y += Math.sin(a) * 0.6;
      pts.push([x, Math.max(y, BOTTOM + 1)]);
    }
    this.inkSel = type;
    this.botLast = this.time;
    if (this.beginStroke(pts[0][0], pts[0][1])) this.plan = { pts, i: 1 };
  }

  /* -------------------------------- physique ----------------------------- */

  // Segment de trait le plus proche du point (x, y), à moins de `reach`
  _contact(x, y, skip, reach = R) {
    let found = false, bd = reach * reach;
    for (const st of this.strokes) {
      if (!st.solid || st === skip || st.n < 2
        || x < st.minX - reach || x > st.maxX + reach || y < st.minY - reach || y > st.maxY + reach) continue;
      const n1 = st.n - 1;
      for (let j = 0; j < n1; j++) {
        const ax = st.px[j], ay = st.py[j], l = st.sl[j];
        let u = ((x - ax) * st.tx[j] + (y - ay) * st.ty[j]) / l;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        const qx = ax + st.tx[j] * l * u, qy = ay + st.ty[j] * l * u;
        const d2 = (x - qx) * (x - qx) + (y - qy) * (y - qy);
        if (d2 < bd) { bd = d2; found = true; _c.st = st; _c.j = j; _c.u = u; _c.qx = qx; _c.qy = qy; }
      }
    }
    if (!found) return null;
    _c.d = Math.sqrt(bd);
    return _c;
  }

  // Place l'esprit sur son trait, à distance R de l'axe, du côté où il se tient
  _place() {
    const p = this.rider, st = p.st, j = p.si;
    const l = st.sl[j] * p.su;
    p.x = st.px[j] + st.tx[j] * l - p.side * st.ty[j] * R;
    p.y = st.py[j] + st.ty[j] * l + p.side * st.tx[j] * R;
    p.vx = p.s * st.tx[j]; p.vy = p.s * st.ty[j];
  }

  _detach() {
    const p = this.rider, st = p.st;
    if (!st) return;
    p.vx = p.s * st.tx[p.si]; p.vy = p.s * st.ty[p.si];
    p.lastSt = st; p.st = null;
    p.noAttach = 0.08; p.airT = 0; p.flight++;
    if (p.vy > 4 && Math.abs(p.s) > 12) this.events.push({ type: 'takeoff', power: p.vy, x: p.x, y: p.y });
  }

  // L'esprit glisse le long d'un trait
  _ride(dt) {
    const p = this.rider, st = p.st;
    if (!st.solid) { this._detach(); return; }
    let j = p.si;
    const tx = st.tx[j], ty = st.ty[j];
    let s = p.s;
    s -= G * ty * dt;                                       // la pente donne ou reprend l'élan
    if (st.type === RED) {
      s = Math.min(s + 58 * dt, MAX_S);                     // vermillon : propulse dans le sens du geste
    } else {
      s -= s * 0.03 * dt;
      const cruise = this.grace > 0 ? GRACE_SPEED : CRUISE;
      const a = Math.abs(s);
      if (a < cruise) s += (a > 1.5 ? Math.sign(s) : (tx >= 0 ? 1 : -1)) * (this.grace > 0 ? 40 : 14) * dt;   // le trait porte l'esprit
    }
    s = clamp(s, -MAX_S, MAX_S);
    p.s = s;

    // tient-il encore au trait ? (pesanteur + force centrifuge : on peut rouler dans une boucle)
    const N = s * s * p.side * st.kap[j] + G * p.side * tx;
    if (N < -0.5) { this._detach(); return; }

    let u = p.su + s * dt / st.sl[j];
    while (u > 1) {
      if (j + 1 >= st.n - 1) { p.si = j; p.su = 1; this._place(); this._detach(); return; }
      const phi = st.turn[j + 1];
      if (p.side * phi > 1.1) p.s = s = s * Math.max(0, Math.cos(phi));     // angle rentrant trop vif : on bute
      const rem = (u - 1) * st.sl[j];
      j++; u = rem / st.sl[j];
    }
    while (u < 0) {
      if (j <= 0) { p.si = 0; p.su = 0; this._place(); this._detach(); return; }
      const phi = st.turn[j];
      if (p.side * phi > 1.1) p.s = s = s * Math.max(0, Math.cos(phi));
      const rem = u * st.sl[j];
      j--; u = 1 + rem / st.sl[j];
    }
    p.si = j; p.su = u;
    this._place();
    st.gilt[j] = 1; st.gilt[j + 1] = 1;

    // un autre trait croise sa route : il y passe, y rebondit ou s'y cogne
    const c = this._contact(p.x, p.y, st);
    if (c) {
      const d = c.d || 1e-4;
      const nx = (p.x - c.qx) / d, ny = (p.y - c.qy) / d;
      if (p.vx * nx + p.vy * ny < -0.6) { this._detach(); p.noAttach = 0; this._touch(c, true); }
    }
    if (p.st) this._gadgets(dt);
  }

  // L'esprit touche un trait : il s'y pose, y rebondit, ou s'y cogne
  _touch(c, sliding) {
    const p = this.rider, st = c.st, j = c.j;
    const tx = st.tx[j], ty = st.ty[j];
    let nx, ny;
    if (c.d > 1e-4) { nx = (p.x - c.qx) / c.d; ny = (p.y - c.qy) / c.d; } else { nx = -ty; ny = tx; }
    p.x = c.qx + nx * R; p.y = c.qy + ny * R;               // d'abord, sortir du trait
    const vn = p.vx * nx + p.vy * ny;
    if (vn > -0.2) return;

    if (st.type === BLUE) {
      // outremer : il rebondit, toujours avec un minimum d'élan
      const out = Math.max(-vn * 0.94, 17);
      p.vx += (out - vn) * nx; p.vy += (out - vn) * ny;
      st.pulse = 1;
      st.gilt[j] = 1; st.gilt[j + 1] = 1;
      this._addGrace(0.06);
      this._gain(15);
      this.events.push({ type: 'bounce', x: p.x, y: p.y });
      return;
    }
    const side = nx * -ty + ny * tx >= 0 ? 1 : -1;
    const vt = p.vx * tx + p.vy * ty;
    const tip = (c.u <= 0 || c.u >= 1) && Math.abs(nx * tx + ny * ty) > 0.5;      // il heurte le bout du trait
    const hold = vt * vt * side * st.kap[j] + G * ny > -0.5;
    if (tip || st.type === WALL || !hold || (p.noAttach > 0 && st === p.lastSt)) {
      const e = tip ? 0.25 : 0.12;
      p.vx -= (1 + e) * vn * nx; p.vy -= (1 + e) * vn * ny;
      if (-vn > 9) this.events.push({ type: 'bonk', impact: -vn });
      return;
    }

    // il se pose
    const sp = Math.hypot(p.vx, p.vy) || 1;
    const long = p.airT > 0.35 && !sliding;
    const fresh = st.owner === 'joueur' && st.flight === p.flight;        // trait peint pendant ce vol
    const perfect = long && fresh && Math.abs(vt) / sp > 0.92 && sp > 13;
    p.st = st; p.si = j; p.su = c.u; p.side = side; p.s = vt;
    if (perfect) {
      // réception parfaite : le trait est venu à sa rencontre, dans l'axe de sa chute
      this.chain++;
      p.s += Math.sign(vt || 1) * (3 + Math.min(this.chain, 4));
      this.ink[INK] = Math.min(INK_MAX[INK], this.ink[INK] + 8);
      if (this.playing) {
        this.stats.receptions++;
        this.stats.bestChain = Math.max(this.stats.bestChain, this.chain);
      }
      this._gain(100 * Math.min(this.chain, 5));
      this._defi('receptions', 1);
      this._addGrace(0.34);
      this.squash = 1;
    } else if (long) {
      if (-vn > 22) { p.s *= 0.6; this.chain = 0; }                        // il s'écrase : l'élan se perd
      this.squash = Math.min(0.8, -vn * 0.035);
    }
    if (long) {
      this.events.push({ type: 'land', perfect, impact: -vn, chain: this.chain, x: p.x, y: p.y, nx, ny, ink: st.type });
      this._splat(c.qx, c.qy, st.type, perfect ? 1.5 : 0.7 + Math.min(0.8, -vn * 0.03));
    }
    this._place();
  }

  // L'esprit vole
  _fly(dt) {
    const p = this.rider;
    p.vy -= G * dt;
    p.vx *= 1 - 0.012 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.airT += dt;
    this._gadgets(dt);
    if (!this.alive) return;
    if (p.y > TOP - RAD && p.vy > 0) { p.y = TOP - RAD; p.vy *= -0.25; }      // bord haut du rouleau
    const c = this._contact(p.x, p.y, null);
    if (c) this._touch(c, false);
    if (p.y < BOTTOM - 2.5) this._rescue();
  }

  // Tombé du rouleau : un filet d'or le cueille et le relance (en survie, il y laisse une vie)
  _rescue() {
    const p = this.rider;
    if (this.vulnerable) this._hurt('chute');
    if (!this.alive) return;
    const x0 = p.x + 2, y0 = BOTTOM + 11;
    const st = new Stroke(GOLD, this.time, Math.random(), 'filet');
    for (let l = 0; l <= 30; l += 0.7) {
      st.add(x0 - 5 + l, y0 + 3.5 - 6.5 * smoothstep(0, 12, l) + 6.5 * smoothstep(12, 30, l) ** 1.3, 0.4);
    }
    this.strokes.push(st);
    p.st = null; p.x = x0 - 3.5; p.y = y0 + 6; p.vx = 15; p.vy = -5; p.airT = 0; p.flight++;
    p.px = p.x; p.py = p.y;
    this.trailN = 0;
    this.invuln = Math.max(this.invuln, 1.8);
    this.chain = 0;
    this.graceMeter *= 0.5;
    if (this.cur) this.endStroke();
    this.plan = null;
    this.events.push({ type: 'rescue' });
  }

  /* -------------------------------- règles ------------------------------- */

  _gain(pts) { if (this.playing) this.score += pts * (this.grace > 0 ? 2 : 1); }

  _defi(type, val) {
    if (!this.playing) return;
    for (let i = 0; i < this.defis.length; i++) {
      const d = this.defis[i];
      if (d.type !== type || d.done) continue;
      d.val += val;
      if (d.val >= d.goal) this._defiDone(i);
    }
  }
  _defiDone(i) {
    this.defis[i].done = true;
    this._gain(300);
    this.events.push({ type: 'defi', index: i });
    if (this.defis.every((x) => x.done)) { this._gain(500); this.events.push({ type: 'defiAll' }); }
  }

  // Inspiration : quand la jauge est pleine, l'encre devient de l'or, et elle est gratuite
  _addGrace(v) {
    if (!this.playing || this.grace > 0) return;
    this.graceMeter = Math.min(1, this.graceMeter + v);
    if (this.graceMeter >= 1) {
      this.grace = GRACE_TIME;
      if (this.cur) this.endStroke();
      this.events.push({ type: 'grace' });
    }
  }

  _hurt(cause) {
    const p = this.rider;
    this.lives--;
    this.invuln = INVULN;
    this.chain = 0;
    this.graceMeter = 0;
    this.squash = 1;
    this.events.push({ type: 'hurt', cause, lives: this.lives });
    this._inkBurst(p.x, p.y, BLOT_COL, 36);
    if (this.lives <= 0) {
      this.alive = false;
      this.spirit.visible = false;
      if (this.cur) this.endStroke();
      for (let i = 0; i < 80; i++) {
        const a = Math.random() * TAU, sp = 2 + Math.random() * 18;
        this._spawn(p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.8, 2.2), rand(0.2, 0.34), GOLD_COL, 1.3, 1, 6, 1.2, 0.04);
      }
      this.events.push({ type: 'death', cause });
    }
  }

  _collect(o, lasso) {
    const n = o.kind === 1 ? 2 : 1;
    this.radiance = Math.min(1, this.radiance + 0.02 * n);
    this.ink[INK] = Math.min(INK_MAX[INK], this.ink[INK] + 2.5 * n);       // chaque lumière rend un peu d'encre
    this.events.push({ type: 'collect', kind: o.kind });
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * TAU, sp = 2 + Math.random() * 7;
      this._spawn(o.x, o.y, Math.cos(a) * sp + (lasso ? 0 : this.rider.vx * 0.5), Math.sin(a) * sp, rand(0.3, 0.7), rand(0.18, 0.3), GOLD_COL, 1.4, 1, 0, 2.5, 0.05);
    }
    if (!this.playing) return;
    this.stats.lights += n;
    this._gain(10 * n);
    this._defi('lumieres', n);
    this._addGrace(0.012 * n);
    if (this.mode === 'survie') {
      this.lifeLights = Math.min(this.lifeGoal, this.lifeLights + n);
      if (this.lifeLights >= this.lifeGoal && this.lives < this.maxLives) {
        this.lives++; this.lifeLights = 0; this.lifeGoal += 30;
        this.events.push({ type: 'life', lives: this.lives });
      }
    }
  }

  _pigment(o) {
    this.ink[o.type] = Math.min(INK_MAX[o.type], this.ink[o.type] + 14);
    this._gain(25);
    this._inkBurst(o.x, o.y, INK_COL[o.type], 12);
    this.events.push({ type: 'pigment', ink: o.type });
  }

  // Objets propres aux peintres : formes rebondissantes, tourbillons, colonnes d'air, flèches, taches
  _gadgets(dt) {
    const p = this.rider;
    for (const g of this.gadgets) {
      if (g.dead) continue;
      const dx = p.x - g.x;
      if (dx < -g.reach || dx > g.reach) continue;
      const dy = p.y - g.y;
      const d2 = dx * dx + dy * dy;

      if (g.type === 'bumper' || g.type === 'pad') {
        const Rg = g.r + RAD;
        if (g.cd > 0 || d2 >= Rg * Rg) continue;
        if (p.st) this._detach();
        const d = Math.sqrt(d2) || 1;
        let nx = dx / d, ny = dy / d;
        if (g.up) { nx *= 0.35; ny = Math.abs(ny) * 0.6 + 0.8; const l = Math.hypot(nx, ny); nx /= l; ny /= l; }
        const vn = p.vx * nx + p.vy * ny;
        if (vn < 0) { p.vx -= 2 * vn * nx; p.vy -= 2 * vn * ny; }
        const sp = Math.max(Math.hypot(p.vx, p.vy) * 1.04, 28);
        let ux = p.vx, uy = p.vy;
        const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
        if (ux < 0.45) { ux = 0.45; uy = (uy < 0 ? -1 : 1) * 0.893; }       // on avance toujours
        if (g.up && uy < 0.5) { uy = 0.5; ux = 0.866; }
        p.vx = ux * sp; p.vy = uy * sp;
        p.x = g.x + nx * Rg; p.y = g.y + ny * Rg;
        g.cd = 0.3; g.flash = 1;
        this._gain(25);
        this._addGrace(0.1);
        this.events.push({ type: 'bump', x: g.x, y: g.y, note: g.note });

      } else if (g.type === 'boost') {
        if (g.cd > 0 || d2 >= (g.r + RAD) ** 2) continue;
        if (p.st) this._detach();
        const sp = Math.max(Math.hypot(p.vx, p.vy) + 12, 40);
        p.vx = Math.cos(g.ang) * sp; p.vy = Math.sin(g.ang) * sp;
        g.cd = 0.5; g.flash = 1;
        this._gain(20);
        this._addGrace(0.12);
        this.events.push({ type: 'boost', x: g.x, y: g.y });

      } else if (g.type === 'blot') {
        if (d2 >= (g.r * 0.8 + RAD) ** 2) continue;
        g.dead = true;
        this._inkBurst(g.x, g.y, BLOT_COL, 26);
        if (this.grace > 0) {
          this._gain(50);
          this.events.push({ type: 'blotPop', x: g.x, y: g.y });
        } else if (this.vulnerable) {
          this._hurt('tache');
        } else if (this.invuln <= 0) {
          // sans enjeu de vie, l'encre englue : l'élan se perd
          if (p.st) p.s *= 0.5; else { p.vx *= 0.5; p.vy *= 0.5; }
          this.events.push({ type: 'blotPop', x: g.x, y: g.y });
        }

      } else if (g.type === 'swirl') {
        if (p.st || d2 >= g.r * g.r) continue;
        const d = Math.sqrt(d2) || 1, fall = 1 - d / g.r;
        const k = 0.5 - 0.5 * dy / d;                    // la volute aspire par le bas, relâche vers le haut
        p.vx += (-dy / d) * 62 * k * fall * dt;
        p.vy += ((dx / d) * 62 * k + 26) * fall * dt;
        p.vx = Math.max(p.vx, 9);
        const sp = Math.hypot(p.vx, p.vy);
        if (sp > 60) { p.vx *= 60 / sp; p.vy *= 60 / sp; }
        if (this.time - g.seen > 0.4) { this._gain(15); this.events.push({ type: 'swirl' }); }
        g.seen = this.time;

      } else if (g.type === 'shaft') {
        if (p.st || Math.abs(dx) > g.w) continue;
        p.vy = Math.min(p.vy + 66 * dt, 26);
        if (this.time - g.seen > 0.4) { this._gain(15); this.events.push({ type: 'shaft' }); }
        g.seen = this.time;
      }
    }
  }

  /* ------------------------------- particules ---------------------------- */

  _spawn(x, y, vx, vy, life, size, col, alpha, kind, grav = 0, drag = 0, stretch = 0) {
    const i = this.pHead;
    this.pHead = (i + 1) % MAX_PART;
    this.pX[i] = x; this.pY[i] = y; this.pVX[i] = vx; this.pVY[i] = vy;
    this.pLife[i] = life; this.pMax[i] = life; this.pSize[i] = size;
    this.pCol[i * 4] = col[0]; this.pCol[i * 4 + 1] = col[1]; this.pCol[i * 4 + 2] = col[2]; this.pCol[i * 4 + 3] = alpha;
    this.pKind[i] = kind; this.pGrav[i] = grav; this.pDrag[i] = drag; this.pStretch[i] = stretch;
  }

  _inkBurst(x, y, col, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = 2 + Math.random() * 13;
      this._spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp + 2, rand(0.4, 1.0), rand(0.14, 0.4), col, 0.95, 0, 26, 0.8);
    }
  }

  // Tache laissée sur le papier par une réception
  _splat(x, y, type, size) {
    if (this.splats.length >= MAX_SPLATS) this.splats.shift();
    this.splats.push({ x, y, type: Math.min(type, 3), size: size * rand(1.2, 2.0), rot: Math.random() * TAU, seed: Math.random() });
  }

  _updateParticles(dt) {
    for (let i = 0; i < MAX_PART; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      const dr = Math.max(0, 1 - this.pDrag[i] * dt);
      this.pVX[i] *= dr;
      this.pVY[i] = this.pVY[i] * dr - this.pGrav[i] * dt;
      this.pX[i] += this.pVX[i] * dt;
      this.pY[i] += this.pVY[i] * dt;
    }
  }

  /* --------------------- ce que le rouleau porte déjà -------------------- */

  _generate(upTo) {
    while (this.nextChunk * CHUNK < upTo) this._genChunk(this.nextChunk++);
  }

  _genChunk(c) {
    const x0 = c * CHUNK;
    const rng = mulberry32(c * 7919 + 13 + this.runSeed);
    const ti = tableauIndex(x0 + CHUNK * 0.5), tab = tableau(ti);
    const rank = c - ti * PER_TAB;                 // rang du tronçon dans son tableau
    const has = (t) => tab.regles.find((r) => r.t === t);
    const orb = (x, y, kind = 0) => this.orbs.push({ x, y, kind, seed: rng(), got: false, pull: 0 });
    const pig = (x, y, type) => this.pigs.push({ x, y, type, seed: rng(), got: false, pull: 0 });
    const gadget = (type, x, y, extra) => this.gadgets.push({
      type, x, y, r: 2.4, reach: 4, seed: rng(), cd: 0, flash: 0, dead: false, seen: -9, skin: 0, ...extra,
    });
    const painted = (type, fn, a, b, hw = 0.46) => {
      const st = new Stroke(type, -100, rng(), 'monde');
      for (let x = a; x <= b + 1e-6; x += 0.7) { const q = fn(x); st.add(q[0], q[1], hw); }
      this.strokes.push(st);
      return st;
    };
    const note = (key, x, y, text) => {
      if (this.noted.has(key)) return;
      this.noted.add(key);
      this.notes.push({ x, y, text, key });
    };

    if (c === 0) {
      // rampe de départ, peinte par le maître : une glissade puis une lèvre
      painted(MASTER, (x) => [x, 17 - 13 * smoothstep(-14, 14, x) + 5 * Math.max(0, (x - 14) / 16) ** 2], -14, 30);
      // premier geste, suggéré au crayon : recevoir l'esprit sur un creux, puis le relancer
      painted(GUIDE, (x) => [x, -2 + 0.02 * (x - 60) ** 2], 45, 78, 0.3);
      note('trace', 40, 15, 'maintiens le clic et trace un trait sous l’esprit');
      note('vol', 86, 14, 'relâche : l’encre revient pendant qu’il vole');
      for (let i = 0; i < 6; i++) orb(84 + i * 4.2, 9 + 4.5 * Math.sin(i / 5 * Math.PI));
      return;
    }

    // --- phrases de lumières : elles dessinent des trajectoires possibles
    const phrases = rank === 0 ? 1 : 2;
    for (let k = 0; k < phrases; k++) {
      const xs = x0 + 8 + rng() * (CHUNK - 55), ys = -8 + rng() * 22;
      const kind = rng();
      if (c === 1 && k === 0 || (kind < 0.2 && c > 1)) {
        // ronde : à cueillir d'un seul trait refermé
        const yc = c === 1 ? 17 : (rng() < 0.6 ? 12 + rng() * 12 : -14 + rng() * 6), xc = c === 1 ? x0 + 60 : xs + 14;
        for (let i = 0; i < 6; i++) orb(xc + 2.3 * Math.cos(i / 6 * TAU), yc + 2.3 * Math.sin(i / 6 * TAU), i === 0 ? 1 : 0);
        if (c === 1) note('lasso', xc - 13, yc + 6.5, 'entoure ces lumières d’un trait refermé');
      } else if (kind < 0.62) {
        const span = 26 + rng() * 18, hgt = 5 + rng() * 6;
        for (let i = 0; i < 8; i++) { const t = i / 7; orb(xs + span * t, ys + 4 * hgt * t * (1 - t) - 2 * t, i === 4 ? 1 : 0); }
      } else if (kind < 0.82) {
        for (let i = 0; i < 9; i++) orb(xs + i * 4.4, ys + 3 * Math.sin(i * 0.8 + rng() * 0.1));
      } else {
        for (let i = 0; i < 7; i++) orb(xs + i * 4.0, ys + 8 - i * 1.9);
      }
    }

    // --- pigments : vermillon et outremer se méritent
    if (c === 2 || rng() < 0.32) {
      const px = c === 2 ? x0 + 40 : x0 + rng() * CHUNK, py = c === 2 ? 4 : -10 + rng() * 30;
      pig(px, py, BLUE);
      if (c === 2) note('bleu', px - 16, py + 7, 'outremer : il rebondit · clic droit (ou 1 · 2 · 3) change d’encre');
    }
    if (c === 3 || rng() < 0.32) {
      const px = c === 3 ? x0 + 40 : x0 + rng() * CHUNK, py = c === 3 ? 0 : -10 + rng() * 30;
      pig(px, py, RED);
      if (c === 3) note('rouge', px - 14, py + 7, 'vermillon : il s’élance, même en montée');
    }

    // --- traits du maître : collines, arches, vagues déjà peintes, à emprunter librement
    const vague = has('vague');
    if (rank > 0 && rng() < (vague ? 0.85 : 0.4)) {
      const xs = x0 + 10 + rng() * 40, len = (vague ? 46 : 32) + rng() * 20, yb = -13 + rng() * 14, A = (vague ? 8 : 4) + rng() * 3.5;
      painted(MASTER, (x) => {
        const t = (x - xs) / len;
        return [x, yb + A * Math.sin(Math.PI * (vague ? Math.pow(t, 1.5) : t))];
      }, xs, xs + len, 0.5);
    }

    // --- barres : montants d'encre qu'il faut franchir
    if (ti >= 1 && rank > 0 && rank < PER_TAB - 1 && rng() < Math.min(0.5, 0.26 + 0.03 * ti)) {
      const bx = x0 + 34 + rng() * 54, fromTop = rng() < 0.4;
      const y0 = fromTop ? TOP - 0.5 : BOTTOM + 0.5, y1 = fromTop ? 13 + rng() * 9 : -6 + rng() * 11;
      const st = new Stroke(WALL, -100, rng(), 'monde');
      for (let i = 0; i <= 14; i++) st.add(bx + 0.25 * Math.sin(i * 1.3), lerp(y0, y1, i / 14), 0.55);
      this.strokes.push(st);
      for (let i = 0; i < 3; i++) orb(bx - 4 + i * 4, y1 + (fromTop ? -4 : 4.5));
      if (ti === 1) note('barre', bx - 22, fromTop ? y1 - 8 : y1 + 9, 'une barre : passe par-dessus… ou par-dessous');
    }

    // --- ce que chaque peintre ajoute à sa toile
    if (rank > 0) {
      const blots = (ti >= 2 ? 1 : 0) + (has('blot') ? 1 + (rng() < 0.5 ? 1 : 0) : 0);
      for (let i = 0; i < blots; i++) {
        const r = 1.6 + rng() * 0.8, bx = x0 + (i + 0.2 + rng() * 0.6) * CHUNK / Math.max(1, blots);
        const by = -8 + rng() * 30;
        gadget('blot', bx, by, { r, reach: r + 1.2 });
        note('tache', bx - 20, by + 6, 'une tache : évite-la, ou efface-la en l’entourant');
      }
      for (const rule of tab.regles) {
        if (rule.t === 'bumper' || rule.t === 'pad') {
          const n = 2 + ((rng() * 2) | 0);
          for (let i = 0; i < n; i++) {
            const r = rule.t === 'pad' ? 1.8 : 2.0 + rng() * 1.0;
            gadget(rule.t, x0 + (i + 0.2 + rng() * 0.6) * CHUNK / n, -6 + rng() * 26,
              { r, reach: r + 1.2, skin: rule.skin || 0, up: rule.t === 'pad' || !!rule.up, note: (rng() * 8) | 0 });
          }
        } else if (rule.t === 'swirl') {
          if (rng() < 0.85) { const r = 7 + rng() * 2.5; gadget('swirl', x0 + rng() * CHUNK, 2 + rng() * 20, { r, reach: r }); }
        } else if (rule.t === 'shaft') {
          if (rng() < 0.8) gadget('shaft', x0 + rng() * CHUNK, (BOTTOM + TOP) / 2, { w: 3.2, reach: 3.2 });
        } else if (rule.t === 'boost') {
          const n = 1 + ((rng() * 2) | 0);
          for (let i = 0; i < n; i++) gadget('boost', x0 + (i + 0.2 + rng() * 0.6) * CHUNK / n, -8 + rng() * 26, { r: 2.2, reach: 3.2, ang: -0.05 + rng() * 0.6 });
        }
      }
    }
  }

  _updateItems(dt) {
    const p = this.rider;
    if (!this.alive) return;
    const sp = Math.hypot(p.vx, p.vy);
    for (const o of this.orbs) {
      if (o.got) continue;
      const dx = p.x - o.x, dy = p.y - o.y, d2 = dx * dx + dy * dy;
      if (d2 > 900 && o.pull <= 0) continue;
      if (d2 < 26 || o.pull > 0) {
        o.pull += dt * 3;                                   // la lumière vient à l'esprit
        const d = Math.sqrt(d2) + 1e-6, m = Math.min((8 + sp) * o.pull * 2.2 * dt, d);
        o.x += dx / d * m; o.y += dy / d * m;
      }
      if (d2 < 2.2) { o.got = true; this._collect(o, false); }
    }
    for (const o of this.pigs) {
      if (o.got) continue;
      const dx = p.x - o.x, dy = p.y - o.y, d2 = dx * dx + dy * dy;
      if (d2 < 16 || o.pull > 0) {
        o.pull += dt * 3;
        const d = Math.sqrt(d2) + 1e-6, m = Math.min((8 + sp) * o.pull * 2.2 * dt, d);
        o.x += dx / d * m; o.y += dy / d * m;
      }
      if (d2 < 2.4) { o.got = true; this._pigment(o); }
    }
  }

  /* ------------------------------ mise à jour ---------------------------- */

  update(dt, cam) {
    this.time += dt;
    const p = this.rider, v = this.view;

    if (this.alive && !this.endView) {
      if (this.autopilot) this._bot(dt); else this._pointer(dt);
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 24 && this.alive) {
        p.px = p.x; p.py = p.y;
        if (p.noAttach > 0) p.noAttach -= STEP;
        if (p.st) this._ride(STEP); else this._fly(STEP);
        this.acc -= STEP; n++;
      }
      if (n === 24) this.acc = 0;
      this._updateItems(dt);
      this._rules(dt);
    }

    // état visuel, interpolé entre deux pas de simulation
    const a = this.alive && !this.endView ? this.acc / STEP : 1;
    v.x = lerp(p.px, p.x, a); v.y = lerp(p.py, p.y, a);
    v.speed = Math.hypot(p.vx, p.vy);
    v.on = !!p.st;
    let target, flip = 1;
    if (p.st) {
      const j = p.si, st = p.st;
      target = Math.atan2(p.side * st.tx[j], -p.side * st.ty[j]) - Math.PI / 2;     // debout sur la normale
      flip = Math.sign(p.s || 1) * p.side < 0 ? -1 : 1;
    } else {
      target = Math.atan2(p.vy, Math.abs(p.vx) + 4);
      flip = p.vx < -2 ? -1 : 1;
    }
    this.angle += angDiff(target, this.angle) * damp(p.st ? 26 : 9, dt);
    this.flip = flip;
    v.angle = this.angle;

    if (cam) this._generate(cam.x + cam.halfW * 2 + 160);
    this._housekeeping(dt, cam);
    this._emit(dt, cam);
    this._updateParticles(dt);

    this.wing += ((p.st ? 0 : 1) - this.wing) * damp(9, dt);
    this.squash *= Math.exp(-dt * 7);
    this.fever += (smoothstep(40, 56, v.speed) - this.fever) * damp(2.5, dt);
    this.radiance = Math.max(0, this.radiance - dt * 0.004);

    // sillage d'or
    if (this.alive && (this.trailN === 0 || (v.x - this.trailX[0]) ** 2 + (v.y - this.trailY[0]) ** 2 > 0.1)) {
      this.trailX.copyWithin(1, 0, TRAIL_MAX - 1);
      this.trailY.copyWithin(1, 0, TRAIL_MAX - 1);
      this.trailX[0] = v.x; this.trailY[0] = v.y;
      this.trailN = Math.min(TRAIL_MAX, this.trailN + 1);
    }

    const out = this.events;
    this.events = this._spare;
    this.events.length = 0;
    this._spare = out;
    return out;
  }

  _rules(dt) {
    const p = this.rider;
    if (this.invuln > 0) this.invuln -= dt;

    // l'encre revient : un filet en permanence, à flots quand l'esprit vole
    this.ink[INK] = Math.min(INK_MAX[INK], this.ink[INK] + (4 + (p.st ? 0 : 13)) * dt);

    // d'un tableau à l'autre
    const ti = tableauIndex(p.x);
    if (ti > this.tabIndex) {
      const eco = this.defis[2];
      if (!eco.done && this.tabStrokes <= eco.goal) this._defiDone(2);
      if (ti >= TABLEAU_COUNT) {
        this.finished = true;
        if (this.cur) this.endStroke();
        this.score += 2000;
        this.events.push({ type: 'finale' });
        return;
      }
      this.tabIndex = ti;
      this.tabStrokes = 0;
      this.defis = makeDefis(ti);
      this.ink[RED] = Math.min(INK_MAX[RED], this.ink[RED] + 8);
      this.ink[BLUE] = Math.min(INK_MAX[BLUE], this.ink[BLUE] + 8);
      if (this.playing) { this._gain(250); this.blancX = Math.min(this.blancX, p.x - 55); }
      this.events.push({ type: 'gate', index: ti });
    }
    this.defis[2].val = this.defis[2].done ? this.defis[2].goal : Math.max(0, this.defis[2].goal - this.tabStrokes);

    if (this.playing) this.score += Math.max(0, p.x - this.lastX) * (this.grace > 0 ? 2 : 1);
    this.lastX = Math.max(this.lastX, p.x);

    if (this.grace > 0) {
      this.grace -= dt;
      if (this.grace <= 0) {
        this.grace = 0; this.graceMeter = 0; this.chain = 0;
        if (this.cur) this.endStroke();
        this.events.push({ type: 'graceEnd' });
      }
    } else if (this.graceMeter > 0) {
      this.graceMeter = Math.max(0, this.graceMeter - dt * 0.012);
    }

    // le Blanc : la toile vierge reprend le rouleau par la gauche
    if (this.mode === 'survie' && this.playing) {
      const speed = Math.min(26, 15 + 0.8 * this.tabIndex) * (this.grace > 0 ? 0.5 : 1);
      this.blancX = Math.max(this.blancX + speed * dt, p.x - BLANC_MAX);
      if (this.blancX >= p.x - 1) {
        if (this.invuln <= 0 && this.grace <= 0) {
          this._hurt('blanc');
          this.blancX = p.x - 45;
        } else {
          this.blancX = p.x - 12;
        }
      }
    } else {
      this.blancX = p.x - BLANC_START;
    }
  }

  // Traits qui sèchent, se dissolvent, sortent du champ ; objets dépassés
  _housekeeping(dt, cam) {
    const left = (cam ? cam.x - cam.halfW : this.rider.x) - 70;
    const erase = this.blancOn && !this.autopilot && !this.endView ? this.blancX - 1 : -Infinity;
    let w = 0;
    for (const st of this.strokes) {
      if (st.pulse > 0) st.pulse *= Math.exp(-dt * 7);
      if (st.dying) st.alpha -= dt * 2.2;
      if (!st.erased && st.maxX < erase && st !== this.rider.st) { st.erased = true; st.solid = false; }
      if (st.alpha <= 0 && st.dying) continue;                       // dissous
      if (st.maxX < left && st !== this.rider.st && st !== this.cur) {
        if (st.n > 1 && st.type !== GUIDE && !st.dying) this.archive.push(st);
        st.solid = false;
        continue;
      }
      this.strokes[w++] = st;
    }
    this.strokes.length = w;
    if (this.archive.length > 2500) this.archive.splice(0, this.archive.length - 2500);
    for (const g of this.gadgets) { if (g.cd > 0) g.cd -= dt; g.flash *= Math.exp(-dt * 6); }
    if ((this.time * 2 | 0) !== this._swept) {
      this._swept = this.time * 2 | 0;
      const keep = (o) => o.x > left && !o.got;
      this.orbs = this.orbs.filter(keep);
      this.pigs = this.pigs.filter(keep);
      this.gadgets = this.gadgets.filter((g) => g.x > left - 12 && !g.dead);
      this.notes = this.notes.filter((n) => n.x > left);
    }
  }

  _emit(dt, cam) {
    const p = this.rider, v = this.view;
    if (this.alive && !this.endView) {
      this.emitAcc += dt * (4 + v.speed * 0.5) * (this.grace > 0 ? 2.5 : 1);
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        if (p.st && Math.random() < 0.55 && this.grace <= 0) {
          // gouttelettes d'encre soulevées par la planche
          const col = INK_COL[Math.min(p.st.type, 3)];
          this._spawn(v.x - p.vx * 0.012, v.y - 0.45, p.vx * 0.3 + rand(-2, 2), rand(1, 5), rand(0.3, 0.7), rand(0.08, 0.18), p.st.type > 3 ? INK_COL[0] : col, 0.85, 0, 24, 0.5);
        } else {
          this._spawn(v.x + rand(-0.4, 0.4), v.y + rand(-0.4, 0.4), p.vx * 0.3, p.vy * 0.3 + rand(-0.5, 1.5), rand(0.4, 0.9), rand(0.1, 0.2), GOLD_COL, 1.0, 1, -1.5, 1.2);
        }
      }
    }
    if (!cam) return;
    // atmosphère du tableau : pollens, feuilles, pétales… seulement là où la peinture a pris
    const amb = tableau(this.tabIndex).ambient;
    this.moteAcc += dt * amb.rate * 0.6;
    while (this.moteAcc >= 1) {
      this.moteAcc -= 1;
      const col = amb.colors ? amb.colors[(Math.random() * amb.colors.length) | 0] : tableau(this.tabIndex).palette[(Math.random() * 4) | 0];
      this._spawn(p.x - rand(4, cam.halfW * 1.2), cam.y + rand(-1, 1) * cam.viewH, rand(amb.vx[0], amb.vx[1]), rand(amb.vy[0], amb.vy[1]),
        rand(amb.life[0], amb.life[1]), rand(amb.size[0], amb.size[1]) * 1.2, col, amb.alpha * 0.8, amb.kind, amb.grav, amb.drag);
    }
  }

  /* ------------------- synchronisation GPU (relatif caméra) -------------- */

  sync(cam, audio) {
    const u = this.uniforms, pu = this.paperUniforms, v = this.view;
    const cover = Math.hypot(cam.halfW, cam.viewH) * 1.03 + 3;

    // frontière entre le tableau de gauche (A) et celui de droite (B)
    const iA = Math.max(0, Math.floor((cam.x - cover) / TABLEAU_LEN));
    const seam = (iA + 1) * TABLEAU_LEN - cam.x;
    const A = tableau(iA), B = tableau(iA + 1);
    u.uStyleA.value = A.style; u.uStyleB.value = B.style;
    u.uSeedA.value = A.seed; u.uSeedB.value = B.seed;
    u.uSeam.value = seam;
    u.uSeamOn.value = seam < cover + 6 ? 1 : 0;

    const wrap = cam.x - (cam.x % 65536);
    const k = pu.uScale.value;
    u.uTime.value = this.time;
    u.uCamTex.value.set(cam.x % 65536, cam.y);
    u.uHalfH.value = cam.viewH; u.uBaseH.value = cam.baseH;
    u.uFever.value = this.fever;
    u.uGrace.value += ((this.grace > 0 ? 1 : 0) - u.uGrace.value) * 0.12;
    u.uBands.value.set(audio.bands[0], audio.bands[1], audio.bands[2]);
    u.uPulse.value = audio.pulse;
    u.uPlayer.value.set(v.x - cam.x, v.y - cam.y);
    u.uSpeed.value = v.speed;
    u.uRadiance.value = this.radiance;

    pu.uCover.value = cover;
    pu.uFront.value = v.x - 1.2 - cam.x;
    pu.uBlancOn.value = this.blancOn && !this.autopilot && !this.endView ? 1 : 0;
    pu.uBlancX.value = this.blancX - cam.x;
    pu.uReveal.value += ((this.endView ? 1 : 0) - pu.uReveal.value) * 0.05;
    pu.uBand.value.set(BOTTOM - cam.y, TOP - cam.y);
    // les astres de chaque tableau sont peints à mi-parcours
    pu.uSunA.value.set(((iA + 0.5) * TABLEAU_LEN - wrap) * k, 0);
    pu.uSunB.value.set(((iA + 1.5) * TABLEAU_LEN - wrap) * k, 0);

    this.frame.visible = seam < cover + 6;
    this.frame.position.set(seam, (BOTTOM + TOP) / 2 - cam.y, 0);
    this.frame.scale.set(3.4, TOP - BOTTOM + 3, 1);

    this._syncStrokes(cam, cover);
    this._syncSpirit(cam);
    this._syncTrail(cam);
    this._syncInstances(cam);
  }

  _syncStrokes(cam, cover) {
    const P = this.skPos, S = this.skS, T = this.skT, M = this.skM, I = this.skIdx;
    const x0 = cam.x - cover, x1 = cam.x + cover;
    let v = 0, q = 0;
    const put = (st) => {
      if (st.n < 2 || st.maxX < x0 || st.minX > x1) return;
      const alpha = this.endView ? 1 : st.erased ? 0 : Math.max(0, st.alpha);
      if (alpha <= 0 || v + st.n * 2 > MAX_SV) return;
      const n = st.n, base = v;
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 2, i);
        let nx = -(st.ty[a] + st.ty[b]), ny = st.tx[a] + st.tx[b];
        const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
        // le pinceau se pose et se relève en pointe
        const L = st.L[i];
        const hw = st.hw[i] * (0.3 + 0.7 * smoothstep(0, 1.1, L)) * (0.3 + 0.7 * smoothstep(0, 1.6, st.total - L)) / 0.70;
        const x = st.px[i] - cam.x, y = st.py[i] - cam.y;
        for (let side = 0; side < 2; side++) {
          const sg = side ? -1 : 1;
          P[v * 3] = x + nx * hw * sg; P[v * 3 + 1] = y + ny * hw * sg; P[v * 3 + 2] = 0;
          S[v * 4] = L; S[v * 4 + 1] = sg; S[v * 4 + 2] = st.hw[i]; S[v * 4 + 3] = st.birth;
          T[v * 4] = st.type; T[v * 4 + 1] = st.seed; T[v * 4 + 2] = st.total; T[v * 4 + 3] = st.gilt[i];
          M[v * 2] = alpha; M[v * 2 + 1] = st.pulse;
          v++;
        }
      }
      for (let i = 0; i < n - 1; i++) {
        const a = base + i * 2;
        I[q++] = a; I[q++] = a + 1; I[q++] = a + 2; I[q++] = a + 2; I[q++] = a + 1; I[q++] = a + 3;
      }
    };
    if (this.endView) for (const st of this.archive) put(st);
    for (const st of this.strokes) put(st);
    const at = this.skAttr;
    at.pos.needsUpdate = at.s.needsUpdate = at.t.needsUpdate = at.m.needsUpdate = at.idx.needsUpdate = true;
    this.skGeo.setDrawRange(0, q);
  }

  _syncSpirit(cam) {
    const v = this.view, su = this.spiritUniforms;
    this.spirit.position.set(v.x - cam.x, v.y - cam.y, 0);
    this.spirit.rotation.z = this.angle;
    const s = 1.5 * Math.pow(cam.viewH / cam.baseH, 0.5);
    this.spirit.scale.set(s * this.flip, s, 1);
    su.uWing.value = this.wing;
    su.uDive.value = 0;
    su.uSquash.value = this.squash;
    su.uGhost.value = this.invuln > 0 && this.alive ? 1 : 0;
  }

  _syncTrail(cam) {
    const v = this.view;
    this.trailMesh.visible = this.alive && !this.endView;
    const boost = this.grace > 0 ? 1 : this.radiance;
    const n = Math.min(this.trailN, Math.floor(16 + 28 * boost));
    if (n < 3) { this.ribGeo.setDrawRange(0, 0); return; }
    const pos = this.ribPos, uv = this.ribUV;
    const width = 0.26 + 0.10 * boost, t = this.time;
    const px = (i) => (i === 0 ? v.x : this.trailX[i]);
    const py = (i) => (i === 0 ? v.y : this.trailY[i]) + Math.sin(i / (n - 1) * 9 - t * 5) * 0.2 * (i / (n - 1));
    for (let i = 0; i < n; i++) {
      const uu = i / (n - 1);
      const x = px(i), y = py(i);
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, n - 1);
      let tx = px(i0) - px(i1), ty = py(i0) - py(i1);
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const w = width * Math.pow(1 - uu, 0.7) * (0.4 + 0.6 * Math.min(1, uu * 6));
      const k = i * 6;
      pos[k] = x - cam.x - ty * w; pos[k + 1] = y - cam.y + tx * w; pos[k + 2] = 0;
      pos[k + 3] = x - cam.x + ty * w; pos[k + 4] = y - cam.y - tx * w; pos[k + 5] = 0;
      const m = i * 4;
      uv[m] = uu; uv[m + 1] = 1; uv[m + 2] = uu; uv[m + 3] = -1;
    }
    this.ribPosAttr.needsUpdate = true;
    this.ribUVAttr.needsUpdate = true;
    this.ribGeo.setDrawRange(0, (n - 1) * 6);
  }

  _syncInstances(cam) {
    const iPos = this.iPos, iSize = this.iSize, iCol = this.iColor, iKind = this.iKind;
    const t = this.time;
    let n = 0;
    const mx = cam.halfW * 1.2 + 14, my = cam.viewH * 1.2 + 14;
    const hideLeft = this.blancOn && !this.autopilot && !this.endView ? this.blancX - cam.x : -Infinity;
    const put = (x, y, rot, w, h, r, g, b, a, kind, misc) => {
      iPos[n * 3] = x; iPos[n * 3 + 1] = y; iPos[n * 3 + 2] = rot;
      iSize[n * 2] = w; iSize[n * 2 + 1] = h;
      iCol[n * 4] = r; iCol[n * 4 + 1] = g; iCol[n * 4 + 2] = b; iCol[n * 4 + 3] = a;
      iKind[n * 2] = kind; iKind[n * 2 + 1] = misc;
      n++;
    };

    // taches laissées par les réceptions
    for (const s of this.splats) {
      const rx = s.x - cam.x, ry = s.y - cam.y;
      if (Math.abs(rx) > mx || Math.abs(ry) > my || rx < hideLeft) continue;
      const c = INK_COL[s.type];
      put(rx, ry, s.rot, s.size, s.size, c[0], c[1], c[2], 0.8, 9, s.seed);
    }

    let ng = 0;
    for (const g of this.gadgets) {
      if (g.dead || ng >= MAX_GADGETS) continue;
      const rx = g.x - cam.x, ry = g.y - cam.y;
      if (Math.abs(rx) > mx || rx < hideLeft) continue;
      const pal = tableau(tableauIndex(g.x)).palette;
      const c = pal[(g.seed * pal.length) | 0];
      const misc = g.skin + g.seed * 0.98, a = 1 + g.flash;
      if (g.type === 'pad') put(rx, ry + Math.sin(t * 1.1 + g.seed * TAU) * 0.3, 0, 4.4, 2.2, c[0], c[1], c[2], a, 3, misc);
      else if (g.type === 'swirl') put(rx, ry, 0, g.r * 2, g.r * 2, c[0], c[1], c[2], a, 4, misc);
      else if (g.type === 'bumper') { const s = g.r * 2.2 * (1 + 0.18 * g.flash); put(rx, ry + Math.sin(t * 1.3 + g.seed * TAU) * 0.3, 0, s, s, c[0], c[1], c[2], a, 5, misc); }
      else if (g.type === 'shaft') put(rx, (BOTTOM + TOP) / 2 - cam.y, 0, g.w * 2.6, TOP - BOTTOM, c[0], c[1], c[2], a, 6, misc);
      else if (g.type === 'boost') { const s = g.r * 2.4 * (1 + 0.25 * g.flash); put(rx, ry, g.ang, s, s, c[0], c[1], c[2], a, 7, misc); }
      else if (g.type === 'blot') { const s = g.r * 3.0; put(rx, ry + Math.sin(t * 0.9 + g.seed * TAU) * 0.4, 0, s, s, 0, 0, 0, 1, 8, misc); }
      ng++;
    }

    let np = 0;
    for (const o of this.pigs) {
      if (o.got || np >= MAX_PIGS) continue;
      const rx = o.x - cam.x, ry = o.y - cam.y;
      if (Math.abs(rx) > mx || rx < hideLeft) continue;
      const c = INK_COL[o.type];
      put(rx, ry + Math.sin(t * 2.0 + o.seed * TAU) * 0.3, 0, 2.6, 2.6, c[0], c[1], c[2], 1, 10, o.seed);
      np++;
    }

    let no = 0;
    for (const o of this.orbs) {
      if (o.got || no >= MAX_ORBS) continue;
      const rx = o.x - cam.x, ry = o.y - cam.y;
      if (Math.abs(rx) > mx || Math.abs(ry) > my || rx < hideLeft) continue;
      const s = o.kind === 1 ? 2.7 : 2.1;
      put(rx, ry + Math.sin(t * 1.7 + o.seed * TAU) * 0.22, 0, s, s, 1.0, 0.8, 0.4, 1, 2, o.seed);
      no++;
    }

    for (let i = 0; i < MAX_PART; i++) {
      const life = this.pLife[i];
      if (life <= 0) continue;
      const f = life / this.pMax[i];
      const vx = this.pVX[i], vy = this.pVY[i], st = this.pStretch[i];
      const sz = this.pSize[i] * (0.55 + 0.45 * f);
      put(this.pX[i] - cam.x, this.pY[i] - cam.y, st > 0 ? Math.atan2(vy, vx) : 0, sz * (1 + Math.hypot(vx, vy) * st), sz,
        this.pCol[i * 4], this.pCol[i * 4 + 1], this.pCol[i * 4 + 2],
        this.pCol[i * 4 + 3] * Math.min(1, f * 3) * Math.min(1, (1 - f) * 12), this.pKind[i], 0);
    }

    this.instGeo.instanceCount = n;
    this.iPosAttr.needsUpdate = true;
    this.iSizeAttr.needsUpdate = true;
    this.iColorAttr.needsUpdate = true;
    this.iKindAttr.needsUpdate = true;
  }
}
