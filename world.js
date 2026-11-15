// world.js — La descente en 3D : un relief peint infini que l'on dévale comme en snowboard.
// Relief et décor engendrés par tronçons, physique de glisse (carving, sauts, figures, rails),
// cadres-portails entre les tableaux, règles de survie (vies, le Blanc), score et défis.
// Tout est rendu relativement à une origine flottante pour rester net sur des kilomètres.

import * as THREE from 'three';
import { TRAIL_VERT, TRAIL_FRAG, FRAME_FRAG } from './shaders.js';
import {
  SKY3D_VERT, SKY3D_FRAG, TERRAIN3D_VERT, TERRAIN3D_FRAG, PROP_VERT, PROP_FRAG,
  RAIL_VERT, RAIL_FRAG, FRAME3D_VERT, RIDER_VERT, RIDER_FRAG, POINTS_VERT, POINTS_FRAG,
} from './shaders3d.js';
import { TABLEAU_LEN, TABLEAU_COUNT, tableau, tableauIndex } from './tableaux.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const rand = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

const GOLD = [1.0, 0.78, 0.32];
const INK = [0.07, 0.04, 0.08];

/* -------------------------------------------------------------------------- */
/*  Le relief : une vallée qui serpente, des bosses, des tremplins             */
/*  s = distance parcourue vers le bas (s = -z), u = écart à l'axe de la vallée */
/* -------------------------------------------------------------------------- */

const SLOPE = 0.20;
export const baseY = (s) => -(SLOPE * s + 14 * Math.sin(s * 0.0052) + 6 * Math.sin(s * 0.013 + 1.1));
export const centerX = (s) => 46 * Math.sin(s * 0.0041) + 20 * Math.sin(s * 0.0107 + 2.0);

function hash2(ix, iz) {
  let n = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash2(ix, iz), hash2(ix + 1, iz), ux), lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), ux), uz);
}

// Tremplins : une rampe tous les KICK_P mètres, sur une ligne tirée au sort
const KICK_P = 200;
const kickCache = new Map();
export function kickerInfo(k) {
  let ki = kickCache.get(k);
  if (!ki) {
    ki = { on: k >= 1 && hash2(k, 7) > 0.2, u: (hash2(k, 19) - 0.5) * 40, H: 3.0 + 2.4 * hash2(k, 31), lip: (k + 0.975) * KICK_P };
    kickCache.set(k, ki);
    if (kickCache.size > 400) kickCache.delete(kickCache.keys().next().value);
  }
  return ki;
}
function kickerY(s, u) {
  const k = Math.floor(s / KICK_P);
  const ki = kickerInfo(k);
  if (!ki.on) return 0;
  const t = s / KICK_P - k;
  if (t < 0.84 || t > 0.992) return 0;
  const ramp = smoothstep(0.84, 0.975, t) * (1 - smoothstep(0.975, 0.992, t));
  return ki.H * ramp * smoothstep(11, 5.5, Math.abs(u - ki.u));
}

// La houle du relief suit le tableau traversé (Hokusai creuse, Monet apaise)
function rollAmp(s) {
  const b = Math.max(0, s) / TABLEAU_LEN;
  const i = Math.floor(b);
  const m = smoothstep(0.92, 1, b - i);
  const a = tableau(i).waves[0];
  return (m > 0 ? a + (tableau(i + 1).waves[0] - a) * m : a) / 2.4;
}

export function terrainY(x, z) {
  const s = -z;
  const u = x - centerX(s);
  const a = Math.abs(u);
  let y = baseY(s);
  if (a > 38) {                                   // versants de la vallée : un demi-tube géant, très ouvert
    const w = (a - 38) / 40;
    y += w * w * 10;
  }
  y += rollAmp(s) * (1.6 * Math.sin(s * 0.05 + 0.6 * Math.sin(u * 0.03)) + 0.9 * Math.sin(s * 0.021 + u * 0.05));
  y += 1.5 * (vnoise(x * 0.045, z * 0.045) - 0.5);
  y += kickerY(s, u);
  return y;
}

const _n = [0, 1, 0];
function terrainNormal(x, z, out = _n) {
  const e = 0.6;
  const dx = terrainY(x + e, z) - terrainY(x - e, z);
  const dz = terrainY(x, z + e) - terrainY(x, z - e);
  const l = Math.hypot(dx, 2 * e, dz);
  out[0] = -dx / l; out[1] = 2 * e / l; out[2] = -dz / l;
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Constantes de jeu                                                          */
/* -------------------------------------------------------------------------- */

const G = 26;               // gravité ressentie sur la pente
const AIR_G = 23;           // gravité en vol
const STEP = 1 / 120;
const MAX_S = 62;
const JUMP = 6.5, JUMP_CHARGE = 6.5;
const SPIN = 5.6, FLIP = 6.0;         // vitesses de rotation des figures (rad/s)
const START_LIVES = 3, MAX_LIVES = 4;
const INVULN = 2.4;
const MAX_WINGS = 3, WING_COST = 6;
const GRACE_TIME = 7, GRACE_SPEED = 52;
const BLANC_START = 110, BLANC_MAX = 170;
const hurtImpact = (tab) => Math.max(25, 32 - tab * 0.5);

const CH = 120;             // longueur d'un tronçon
const CH_ROWS = 45, CH_COLS = 80;
const HALF_W = 150;
const AHEAD = 12, BEHIND = 1;
const TRAIL_MAX = 56;
const MAX_PART = 1600;
const MAX_ORBS = 500;
const MAX_PROPS = 700;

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
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
};

// Trois défis par tableau
function makeDefis(i) {
  return [
    { type: 'figures', goal: 2 + Math.min(3, Math.floor(i / 3)) },
    { type: 'lumieres', goal: Math.min(70, 30 + i * 4) },
    { type: 'rails', goal: 2 },
  ].map((d) => ({ ...d, val: 0, done: false }));
}

/* -------------------------------------------------------------------------- */
/*  Le monde                                                                   */
/* -------------------------------------------------------------------------- */

export class World {
  constructor(scene) {
    this.scene = scene;
    this.origin = new THREE.Vector3();

    // uniformes partagés (ceux des bibliothèques 2D + ceux du monde 3D)
    this.uniforms = {
      uTime: { value: 0 }, uCamTex: { value: new THREE.Vector2() },
      uHalfH: { value: 15 }, uBaseH: { value: 15 }, uAspect: { value: 1.75 },
      uStyleA: { value: 0 }, uStyleB: { value: 4 },
      uSeam: { value: 1e6 }, uSeamOn: { value: 0 },
      uProgA: { value: 0 }, uSeedA: { value: 0 }, uSeedB: { value: 0 },
      uGrace: { value: 0 }, uFever: { value: 0 }, uAlt: { value: 0 },
      uBands: { value: new THREE.Vector3() }, uPulse: { value: 0 },
      uPlayer: { value: new THREE.Vector2() }, uSpeed: { value: 0 },
      uAmp: { value: 4 }, uRadiance: { value: 0 },
      // 3D
      uOriginW: { value: new THREE.Vector3() },
      uCam: { value: new THREE.Vector3() },
      uPortal: { value: new THREE.Vector4() }, uPortalTop: { value: 0 },
      uSeamZ: { value: -1e9 }, uSeamOn3: { value: 0 },
      uBlancZ: { value: 1e9 }, uBlancOn: { value: 0 }, uBlancSky: { value: 0 },
      uHazeA: { value: new THREE.Vector3(0.9, 0.8, 0.7) }, uHazeB: { value: new THREE.Vector3(0.9, 0.8, 0.7) },
      uSun: { value: new THREE.Vector3(0.38, 0.72, -0.58).normalize() },
      uRider: { value: new THREE.Vector3() },
      uShock3: { value: new THREE.Vector4() }, uShockCol3: { value: new THREE.Vector3(1, 0.8, 0.3) },
    };

    this.events = [];
    this._spare = [];
    this.rider = {};
    this.steer = 0;            // -1 gauche .. +1 droite
    this.pitchIn = 0;          // saltos : -1 arrière .. +1 avant
    this.chunks = new Map();

    // particules (positions absolues, en double précision)
    this.pX = new Float64Array(MAX_PART); this.pY = new Float64Array(MAX_PART); this.pZ = new Float64Array(MAX_PART);
    this.pV = new Float32Array(MAX_PART * 3);
    this.pLife = new Float32Array(MAX_PART); this.pMax = new Float32Array(MAX_PART);
    this.pSize = new Float32Array(MAX_PART); this.pCol = new Float32Array(MAX_PART * 4);
    this.pKind = new Float32Array(MAX_PART); this.pGrav = new Float32Array(MAX_PART); this.pDrag = new Float32Array(MAX_PART);

    this.trail = new Float64Array(TRAIL_MAX * 6);     // (x, y, z, côté x, côté y, côté z)

    this._buildSky();
    this._buildProps();
    this._buildFrame();
    this._buildTrail();
    this._buildPoints();
    this._buildRider();

    this.terrainMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: TERRAIN3D_VERT, fragmentShader: TERRAIN3D_FRAG,
    });
    this.railMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: RAIL_VERT, fragmentShader: RAIL_FRAG, vertexColors: true, side: THREE.DoubleSide,
    });

    this.autopilot = true;
    this.reset('paisible');
  }

  /* ------------------------------ nouvelle partie ------------------------ */

  reset(mode) {
    this.mode = mode;                       // 'paisible' | 'survie'
    const z0 = -30, x0 = centerX(30);
    Object.assign(this.rider, {
      x: x0, y: terrainY(x0, z0), z: z0, vx: 0, vy: -2, vz: -14,
      yaw: 0, pitch: 0, spin: 0, ground: true, rail: null, railT: 0, railV: 0, railDist: 0,
      air: 0, tumble: 0, lean: 0, railCd: 0, propCd: 0,
    });
    this.hold = false; this.inputHold = false; this.charge = 0;
    this.steer = 0; this.pitchIn = 0;
    this.acc = 0; this.time = 0;
    this.events.length = 0;
    this.slip = 0;

    this.alive = true;
    this.finished = false;           // toutes les toiles traversées
    this.lives = START_LIVES; this.maxLives = MAX_LIVES;
    this.invuln = 0;
    this.lifeLights = 0; this.lifeGoal = 70;
    this.blancS = 30 - BLANC_START;
    this.blancOn = mode === 'survie';

    this.wings = 1; this.wingLights = 0;
    this.chain = 0; this.graceMeter = 0; this.grace = 0; this.radiance = 0;
    this.fever = 0;

    this.tabIndex = 0;
    this.score = 0; this.lastS = 30;
    this.defis = makeDefis(0);
    this.stats = { lights: 0, figures: 0, bestFigure: 0, rails: 0, maxSpeed: 0 };

    this.shock = { x: 0, z: 0, r: 0, a: 0 };
    this.trailN = 0;
    this.pLife.fill(0); this.pHead = 0;
    this.emitAcc = 0; this.moteAcc = 0;
    this.upN = [0, 1, 0];
    this.riderGroup.visible = true;
    this.aiJump = false;

    for (const ch of this.chunks.values()) this._disposeChunk(ch);
    this.chunks.clear();
    this._updateChunks();
  }

  get playing() { return !this.autopilot && this.alive; }
  get vulnerable() { return this.mode === 'survie' && this.playing && this.invuln <= 0 && this.grace <= 0; }
  get s() { return -this.rider.z; }
  get speed() { const p = this.rider; return Math.hypot(p.vx, p.vy, p.vz); }

  /* ------------------------------ construction --------------------------- */

  _buildSky() {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: SKY3D_VERT, fragmentShader: SKY3D_FRAG,
      side: THREE.BackSide, depthWrite: false,
    });
    const sky = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.scene.add(sky);
  }

  _buildProps() {
    const mat = () => new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: PROP_VERT, fragmentShader: PROP_FRAG });
    const cone = new THREE.ConeGeometry(1, 1, 9, 5); cone.translate(0, 0.5, 0);
    const blob = new THREE.IcosahedronGeometry(1, 2);
    const trunk = new THREE.CylinderGeometry(0.8, 1, 1, 7, 3); trunk.translate(0, 0.5, 0);
    this.props = {};
    for (const [name, geo] of [['cone', cone], ['blob', blob], ['trunk', trunk]]) {
      const m = new THREE.InstancedMesh(geo, mat(), MAX_PROPS);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PROPS * 3), 3);
      m.count = 0;
      m.frustumCulled = false;
      this.scene.add(m);
      this.props[name] = m;
    }
    this.propAnchor = new THREE.Vector3();
  }

  // Cadre doré monumental dressé en travers de la vallée
  _buildFrame() {
    const mat = (scale) => new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uvScale: { value: scale } }, vertexShader: FRAME3D_VERT, fragmentShader: FRAME_FRAG,
    });
    this.frame = new THREE.Group();
    const W = 44, Ht = 62, T = 5;
    const post = new THREE.BoxGeometry(T, Ht + 30, T);
    const left = new THREE.Mesh(post, mat(26)); left.position.set(-W, Ht / 2 - 15, 0);
    const right = new THREE.Mesh(post, mat(26)); right.position.set(W, Ht / 2 - 15, 0);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(T, 2 * W + T, T), mat(28));
    beam.rotation.z = Math.PI / 2; beam.position.set(0, Ht, 0);
    this.frame.add(left, right, beam);
    this.frameSize = { W: W - T / 2, top: Ht - T / 2 };
    this.scene.add(this.frame);
  }

  _buildTrail() {
    const n = TRAIL_MAX;
    this.trPos = new Float32Array(n * 2 * 3);
    this.trUV = new Float32Array(n * 2 * 2);
    const idx = new Uint16Array((n - 1) * 6);
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], i * 6); }
    this.trGeo = new THREE.BufferGeometry();
    this.trPosAttr = new THREE.BufferAttribute(this.trPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.trUVAttr = new THREE.BufferAttribute(this.trUV, 2).setUsage(THREE.DynamicDrawUsage);
    this.trGeo.setAttribute('position', this.trPosAttr);
    this.trGeo.setAttribute('aUV', this.trUVAttr);
    this.trGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.trGeo.setDrawRange(0, 0);
    this.trailMesh = new THREE.Mesh(this.trGeo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, side: THREE.DoubleSide, ...PREMULTIPLIED,
    }));
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 5;
    this.scene.add(this.trailMesh);
  }

  _buildPoints() {
    const make = (cap) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(cap * 3), col = new Float32Array(cap * 4), size = new Float32Array(cap * 2);
      const a = {
        pos, col, size,
        posAttr: new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage),
        colAttr: new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage),
        sizeAttr: new THREE.BufferAttribute(size, 2).setUsage(THREE.DynamicDrawUsage),
      };
      geo.setAttribute('position', a.posAttr);
      geo.setAttribute('aColor', a.colAttr);
      geo.setAttribute('aSize', a.sizeAttr);
      geo.setDrawRange(0, 0);
      const pts = new THREE.Points(geo, this.pointsMat);
      pts.frustumCulled = false;
      pts.renderOrder = 6;
      this.scene.add(pts);
      a.geo = geo;
      return a;
    };
    this.pointsMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uniforms.uTime, uScale: { value: 800 } },
      vertexShader: POINTS_VERT, fragmentShader: POINTS_FRAG, ...PREMULTIPLIED,
    });
    this.orbPts = make(MAX_ORBS);
    this.partPts = make(MAX_PART);
  }

  // L'esprit : un surfeur d'or sur sa planche-pinceau, cape au vent
  _buildRider() {
    const mat = (col, side = THREE.FrontSide) => new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Vector3(...col) }, uGhost: { value: 0 }, uTime: this.uniforms.uTime, uGlow: { value: 0 } },
      vertexShader: RIDER_VERT, fragmentShader: RIDER_FRAG, side,
    });
    const gold = mat([1.0, 0.74, 0.26]), wood = mat([0.42, 0.20, 0.07]), pale = mat([1.0, 0.88, 0.55]);
    const cape = mat([0.93, 0.36, 0.14], THREE.DoubleSide);
    this.riderMats = [gold, wood, pale, cape];
    // matières partagées par les pinceaux géants et les anneaux
    this.brushMats = [mat([0.50, 0.26, 0.10]), mat([1.0, 0.76, 0.28]), mat([0.9, 0.3, 0.2])];
    this.hoopMat = mat([1.0, 0.80, 0.34]);
    this.hoopGeo = new THREE.TorusGeometry(4.4, 0.32, 8, 40);
    const g = new THREE.Group();
    const Y = new THREE.Vector3(0, 1, 0);
    // membre : une capsule tendue entre deux points
    const limb = (ax, ay, az, bx, by, bz, r, m) => {
      const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz);
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, A.distanceTo(B), 3, 8), m);
      mesh.position.copy(A).add(B).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(Y, B.clone().sub(A).normalize());
      return mesh;
    };
    const box = (sx, sy, sz, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); return b; };

    // planche : un pinceau plat — manche de bois, virole d'or, touffe claire à l'avant
    const board = new THREE.Group();
    board.add(box(0.40, 0.06, 1.35, wood, 0, 0.04, 0.12));
    board.add(box(0.42, 0.08, 0.20, gold, 0, 0.04, -0.60));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.55, 8), pale);
    tip.rotation.x = -Math.PI / 2; tip.position.set(0, 0.05, -0.96); tip.scale.set(1, 1, 0.35);
    board.add(tip);
    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 6), wood);
    tail.position.set(0, 0.04, 0.80); tail.scale.set(1, 0.18, 0.7);
    board.add(tail);
    g.add(board);

    // corps : de trois quarts, genoux fléchis, épaules ouvertes vers la pente
    const body = new THREE.Group();
    body.add(limb(0.00, 0.10, -0.34, 0.13, 0.46, -0.30, 0.085, gold));   // tibia avant
    body.add(limb(0.13, 0.46, -0.30, 0.02, 0.78, -0.12, 0.105, gold));   // cuisse avant
    body.add(limb(0.00, 0.10, 0.34, 0.14, 0.46, 0.30, 0.085, gold));     // tibia arrière
    body.add(limb(0.14, 0.46, 0.30, 0.02, 0.78, 0.12, 0.105, gold));     // cuisse arrière
    body.add(limb(0.02, 0.80, 0.00, -0.02, 1.24, -0.10, 0.17, gold));    // buste, penché vers l'avant
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 10), pale);
    head.position.set(-0.02, 1.53, -0.15);
    body.add(head);
    // bras : pivots aux épaules, ouverts en balancier
    this.armF = new THREE.Group(); this.armF.position.set(0.10, 1.24, -0.20);
    this.armF.add(limb(0, 0, 0, 0.30, -0.16, -0.26, 0.062, gold), limb(0.30, -0.16, -0.26, 0.50, -0.14, -0.50, 0.055, gold));
    this.armB = new THREE.Group(); this.armB.position.set(-0.12, 1.24, 0.02);
    this.armB.add(limb(0, 0, 0, -0.30, -0.14, 0.24, 0.062, gold), limb(-0.30, -0.14, 0.24, -0.52, -0.10, 0.46, 0.055, gold));
    body.add(this.armF, this.armB);
    g.add(body);

    // cape : un ruban accroché aux épaules, que la vitesse étire
    const CS = 12;
    this.capePos = new Float32Array((CS + 1) * 2 * 3);
    const cgeo = new THREE.BufferGeometry();
    this.capeAttr = new THREE.BufferAttribute(this.capePos, 3).setUsage(THREE.DynamicDrawUsage);
    cgeo.setAttribute('position', this.capeAttr);
    const cidx = [];
    for (let i = 0; i < CS; i++) { const a = i * 2; cidx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    cgeo.setIndex(cidx);
    cgeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((CS + 1) * 2 * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    this.capeMesh = new THREE.Mesh(cgeo, cape);
    this.capeMesh.frustumCulled = false;
    this.capeSeg = CS;
    body.add(this.capeMesh);

    this.riderBody = body;
    this.riderGroup = g;
    g.scale.setScalar(1.45);
    this.scene.add(g);
  }

  /* ------------------------------ tronçons ------------------------------- */

  _genChunk(k) {
    const s0 = k * CH;
    const rng = mulberry32(k * 7919 + 101);
    const tab = tableau(tableauIndex(s0 + CH * 0.5));
    const oY = baseY(s0);
    const ch = { k, s0, origin: new THREE.Vector3(0, oY, -s0), props: [], rails: [], orbs: [], hoops: [], tab };

    // --- maillage du relief
    const nr = CH_ROWS + 1, nc = CH_COLS + 1;
    const pos = new Float32Array(nr * nc * 3), nor = new Float32Array(nr * nc * 3), rel = new Float32Array(nr * nc);
    const tmp = [0, 1, 0];
    let v = 0;
    for (let j = 0; j < nr; j++) {
      const s = s0 + (j / CH_ROWS) * CH, z = -s, cx = centerX(s), by = baseY(s);
      for (let i = 0; i < nc; i++) {
        const t = (i / CH_COLS) * 2 - 1;
        const u = HALF_W * (0.35 * t + 0.65 * Math.sign(t) * Math.pow(Math.abs(t), 2.2));   // maillage serré au centre
        const x = cx + u, y = terrainY(x, z);
        pos[v * 3] = x; pos[v * 3 + 1] = y - oY; pos[v * 3 + 2] = z + s0;
        terrainNormal(x, z, tmp);
        nor[v * 3] = tmp[0]; nor[v * 3 + 1] = tmp[1]; nor[v * 3 + 2] = tmp[2];
        rel[v] = y - by;
        v++;
      }
    }
    const idx = new Uint32Array(CH_ROWS * CH_COLS * 6);
    let q = 0;
    for (let j = 0; j < CH_ROWS; j++) {
      for (let i = 0; i < CH_COLS; i++) {
        const a = j * nc + i, b = a + 1, c = a + nc, d = c + 1;
        idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('aRel', new THREE.BufferAttribute(rel, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    ch.mesh = new THREE.Mesh(geo, this.terrainMat);
    ch.mesh.frustumCulled = false;
    this.scene.add(ch.mesh);

    const ki = kickerInfo(Math.floor((s0 + CH * 0.5) / KICK_P));
    const kiN = kickerInfo(Math.floor((s0 + CH * 0.5) / KICK_P) + 1);
    const nearKick = (s, u) => (ki.on && Math.abs(s - ki.lip) < 70 && Math.abs(u - ki.u) < 12)
      || (kiN.on && Math.abs(s - kiN.lip) < 70 && Math.abs(u - kiN.u) < 12);
    const orb = (x, y, z, kind = 0) => ch.orbs.push({ x, y, z, kind, got: false, pull: 0, seed: rng() });

    // --- arbres et formes : denses sur les flancs, quelques-uns en slalom dans la vallée
    const ar = tab.arbres;
    const nPath = k < 4 ? 0 : 3;                    // les premières centaines de mètres sont dégagées
    for (let i = 0; i < 30; i++) {
      const s = s0 + rng() * CH;
      const inPath = i < nPath;
      const u = inPath ? (rng() - 0.5) * 60 : (rng() < 0.5 ? -1 : 1) * (36 + rng() * 70);
      if (inPath && nearKick(s, u)) continue;
      const x = centerX(s) + u, z = -s, y = terrainY(x, z);
      const tint = ar.teintes[(rng() * ar.teintes.length) | 0];
      const tint2 = ar.teintes[(rng() * ar.teintes.length) | 0];
      const sc = 0.8 + rng() * 0.7;
      ch.props.push({ x, y, z, sc, tint, tint2, forme: ar.forme, tronc: ar.tronc, r: ar.forme === 'cypres' ? 0.75 * sc : 0.5 * sc, h: 9 * sc, rot: rng() * TAU, sh: rng() });
    }

    // --- surfaces de glisse : coups de pinceau suspendus et pinceaux géants.
    // Tous partent au ras du sol : il suffit d'arriver dessus pour s'y accrocher.
    const nRails = k < 1 ? 0 : (rng() < 0.45 ? 2 : 1);
    for (let j = 0; j < nRails; j++) {
      const brush = rng() < 0.35;
      const rs0 = s0 + 6 + rng() * 40, u0 = (rng() - 0.5) * 48;
      const L = brush ? 26 + rng() * 12 : 62 + rng() * 50;
      const n = Math.floor(L / 1.5) + 1;
      const pts = new Float64Array(n * 3);
      const hMax = brush ? 3.4 + rng() * 1.6 : 1.8 + rng() * 3.8;
      const wav = brush ? 0 : (rng() - 0.5) * 18, ph = rng() * TAU;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), s = rs0 + t * L;
        const u = u0 + wav * Math.sin(t * Math.PI * 1.3 + ph) * t;
        const x = centerX(s) + u, z = -s;
        // le ruban s'élève puis redescend et finit en lèvre ; le pinceau est une rampe droite
        const h = brush ? 0.3 + hMax * t
          : 0.3 + hMax * Math.max(0, Math.sin(Math.PI * Math.min(1, t * 1.1))) ** 1.1 + 1.3 * smoothstep(0.84, 1, t);
        pts[i * 3] = x; pts[i * 3 + 1] = terrainY(x, z) + h; pts[i * 3 + 2] = z;
      }
      const rail = { pts, n, s0: rs0, u0, ds: L / (n - 1), seed: rng(), brush, color: tab.palette[(rng() * tab.palette.length) | 0] };
      rail.mesh = brush ? this._brushMesh(rail) : this._railMesh(rail);
      this.scene.add(rail.mesh);
      ch.rails.push(rail);
      for (let i = 3; i < n - 1; i += 3) orb(pts[i * 3], pts[i * 3 + 1] + 1.4, pts[i * 3 + 2], rng() < 0.2 ? 1 : 0);
    }

    // --- anneaux : un cercle d'or suspendu après chaque tremplin, à traverser en plein vol
    for (const kk of [ki, kiN]) {
      if (!kk.on || kk.lip < s0 || kk.lip >= s0 + CH) continue;
      const hs = kk.lip + 26, hx = centerX(hs) + kk.u;
      const hoop = { x: hx, y: terrainY(centerX(kk.lip) + kk.u, -kk.lip) + 5.2 - (baseY(kk.lip) - baseY(hs)) * 0.4, z: -hs, r: 4.4, done: false };
      hoop.mesh = new THREE.Mesh(this.hoopGeo, this.hoopMat);
      hoop.mesh.frustumCulled = false;
      this.scene.add(hoop.mesh);
      ch.hoops.push(hoop);
    }

    // --- lumières : lignes à suivre, arches au-dessus des tremplins
    if (k >= 1) {
      const lanes = 1 + ((rng() * 2) | 0);
      for (let l = 0; l < lanes; l++) {
        const ls = s0 + rng() * (CH - 40), u = (rng() - 0.5) * 50, dir = (rng() - 0.5) * 0.5;
        for (let i = 0; i < 7; i++) {
          const s = ls + i * 5.5, uu = u + dir * i * 5.5;
          const x = centerX(s) + uu, z = -s;
          orb(x, terrainY(x, z) + 1.2, z);
        }
      }
      for (const kk of [ki, kiN]) {
        if (!kk.on || kk.lip < s0 || kk.lip >= s0 + CH) continue;
        for (let i = 1; i <= 7; i++) {
          const t = i * 0.16, s = kk.lip + 36 * t;
          const x = centerX(s) + kk.u, z = -s;
          orb(x, terrainY(centerX(kk.lip) + kk.u, -kk.lip) + 1.5 + 10 * t - 0.5 * AIR_G * 0.62 * t * t - (baseY(kk.lip) - baseY(s)) * 0.55, z, i === 4 ? 1 : 0);
        }
      }
    }
    return ch;
  }

  // Ruban épais : un tube aplati le long du rail
  _railMesh(rail) {
    const { pts, n } = rail;
    const R = 6;
    const pos = new Float32Array(n * R * 3), dat = new Float32Array(n * R * 3), col = new Float32Array(n * R * 3);
    const ox = pts[0], oy = pts[1], oz = pts[2];
    let len = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = pts[b * 3] - pts[a * 3], ty = pts[b * 3 + 1] - pts[a * 3 + 1], tz = pts[b * 3 + 2] - pts[a * 3 + 2];
      const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
      // côté = tangent x haut
      let sx = -tz, sz = tx; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
      const ux = -ty * sz, uy = tz * sx - tx * sz, uz = ty * sx;        // haut = côté x tangent
      if (i > 0) len += Math.hypot(pts[i * 3] - pts[(i - 1) * 3], pts[i * 3 + 1] - pts[(i - 1) * 3 + 1], pts[i * 3 + 2] - pts[(i - 1) * 3 + 2]);
      const taper = Math.pow(Math.max(0, Math.sin(Math.PI * i / (n - 1))), 0.35);   // le sinus peut passer sous zéro par arrondi
      for (let r = 0; r < R; r++) {
        const ang = (r / R) * TAU, c = Math.cos(ang), sn = Math.sin(ang);
        const w = 0.44 * taper * c, h = 0.22 * taper * sn - 0.22 * taper;
        const v = (i * R + r) * 3;
        pos[v] = pts[i * 3] - ox + sx * w + ux * h;
        pos[v + 1] = pts[i * 3 + 1] - oy + uy * h;
        pos[v + 2] = pts[i * 3 + 2] - oz + sz * w + uz * h;
        dat[v] = len; dat[v + 1] = c; dat[v + 2] = rail.seed;
        col[v] = rail.color[0]; col[v + 1] = rail.color[1]; col[v + 2] = rail.color[2];
      }
    }
    const idx = new Uint16Array((n - 1) * R * 6);
    let q = 0;
    for (let i = 0; i < n - 1; i++) {
      for (let r = 0; r < R; r++) {
        const a = i * R + r, b = i * R + (r + 1) % R, c = a + R, d = b + R;
        idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aRail', new THREE.BufferAttribute(dat, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(geo, this.railMat);
    mesh.frustumCulled = false;
    mesh.userData.origin = new THREE.Vector3(ox, oy, oz);
    return mesh;
  }

  // Pinceau géant couché sur la pente : on monte par le manche, on décolle par la touffe
  _brushMesh(rail) {
    const { pts, n } = rail;
    const A = new THREE.Vector3(pts[0], pts[1], pts[2]), B = new THREE.Vector3(pts[(n - 1) * 3], pts[(n - 1) * 3 + 1], pts[(n - 1) * 3 + 2]);
    const g = new THREE.Group();
    g.userData.origin = A.clone();
    const dir = B.clone().sub(A), len = dir.length();
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const piece = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.frustumCulled = false; g.add(m); };
    // l'arête de glisse passe par le dessus : le manche est décalé d'un rayon vers le bas (z local)
    const R = 0.62;
    const handle = new THREE.CylinderGeometry(R * 0.9, R * 0.5, len * 0.74, 10, 1); handle.translate(0, 0, -R);
    const ferrule = new THREE.CylinderGeometry(R * 1.05, R * 0.95, len * 0.10, 10, 1); ferrule.translate(0, 0, -R);
    const tuft = new THREE.ConeGeometry(R * 1.25, len * 0.24, 10, 3); tuft.translate(0, 0, -R);
    piece(handle, this.brushMats[0], len * 0.37);
    piece(ferrule, this.brushMats[1], len * 0.79);
    const tm = this.brushMats[2].clone();
    tm.uniforms = { ...this.brushMats[2].uniforms, uCol: { value: new THREE.Vector3(rail.color[0], rail.color[1], rail.color[2]) } };
    piece(tuft, tm, len * 0.96);
    return g;
  }

  _disposeChunk(ch) {
    this.scene.remove(ch.mesh);
    ch.mesh.geometry.dispose();
    for (const r of ch.rails) {
      this.scene.remove(r.mesh);
      r.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    for (const h of ch.hoops) this.scene.remove(h.mesh);
  }

  _updateChunks() {
    const k0 = Math.max(0, Math.floor(this.s / CH) - BEHIND), k1 = Math.floor(this.s / CH) + AHEAD;
    let changed = false;
    for (let k = k0; k <= k1; k++) {
      if (!this.chunks.has(k)) { this.chunks.set(k, this._genChunk(k)); changed = true; }
    }
    for (const [k, ch] of this.chunks) {
      if (k < k0 || k > k1) {
        if (this.rider.rail && ch.rails.includes(this.rider.rail)) continue;
        this._disposeChunk(ch); this.chunks.delete(k); changed = true;
      }
    }
    if (changed) this._rebuildProps();
  }

  _rebuildProps() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const count = { cone: 0, blob: 0, trunk: 0 };
    this.propAnchor.copy(this.origin);
    const A = this.propAnchor;
    const add = (name, x, y, z, sx, sy, sz, rot, col) => {
      const mesh = this.props[name];
      const i = count[name];
      if (i >= MAX_PROPS) return;
      q.setFromAxisAngle(up, rot);
      m4.compose(p.set(x - A.x, y - A.y, z - A.z), q, sc.set(sx, sy, sz));
      mesh.setMatrixAt(i, m4);
      mesh.instanceColor.setXYZ(i, col[0], col[1], col[2]);
      count[name]++;
    };
    for (const ch of this.chunks.values()) {
      for (const o of ch.props) {
        const s = o.sc, y = o.y - 0.4;
        if (o.forme === 'cypres') {
          add('cone', o.x, y, o.z, 1.5 * s, (9 + 5 * o.sh) * s, 1.5 * s, o.rot, o.tint);
        } else if (o.forme === 'bouleau') {
          add('trunk', o.x, y, o.z, 0.42 * s, 17 * s, 0.42 * s, o.rot, o.tronc);
          add('blob', o.x, y + 15 * s, o.z, 3.4 * s, 2.6 * s, 3.4 * s, o.rot, o.tint);
          add('blob', o.x + 1.6 * s, y + 12.5 * s, o.z - 1.2 * s, 2.4 * s, 1.9 * s, 2.4 * s, o.rot, o.tint);
        } else if (o.forme === 'boule') {
          const c2 = o.tint2 || o.tint;
          add('trunk', o.x, y, o.z, 0.5 * s, 5.0 * s, 0.5 * s, o.rot, o.tronc);
          add('blob', o.x, y + 6.6 * s, o.z, 3.4 * s, 2.8 * s, 3.4 * s, o.rot, o.tint);
          add('blob', o.x + 2.0 * s * Math.cos(o.rot), y + 5.4 * s, o.z + 2.0 * s * Math.sin(o.rot), 2.3 * s, 2.0 * s, 2.3 * s, o.rot + 1, c2);
          add('blob', o.x - 1.7 * s * Math.cos(o.rot), y + 7.6 * s, o.z - 1.5 * s * Math.sin(o.rot), 2.2 * s, 1.9 * s, 2.2 * s, o.rot + 2, c2);
        } else if (o.sh < 0.5) {
          add('cone', o.x, y, o.z, 2.2 * s, (5 + 6 * o.sh) * s, 2.2 * s, o.rot, o.tint);
        } else {
          add('trunk', o.x, y, o.z, 0.3 * s, 4.5 * s, 0.3 * s, o.rot, o.tronc);
          add('blob', o.x, y + 6.0 * s, o.z, 2.6 * s, 2.6 * s, 2.6 * s, o.rot, o.tint);
        }
      }
    }
    for (const name in this.props) {
      const mesh = this.props[name];
      mesh.count = count[name];
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }

  /* ----------------------------- entrées du joueur ----------------------- */

  // Espace : au sol, se regrouper (vitesse) et charger le saut ; en l'air, coup d'aile
  press() {
    if (this.inputHold) return;
    this.inputHold = true;
    const p = this.rider;
    if (!p.ground && !p.rail) this.flap();
  }

  release() {
    if (!this.inputHold) return;
    this.inputHold = false;
    if (this.playing) this._jump();
  }

  _jump() {
    const p = this.rider;
    if (p.tumble > 0) { this.charge = 0; return; }
    const power = JUMP + JUMP_CHARGE * this.charge;
    this.charge = 0;
    if (p.rail) {
      p.rail = null; p.ground = false; p.air = 0; p.spin = 0; p.pitch = 0; p.railCd = 0.4;
      p.vy += power;
      this.events.push({ type: 'railEnd', dist: p.railDist });
      this.events.push({ type: 'takeoff', power });
    } else if (p.ground) {
      const n = terrainNormal(p.x, p.z);
      p.vx += n[0] * power; p.vy += n[1] * power; p.vz += n[2] * power;
      p.ground = false; p.air = 0; p.spin = 0; p.pitch = 0;
      p.y += 0.06;
      this.events.push({ type: 'takeoff', power });
    }
  }

  flap() {
    const p = this.rider;
    if (!this.playing || p.ground || p.rail || this.wings <= 0 || p.tumble > 0) return false;
    this.wings--;
    p.vy = Math.max(p.vy, 0) + 11;
    const h = Math.hypot(p.vx, p.vz) || 1;
    p.vx += (p.vx / h) * 3; p.vz += (p.vz / h) * 3;
    this.events.push({ type: 'flap' });
    return true;
  }

  /* -------------------------------- règles ------------------------------- */

  _gain(pts) { if (this.playing) this.score += pts * (this.grace > 0 ? 2 : 1); }

  _defi(type, val) {
    if (!this.playing) return;
    for (let i = 0; i < this.defis.length; i++) {
      const d = this.defis[i];
      if (d.type !== type || d.done) continue;
      d.val += val;
      if (d.val >= d.goal) {
        d.done = true;
        this._gain(300);
        this.events.push({ type: 'defi', index: i });
        if (this.defis.every((x) => x.done)) {
          this.wings = MAX_WINGS;
          this._gain(500);
          this.events.push({ type: 'defiAll' });
        }
      }
    }
  }

  _addGrace(v) {
    if (!this.playing || this.grace > 0) return;
    this.graceMeter = Math.min(1, this.graceMeter + v);
    if (this.graceMeter >= 1) {
      this.grace = GRACE_TIME;
      this.events.push({ type: 'grace' });
    }
  }

  _hurt(cause) {
    const p = this.rider;
    this.lives--;
    this.invuln = INVULN;
    this.chain = 0;
    this.graceMeter = 0;
    this.events.push({ type: 'hurt', cause, lives: this.lives });
    for (let i = 0; i < 46; i++) {
      this._spawn(p.x, p.y + 0.8, p.z, rand(-9, 9) + p.vx * 0.3, rand(2, 12), rand(-9, 9) + p.vz * 0.3,
        rand(0.5, 1.2), rand(0.25, 0.55), INK, 0.95, 0, 20, 0.8);
    }
    if (this.lives <= 0) {
      this.alive = false;
      this.blancOn = true;
      this.riderGroup.visible = false;
      for (let i = 0; i < 110; i++) {
        this._spawn(p.x, p.y + 0.8, p.z, rand(-12, 12), rand(-2, 16), rand(-12, 12), rand(0.8, 2.4), rand(0.25, 0.45), GOLD, 1.3, 1, 6, 1.0);
      }
      this.events.push({ type: 'death', cause });
    }
  }

  // Chute : on dégringole, la vitesse s'effondre ; en survie, une vie s'en va
  _crash(cause, keep = 0.4) {
    const p = this.rider;
    p.vx *= keep; p.vy = Math.max(p.vy * keep, 2.5); p.vz *= keep;
    p.tumble = 0.9;
    this.chain = 0;
    this.charge = 0;
    p.propCd = 1.3;                  // le temps de se relever, on ne se recogne pas
    this.events.push({ type: 'crash', cause });
    if (cause !== 'figure' && this.vulnerable) this._hurt(cause);
  }

  _collect(o) {
    const n = o.kind === 1 ? 3 : 1;
    this.radiance = Math.min(1, this.radiance + 0.02 * n);
    this.events.push({ type: 'collect', kind: o.kind });
    for (let i = 0; i < 7; i++) {
      this._spawn(o.x, o.y, o.z, rand(-5, 5) + this.rider.vx * 0.6, rand(-2, 6), rand(-5, 5) + this.rider.vz * 0.6,
        rand(0.3, 0.7), rand(0.3, 0.5), GOLD, 1.4, 1, 0, 2.0);
    }
    if (!this.playing) return;
    this.stats.lights += n;
    this._gain(10 * n);
    this._defi('lumieres', n);
    if (this.wings < MAX_WINGS) {
      this.wingLights += n;
      if (this.wingLights >= WING_COST) { this.wingLights = 0; this.wings++; this.events.push({ type: 'wing' }); }
    }
    if (this.mode === 'survie') {
      this.lifeLights = Math.min(this.lifeGoal, this.lifeLights + n);
      if (this.lifeLights >= this.lifeGoal && this.lives < this.maxLives) {
        this.lives++; this.lifeLights = 0; this.lifeGoal += 30;
        this.events.push({ type: 'life', lives: this.lives });
      }
    }
  }

  /* -------------------------------- physique ----------------------------- */

  _step(dt) {
    const p = this.rider;
    if (p.tumble > 0) p.tumble -= dt;
    if (p.railCd > 0) p.railCd -= dt;
    if (p.propCd > 0) p.propCd -= dt;
    if (this.hold && (p.ground || p.rail)) this.charge = Math.min(1, this.charge + dt / 0.55);
    if (p.rail) { this._stepRail(dt); return; }

    const st = p.tumble > 0 ? 0 : this.steer;
    if (p.ground) {
      const n = terrainNormal(p.x, p.z);
      const nx = n[0], ny = n[1], nz = n[2];
      const sp0 = Math.hypot(p.vx, p.vy, p.vz);
      p.yaw += st * 1.75 / (1 + sp0 / 70) * dt;
      // une planche lâchée cherche la ligne de plus grande pente : sans consigne, elle y revient doucement
      const gx = ny * nx, gz = ny * nz;
      if (gx * gx + gz * gz > 0.0016) p.yaw += clamp(angDiff(Math.atan2(gx, -gz), p.yaw), -1, 1) * 0.9 * (1 - Math.abs(st)) * dt;
      p.yaw = clamp(p.yaw, -1.5, 1.5);

      // direction de la planche, couchée dans le plan de la pente
      let fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw), fy = -(nx * fx + nz * fz) / ny;
      const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;

      // la gravité tire le long de la pente
      p.vx += G * ny * nx * dt; p.vy -= G * (1 - ny * ny) * dt; p.vz += G * ny * nz * dt;
      const vn = p.vx * nx + p.vy * ny + p.vz * nz;
      p.vx -= vn * nx; p.vy -= vn * ny; p.vz -= vn * nz;

      // la carre mord : ce qui n'est pas dans l'axe de la planche s'éteint vite
      let vf = p.vx * fx + p.vy * fy + p.vz * fz;
      let lx = p.vx - vf * fx, ly = p.vy - vf * fy, lz = p.vz - vf * fz;
      const grip = Math.exp(-(p.tumble > 0 ? 1.2 : 6.5) * dt);
      this.slip = Math.hypot(lx, ly, lz);
      lx *= grip; ly *= grip; lz *= grip;

      if (this.grace > 0) {
        if (vf < GRACE_SPEED) vf += 30 * dt;                    // l'état de grâce emporte tout
      } else {
        const tuck = this.hold && p.tumble <= 0;
        vf -= Math.sign(vf) * ((tuck ? 0.0017 : 0.0027) * vf * vf + 0.35 + Math.abs(st) * Math.abs(vf) * 0.10) * dt;
        if (this.pitchIn < -0.3 && vf > 9) { vf -= 18 * dt; this.slip = Math.max(this.slip, 3); }   // frein : la planche dérape
      }
      if (vf < 8) vf += 10 * dt;                                 // la toile porte toujours l'esprit
      vf = Math.min(vf, MAX_S);
      p.vx = vf * fx + lx; p.vy = vf * fy + ly; p.vz = vf * fz + lz;

      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (this._tryRail(true)) return;
      const h = terrainY(p.x, p.z);
      const n2 = terrainNormal(p.x, p.z);
      const vn2 = p.vx * n2[0] + p.vy * n2[1] + p.vz * n2[2];
      // envol : le sol se dérobe plus vite que la gravité ne rappelle
      if (vn2 > G * n2[1] * dt + 0.25 && p.y > h + 0.02 && p.tumble <= 0) {
        p.ground = false; p.air = 0; p.spin = 0; p.pitch = 0;
        if (vn2 > 1.5) this.events.push({ type: 'takeoff', power: 4 + vn2 * 2 });
      } else {
        p.y = h;
      }
      this._hitProps();
    } else {
      p.vy -= AIR_G * dt;
      p.yaw += st * SPIN * dt; p.spin += st * SPIN * dt;
      p.pitch += this.pitchIn * FLIP * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.air += dt;
      if (this._tryRail(false)) return;
      this._hoops();
      this._hitProps();
      const h = terrainY(p.x, p.z);
      if (p.y <= h) this._land(h);
    }
  }

  _land(h) {
    const p = this.rider;
    const n = terrainNormal(p.x, p.z);
    const vn = p.vx * n[0] + p.vy * n[1] + p.vz * n[2];
    const impact = -vn;
    p.vx -= vn * n[0]; p.vy -= vn * n[1]; p.vz -= vn * n[2];
    p.y = h; p.ground = true;
    const travel = Math.atan2(p.vx, -p.vz);
    let d = angDiff(p.yaw, travel);
    if (Math.abs(d) > Math.PI / 2) { p.yaw += Math.PI; d = angDiff(p.yaw, travel); }    // réception en marche arrière : on se retourne
    const flips = Math.round(p.pitch / TAU);
    const pitchErr = Math.abs(p.pitch - flips * TAU);
    const long = p.air > 0.3;
    // sans figure tentée, la réception se fait toute seule ; sinon il faut la replaquer
    const tried = Math.abs(p.spin) > 0.35 || Math.abs(p.pitch) > 0.35;
    const clean = p.tumble <= 0 && (!tried || (Math.abs(d) < 0.62 && pitchErr < 0.75));
    if (!tried) d = 0;
    const half = Math.floor((Math.abs(p.spin) + 0.6) / Math.PI);               // demi-tours accomplis
    const violent = long && impact > hurtImpact(this.tabIndex);

    if (!clean || violent) {
      p.yaw = travel; p.pitch = 0; p.spin = 0;
      this.events.push({ type: 'land', clean: false, impact });
      this._crash(violent ? 'choc' : 'figure');
      return;
    }
    p.yaw = travel + d * 0.4;
    let pts = 0, name = '';
    if (half > 0) { pts += [0, 150, 400, 800, 1300, 2000][Math.min(half, 5)]; name = `${half * 180}°`; }
    if (flips !== 0) { pts += 500 * Math.abs(flips); name += (name ? ' + ' : '') + (Math.abs(flips) > 1 ? `${Math.abs(flips)} saltos` : 'salto'); }
    p.pitch = 0; p.spin = 0;
    if (pts > 0) {
      // figure réussie : la pente rend l'élan, la série s'allonge
      this.chain++;
      const k = 1 + Math.min(0.22, pts / 5000);
      p.vx *= k; p.vy *= k; p.vz *= k;
      this.stats.figures++;
      this.stats.bestFigure = Math.max(this.stats.bestFigure, pts);
      this._gain(pts * Math.min(this.chain, 4));
      this._defi('figures', 1);
      this._addGrace(clamp(pts / 900, 0.3, 0.7));
      this.shock = { x: p.x, z: p.z, r: 0, a: 1 };
      this.events.push({ type: 'trick', name, pts: pts * Math.min(this.chain, 4), chain: this.chain });
    } else if (long && p.air > 0.8) {
      this._gain(40);
      this._addGrace(0.08);
    }
    if (long) {
      this.events.push({ type: 'land', clean: true, trick: pts > 0, impact, chain: this.chain });
      for (let i = 0; i < 14 + (pts > 0 ? 40 : 0); i++) {
        this._spawn(p.x + rand(-0.6, 0.6), p.y + 0.2, p.z + rand(-0.6, 0.6), rand(-7, 7) + p.vx * 0.4, rand(2, 9), rand(-7, 7) + p.vz * 0.4,
          rand(0.5, 1.2), rand(0.25, 0.6), pts > 0 && Math.random() < 0.4 ? GOLD : this._pigment(), 0.95, pts > 0 && Math.random() < 0.3 ? 1 : 0, 18, 0.6);
      }
    }
  }

  // S'accrocher à un rail : en vol quand on retombe dessus, ou au sol en roulant sur son départ
  _tryRail(onGround) {
    const p = this.rider;
    if (p.tumble > 0 || p.railCd > 0 || (!onGround && p.vy > 3)) return false;
    const s = -p.z;
    for (const ch of this.chunks.values()) {
      for (const r of ch.rails) {
        const i = Math.round((s - r.s0) / r.ds);
        if (i < 0 || i >= r.n - 1) continue;
        const dx = p.x - r.pts[i * 3], dy = p.y - r.pts[i * 3 + 1], dz = p.z - r.pts[i * 3 + 2];
        if (dx * dx + dz * dz > (onGround ? 1.7 : 2.4) || dy < (onGround ? -1.2 : -0.8) || dy > 1.3) continue;
        // accroché : on glisse le long du coup de pinceau
        p.rail = r; p.railT = i; p.railDist = 0;
        p.railV = Math.max(18, Math.hypot(p.vx, p.vz));
        p.ground = false; p.pitch = 0; p.spin = 0;
        this.stats.rails++;
        this._defi('rails', 1);
        this._addGrace(0.15);
        this.events.push({ type: 'rail' });
        return true;
      }
    }
    return false;
  }

  _stepRail(dt) {
    const p = this.rider, r = p.rail;
    const i = Math.floor(p.railT);
    if (i >= r.n - 1) {
      // bout du rail : on est relancé dans l'axe
      p.rail = null; p.ground = false; p.air = 0; p.railCd = 0.4;
      p.vy += 3;
      this.events.push({ type: 'railEnd', dist: p.railDist });
      return;
    }
    const a = i * 3, b = a + 3;
    let tx = r.pts[b] - r.pts[a], ty = r.pts[b + 1] - r.pts[a + 1], tz = r.pts[b + 2] - r.pts[a + 2];
    const L = Math.hypot(tx, ty, tz); tx /= L; ty /= L; tz /= L;
    p.railV = clamp(p.railV - G * ty * dt * 0.9 + 4 * dt, this.grace > 0 ? GRACE_SPEED : 18, MAX_S);
    p.railT += p.railV * dt / L;
    const f = p.railT - i;
    p.x = r.pts[a] + (r.pts[b] - r.pts[a]) * f;
    p.y = r.pts[a + 1] + (r.pts[b + 1] - r.pts[a + 1]) * f;
    p.z = r.pts[a + 2] + (r.pts[b + 2] - r.pts[a + 2]) * f;
    p.vx = tx * p.railV; p.vy = ty * p.railV; p.vz = tz * p.railV;
    p.yaw = Math.atan2(tx, -tz);
    p.railDist += p.railV * dt;
    this._gain(8 * p.railV * dt);
    if (Math.random() < 0.6) {
      this._spawn(p.x, p.y + 0.05, p.z, rand(-4, 4) - p.vx * 0.2, rand(1, 6), rand(-4, 4) - p.vz * 0.2, rand(0.25, 0.6), rand(0.15, 0.3), GOLD, 1.4, 1, 14, 1.0);
    }
  }

  // Anneaux : les traverser en plein vol
  _hoops() {
    const p = this.rider;
    for (const c of [Math.floor(this.s / CH), Math.floor(this.s / CH) - 1]) {
      const ch = this.chunks.get(c);
      if (!ch) continue;
      for (const h of ch.hoops) {
        if (h.done || p.z > h.z || p.z < h.z - 2.5) continue;
        const dx = p.x - h.x, dy = p.y + 0.8 - h.y;
        if (dx * dx + dy * dy > (h.r - 0.3) ** 2) continue;
        h.done = true; h.t = this.time;
        this._gain(200);
        this._addGrace(0.2);
        this.events.push({ type: 'hoop' });
        for (let i = 0; i < 30; i++) {
          const a = Math.random() * TAU;
          this._spawn(h.x + Math.cos(a) * h.r, h.y + Math.sin(a) * h.r, h.z, Math.cos(a) * 6 + p.vx * 0.5, Math.sin(a) * 6, p.vz * 0.5, rand(0.4, 0.9), rand(0.3, 0.5), GOLD, 1.4, 1, 0, 1.5);
        }
      }
    }
  }

  // Arbres et formes : on ne les traverse pas
  _hitProps() {
    const p = this.rider;
    if (p.propCd > 0) return;
    const k = Math.floor(this.s / CH);
    for (let c = k - 1; c <= k + 1; c++) {
      const ch = this.chunks.get(c);
      if (!ch) continue;
      for (const o of ch.props) {
        const dx = p.x - o.x, dz = p.z - o.z;
        const R = o.r + 0.45;
        const d2 = dx * dx + dz * dz;
        if (d2 > R * R || p.y > o.y + o.h || this.grace > 0) continue;
        const d = Math.sqrt(d2) || 1;
        p.x = o.x + dx / d * R; p.z = o.z + dz / d * R;
        if (p.tumble > 0) return;
        const sp = Math.hypot(p.vx, p.vz);
        this._crash('arbre', 0.3);
        p.vx += (dx >= 0 ? 1 : -1) * Math.min(7, 2 + sp * 0.2);     // on est rejeté sur le côté, pas en arrière
        p.vz = Math.min(p.vz, -6);
        for (let i = 0; i < 24; i++) {
          this._spawn(o.x, p.y + rand(0.5, 3), o.z, rand(-8, 8), rand(1, 10), rand(-8, 8), rand(0.5, 1.3), rand(0.25, 0.6), o.tint, 0.95, 0, 16, 0.7);
        }
        return;
      }
    }
  }

  // Pilote automatique (écran d'accueil, essais) : suit la vallée, vise les tremplins, évite les arbres
  _auto() {
    const p = this.rider, s = -p.z;
    const kNow = kickerInfo(Math.floor(s / KICK_P));
    let targetU = 16 * Math.sin(s * 0.012);
    this.aiJump = false;
    if (kNow.on && kNow.lip > s && kNow.lip - s < 150) {
      targetU = kNow.u;
      this.aiJump = kNow.lip - s < 28 && kNow.lip - s > 0.6;
    }
    // un rail qui démarre devant : on s'y présente
    if (!this.aiJump) {
      for (let c = Math.floor(s / CH); c <= Math.floor(s / CH) + 1; c++) {
        const chR = this.chunks.get(c);
        if (!chR) continue;
        for (const r of chR.rails) {
          const ds = r.s0 - s;
          if (ds > 4 && ds < 110 && !(kNow.on && kNow.lip > s && kNow.lip - s < ds)) { targetU = r.pts[0] - centerX(r.s0); break; }
        }
      }
    }
    // un arbre droit devant : on se décale
    const ch = this.chunks.get(Math.floor((s + 22) / CH));
    if (ch) {
      for (const o of ch.props) {
        const ds = -o.z - s;
        if (ds < 4 || ds > 42) continue;
        const du = (o.x - centerX(-o.z)) - (p.x - centerX(s));
        if (Math.abs(du) < 3.2) { targetU += du > 0 ? -7 : 7; break; }
      }
    }
    const ahead = 26;
    const aim = Math.atan2(centerX(s + ahead) + targetU - p.x, ahead);
    this.steer = p.ground ? clamp(angDiff(aim, p.yaw) * 2.4, -1, 1) : 0;
    this.pitchIn = 0;
    // au bord du tremplin, on se regroupe puis on saute
    if (this.aiJump && !this.hold) { this.hold = true; }
    else if (!this.aiJump && this.hold) { this.hold = false; this._jumpAuto(); }
  }
  _jumpAuto() {
    const p = this.rider;
    if (p.ground && p.tumble <= 0) {
      const n = terrainNormal(p.x, p.z);
      const power = JUMP + JUMP_CHARGE * this.charge;
      p.vx += n[0] * power; p.vy += n[1] * power; p.vz += n[2] * power;
      p.ground = false; p.air = 0; p.spin = 0; p.pitch = 0; p.y += 0.06;
      this.events.push({ type: 'takeoff', power });
    }
    this.charge = 0;
  }

  /* ------------------------------- particules ---------------------------- */

  _spawn(x, y, z, vx, vy, vz, life, size, col, alpha, kind, grav = 0, drag = 0) {
    const i = this.pHead;
    this.pHead = (i + 1) % MAX_PART;
    this.pX[i] = x; this.pY[i] = y; this.pZ[i] = z;
    this.pV[i * 3] = vx; this.pV[i * 3 + 1] = vy; this.pV[i * 3 + 2] = vz;
    this.pLife[i] = life; this.pMax[i] = life; this.pSize[i] = size;
    this.pCol[i * 4] = col[0]; this.pCol[i * 4 + 1] = col[1]; this.pCol[i * 4 + 2] = col[2]; this.pCol[i * 4 + 3] = alpha;
    this.pKind[i] = kind; this.pGrav[i] = grav; this.pDrag[i] = drag;
  }

  _pigment() {
    const pal = tableau(this.tabIndex).palette;
    return pal[(Math.random() * pal.length) | 0];
  }

  _emit(dt) {
    const p = this.rider;
    if (this.alive) {
      const sp = this.speed;
      // gerbe de pigment : plus on taille la courbe, plus elle est haute
      const spray = p.ground ? (6 + sp * 0.9 + this.slip * 14) : p.rail ? 0 : 6;
      this.emitAcc += dt * spray * (this.grace > 0 ? 1.8 : 1);
      const sx = Math.cos(p.yaw), sz = Math.sin(p.yaw);                 // côté de la planche
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        if (p.ground) {
          const side = (Math.random() < 0.5 ? -1 : 1) * (this.steer !== 0 ? -Math.sign(this.steer) : 1);
          const k = 2 + this.slip * 1.6 + Math.random() * 3;
          this._spawn(p.x + rand(-0.3, 0.3), p.y + 0.1, p.z + rand(-0.3, 0.3),
            p.vx * 0.35 + sx * side * k, 1.5 + Math.random() * (2 + this.slip * 1.5 + sp * 0.06), p.vz * 0.35 + sz * side * k,
            rand(0.4, 1.0), rand(0.16, 0.4), this.grace > 0 ? GOLD : this._pigment(), 0.9, this.grace > 0 ? 1 : 0, 16, 0.8);
        } else {
          this._spawn(p.x + rand(-0.3, 0.3), p.y + 0.5, p.z + rand(-0.3, 0.3), p.vx * 0.4, p.vy * 0.4 + rand(-1, 1), p.vz * 0.4,
            rand(0.4, 0.9), rand(0.2, 0.34), GOLD, 1.0, 1, -1, 1.2);
        }
      }
    }
    // atmosphère du tableau, semée devant soi
    const amb = tableau(this.tabIndex).ambient;
    this.moteAcc += dt * amb.rate * 3;
    while (this.moteAcc >= 1) {
      this.moteAcc -= 1;
      const col = amb.colors ? amb.colors[(Math.random() * amb.colors.length) | 0] : this._pigment();
      this._spawn(p.x + rand(-50, 50), p.y + rand(-6, 24), p.z - rand(35, 190),
        rand(amb.vx[0], amb.vx[1]), rand(amb.vy[0], amb.vy[1]), rand(-1, 1), rand(amb.life[0], amb.life[1]) + 1.5,
        rand(amb.size[0], amb.size[1]) * 1.5, col, amb.alpha * 0.8, amb.kind, amb.grav, amb.drag);
    }
  }

  _updateParticles(dt) {
    for (let i = 0; i < MAX_PART; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      const dr = Math.max(0, 1 - this.pDrag[i] * dt), k = i * 3;
      this.pV[k] *= dr; this.pV[k + 1] = this.pV[k + 1] * dr - this.pGrav[i] * dt; this.pV[k + 2] *= dr;
      this.pX[i] += this.pV[k] * dt; this.pY[i] += this.pV[k + 1] * dt; this.pZ[i] += this.pV[k + 2] * dt;
    }
  }

  _updateOrbs(dt) {
    if (!this.alive) return;
    const p = this.rider;
    const k = Math.floor(this.s / CH);
    const sp = this.speed;
    for (let c = k - 1; c <= k + 1; c++) {
      const ch = this.chunks.get(c);
      if (!ch) continue;
      for (const o of ch.orbs) {
        if (o.got) continue;
        const dx = p.x - o.x, dy = p.y + 0.8 - o.y, dz = p.z - o.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 42 || o.pull > 0) {
          o.pull += dt * 3;                                   // la lumière vient à l'esprit
          const d = Math.sqrt(d2) + 1e-6;
          const m = Math.min((10 + sp) * o.pull * 2.4 * dt, d);
          o.x += dx / d * m; o.y += dy / d * m; o.z += dz / d * m;
        }
        if (d2 < 3.2) { o.got = true; this._collect(o); }
      }
    }
  }

  /* ------------------------------ mise à jour ---------------------------- */

  update(dt) {
    this.time += dt;
    const p = this.rider;

    if (this.alive) {
      if (this.autopilot) this._auto(); else this.hold = this.inputHold;
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 12 && this.alive) { this._step(STEP); this.acc -= STEP; n++; }
      if (n === 12) this.acc = 0;
    }

    this._updateChunks();
    this._updateOrbs(dt);
    this._rules(dt);
    this._emit(dt);
    this._updateParticles(dt);

    const sp = this.speed;
    this.stats.maxSpeed = Math.max(this.stats.maxSpeed, sp);
    this.fever += (smoothstep(46, 58, sp) - this.fever) * damp(2.5, dt);
    this.radiance = Math.max(0, this.radiance - dt * 0.004);
    this.shock.r += 42 * dt;
    this.shock.a *= Math.exp(-dt * 1.6);
    p.lean += ((p.ground ? -this.steer * Math.min(1, sp / 22) * 0.55 : 0) - p.lean) * damp(8, dt);

    // normale lissée sous la planche (à plat en vol)
    const tn = p.ground ? terrainNormal(p.x, p.z) : [0, 1, 0];
    const kN = damp(p.ground ? 14 : 3, dt);
    for (let i = 0; i < 3; i++) this.upN[i] += (tn[i] - this.upN[i]) * kN;

    // mémoire du sillage : la planche-pinceau peint la pente
    if (this.alive) {
      const T = this.trail;
      const moved = this.trailN === 0 || Math.hypot(p.x - T[0], p.y - T[1], p.z - T[2]) > 0.55;
      if (moved) {
        T.copyWithin(6, 0, (TRAIL_MAX - 1) * 6);
        const up = this.upN;
        let sx = p.vy * up[2] - p.vz * up[1], sy = p.vz * up[0] - p.vx * up[2], sz = p.vx * up[1] - p.vy * up[0];
        const sl = Math.hypot(sx, sy, sz) || 1;
        T[0] = p.x + up[0] * 0.07; T[1] = p.y + up[1] * 0.07; T[2] = p.z + up[2] * 0.07;
        T[3] = sx / sl; T[4] = sy / sl; T[5] = sz / sl;
        this.trailN = Math.min(TRAIL_MAX, this.trailN + 1);
      }
    }

    const out = this.events;
    this.events = this._spare;
    this.events.length = 0;
    this._spare = out;
    return out;
  }

  _rules(dt) {
    const p = this.rider, s = this.s;
    if (!this.alive) {
      this.blancS += 420 * dt;                              // le Blanc balaie tout
      return;
    }
    if (this.invuln > 0) this.invuln -= dt;

    const ti = tableauIndex(s);
    if (this.finished) {
      this.blancS += 75 * dt;                               // la toile redevient blanche, prête à être repeinte
      return;
    }
    if (ti >= TABLEAU_COUNT) {
      // dernier cadre franchi : le voyage s'achève
      this.finished = true;
      this.blancOn = true;
      this.blancS = s - 120;
      if (this.playing) this._gain(2000);
      this.events.push({ type: 'finale' });
      this.autopilot = true;
      return;
    }
    if (ti > this.tabIndex) {
      this.tabIndex = ti;
      this.defis = makeDefis(ti);
      if (this.playing) {
        this._gain(250);
        this.blancS = Math.min(this.blancS, s - 140);
      }
      this.events.push({ type: 'gate', index: ti });
    }

    if (this.playing) this.score += Math.max(0, s - this.lastS) * (this.grace > 0 ? 2 : 1);
    this.lastS = s;

    if (this.grace > 0) {
      this.grace -= dt;
      if (this.grace <= 0) { this.grace = 0; this.graceMeter = 0; this.chain = 0; this.events.push({ type: 'graceEnd' }); }
    } else if (this.graceMeter > 0) {
      this.graceMeter = Math.max(0, this.graceMeter - dt * 0.012);
    }

    // le Blanc : une avalanche de toile vierge dévale derrière l'esprit
    if (this.mode === 'survie' && this.playing) {
      const v = Math.min(44, 27 + 1.3 * this.tabIndex) * (this.grace > 0 ? 0.6 : 1);
      this.blancS = Math.max(this.blancS + v * dt, s - BLANC_MAX);
      if (this.blancS >= s - 2) {
        if (this.invuln <= 0 && this.grace <= 0) {
          this._hurt('blanc');
          this.blancS = s - 90;
          const h = Math.hypot(p.vx, p.vz) || 1;
          if (h < 30) { p.vx *= 30 / h; p.vz *= 30 / h; }
        } else {
          this.blancS = s - 25;
        }
      }
    } else {
      this.blancS = s - BLANC_START;
    }
  }

  /* ------------------- synchronisation GPU (relatif à l'origine) --------- */

  sync(camPos, audio) {
    const u = this.uniforms, p = this.rider;
    const O = this.origin;
    O.set(0, Math.round(p.y / 64) * 64, Math.round(p.z / 256) * 256);
    u.uOriginW.value.copy(O);
    u.uCam.value.copy(camPos);
    u.uRider.value.set(p.x, p.y, p.z);

    // cadre-portail : le prochain changement de tableau, vu depuis la caméra
    const camS = -camPos.z;
    const iA = Math.max(0, Math.floor(camS / TABLEAU_LEN));
    const seamS = (iA + 1) * TABLEAU_LEN;
    const A = tableau(iA), B = tableau(iA + 1);
    const near = seamS - camS < CH * AHEAD;
    u.uStyleA.value = A.style; u.uStyleB.value = B.style;
    u.uSeedA.value = A.seed; u.uSeedB.value = B.seed;
    u.uSeamOn.value = near ? 1 : 0; u.uSeamOn3.value = near ? 1 : 0;
    u.uSeamZ.value = -seamS;
    u.uProgA.value = clamp((camS - iA * TABLEAU_LEN) / TABLEAU_LEN, 0, 1);
    u.uHazeA.value.set(...A.brume); u.uHazeB.value.set(...B.brume);
    const fx = centerX(seamS), fy = baseY(seamS);
    u.uPortal.value.set(fx, fy - 12, -seamS, this.frameSize.W);
    u.uPortalTop.value = fy + this.frameSize.top;
    this.frame.visible = near;
    this.frame.position.set(fx - O.x, fy - O.y, -seamS - O.z);

    u.uTime.value = this.time;
    u.uFever.value = this.fever;
    u.uGrace.value += ((this.grace > 0 ? 1 : 0) - u.uGrace.value) * 0.12;
    u.uBands.value.set(audio.bands[0], audio.bands[1], audio.bands[2]);
    u.uPulse.value = audio.pulse;
    u.uSpeed.value = this.speed;
    u.uRadiance.value = this.radiance;
    u.uBlancOn.value = (this.blancOn && !this.autopilot) || this.finished ? 1 : 0;
    u.uBlancZ.value = -this.blancS;
    u.uBlancSky.value = this.alive && !this.finished ? 0 : clamp((this.blancS - this.s + (this.finished ? 60 : 0)) / 260, 0, 1);
    u.uShock3.value.set(this.shock.x, this.shock.z, this.shock.r, this.shock.a);
    const sc = tableau(this.tabIndex).shock;
    u.uShockCol3.value.set(sc[0], sc[1], sc[2]);

    for (const ch of this.chunks.values()) {
      ch.mesh.position.subVectors(ch.origin, O);
      for (const r of ch.rails) r.mesh.position.subVectors(r.mesh.userData.origin, O);
      for (const h of ch.hoops) {
        h.mesh.position.set(h.x - O.x, h.y - O.y, h.z - O.z);
        h.mesh.scale.setScalar(h.done ? 1.25 : 1);
        h.mesh.visible = !h.done || this.time - h.t < 0.25;
      }
    }
    for (const name in this.props) this.props[name].position.subVectors(this.propAnchor, O);

    this._syncRider();
    this._syncTrail(camPos);
    this._syncPoints();
  }

  _syncRider() {
    const p = this.rider, O = this.origin, g = this.riderGroup;
    g.position.set(p.x - O.x, p.y - O.y, p.z - O.z);
    const up = _v1.set(this.upN[0], this.upN[1], this.upN[2]).normalize();
    const f = _v2.set(Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    f.addScaledVector(up, -f.dot(up)).normalize();
    const zA = _v3.copy(f).negate();
    const xA = _v4.crossVectors(up, zA).normalize();
    _m.makeBasis(xA, up, zA);
    g.quaternion.setFromRotationMatrix(_m);
    const tumble = p.tumble > 0 ? (0.9 - p.tumble) * 14 : 0;
    g.quaternion.multiply(_q.setFromAxisAngle(_X, -p.pitch - tumble));
    g.quaternion.multiply(_q.setFromAxisAngle(_Z, p.lean));
    // regroupé : le corps s'abaisse ; en vol, les bras s'ouvrent
    const crouch = (this.hold && (p.ground || p.rail) ? 0.30 + 0.12 * this.charge : 0) + (p.tumble > 0 ? 0.3 : 0);
    this.riderBody.scale.y += ((1 - crouch) - this.riderBody.scale.y) * 0.3;
    // bras : ils s'ouvrent en vol, se referment regroupé, et battent pendant la chute
    const wave = p.tumble > 0 ? Math.sin(this.time * 22) * 0.9 : 0;
    const lift = (p.ground || p.rail ? 0 : 0.55) - crouch * 0.8 + wave;
    this.armF.rotation.z += (lift - this.armF.rotation.z) * 0.2;
    this.armB.rotation.z += (-lift - this.armB.rotation.z) * 0.2;

    // cape : s'allonge et ondule avec la vitesse
    const sp = this.speed, C = this.capePos, n = this.capeSeg, t = this.time;
    const len = 0.55 + Math.min(1.9, sp * 0.036);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const half = 0.19 * (1 - 0.55 * u);
      const z = 0.08 + u * len;
      const y = 1.36 - 0.34 * u * u - 0.10 * u + Math.sin(u * 7 - t * (6 + sp * 0.12)) * 0.11 * u;
      const x = -0.02 + Math.sin(u * 5 - t * 4.3) * 0.08 * u - p.lean * 0.6 * u;
      const k = i * 6;
      C[k] = x - half; C[k + 1] = y; C[k + 2] = z;
      C[k + 3] = x + half; C[k + 4] = y - 0.02; C[k + 5] = z;
    }
    this.capeAttr.needsUpdate = true;
    for (const m of this.riderMats) {
      m.uniforms.uGhost.value = this.invuln > 0 && this.alive ? 1 : 0;
      m.uniforms.uGlow.value = this.grace > 0 ? 1 : this.radiance * 0.5;
    }
  }

  _syncTrail() {
    const O = this.origin, T = this.trail;
    this.trailMesh.visible = this.alive;
    const n = this.trailN;
    if (n < 3) { this.trGeo.setDrawRange(0, 0); return; }
    const pos = this.trPos, uv = this.trUV;
    const width = 0.13 + 0.10 * (this.grace > 0 ? 1 : this.radiance);
    for (let i = 0; i < n; i++) {
      const uu = i / (n - 1), k = i * 6;
      const w = width * (0.35 + 0.65 * Math.min(1, uu * 8)) * Math.pow(1 - uu, 0.4);
      const x = T[k] - O.x, y = T[k + 1] - O.y, z = T[k + 2] - O.z;
      pos[k] = x - T[k + 3] * w; pos[k + 1] = y - T[k + 4] * w; pos[k + 2] = z - T[k + 5] * w;
      pos[k + 3] = x + T[k + 3] * w; pos[k + 4] = y + T[k + 4] * w; pos[k + 5] = z + T[k + 5] * w;
      const m = i * 4;
      uv[m] = uu; uv[m + 1] = 1; uv[m + 2] = uu; uv[m + 3] = -1;
    }
    this.trPosAttr.needsUpdate = true;
    this.trUVAttr.needsUpdate = true;
    this.trGeo.setDrawRange(0, (n - 1) * 6);
  }

  _syncPoints() {
    const O = this.origin, t = this.time;
    // lucioles
    let n = 0;
    const a = this.orbPts, k = Math.floor(this.s / CH);
    for (let c = k - 1; c <= k + 6; c++) {
      const ch = this.chunks.get(c);
      if (!ch) continue;
      for (const o of ch.orbs) {
        if (o.got || n >= MAX_ORBS) continue;
        a.pos[n * 3] = o.x - O.x; a.pos[n * 3 + 1] = o.y - O.y + Math.sin(t * 1.7 + o.seed * TAU) * 0.18; a.pos[n * 3 + 2] = o.z - O.z;
        a.col[n * 4] = 1.0; a.col[n * 4 + 1] = 0.8; a.col[n * 4 + 2] = 0.4; a.col[n * 4 + 3] = 1;
        a.size[n * 2] = o.kind === 1 ? 1.9 : 1.35; a.size[n * 2 + 1] = 2;
        n++;
      }
    }
    a.posAttr.needsUpdate = a.colAttr.needsUpdate = a.sizeAttr.needsUpdate = true;
    a.geo.setDrawRange(0, n);

    // particules
    n = 0;
    const b = this.partPts;
    for (let i = 0; i < MAX_PART; i++) {
      const life = this.pLife[i];
      if (life <= 0) continue;
      const f = life / this.pMax[i];
      b.pos[n * 3] = this.pX[i] - O.x; b.pos[n * 3 + 1] = this.pY[i] - O.y; b.pos[n * 3 + 2] = this.pZ[i] - O.z;
      b.col[n * 4] = this.pCol[i * 4]; b.col[n * 4 + 1] = this.pCol[i * 4 + 1]; b.col[n * 4 + 2] = this.pCol[i * 4 + 2];
      b.col[n * 4 + 3] = this.pCol[i * 4 + 3] * Math.min(1, f * 3) * Math.min(1, (1 - f) * 12);
      b.size[n * 2] = this.pSize[i] * (0.55 + 0.45 * f); b.size[n * 2 + 1] = this.pKind[i];
      n++;
    }
    b.posAttr.needsUpdate = b.colAttr.needsUpdate = b.sizeAttr.needsUpdate = true;
    b.geo.setDrawRange(0, n);
  }
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const _X = new THREE.Vector3(1, 0, 0), _Z = new THREE.Vector3(0, 0, 1);
