// world.js — Le monde et ses règles : vagues de peinture, rubans suspendus, physique de
// glisse, toile à peindre (masque de peinture, achèvement), objets propres à chaque peintre,
// survie (vies, le Blanc), coup d'aile, élan et état de grâce, score. Tout est rendu
// relativement à la caméra (origine flottante).

import * as THREE from 'three';
import {
  SKY_VERT, SKY_FRAG, TERRAIN_VERT, TERRAIN_FRAG, OCCLUDER_VERT, OCCLUDER_FRAG,
  RIBBON_VERT, RIBBON_FRAG, FRAME_VERT, FRAME_FRAG, SPIRIT_VERT, SPIRIT_FRAG,
  TRAIL_VERT, TRAIL_FRAG, PARTICLE_VERT, PARTICLE_FRAG,
} from './shaders.js';
import { TABLEAU_COUNT, tableau } from './tableaux.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const rand = (a, b) => a + Math.random() * (b - a);

const GOLD = [1.0, 0.78, 0.32];
const INK = [0.07, 0.04, 0.08];

/* -------------------------------------------------------------------------- */
/*  Vagues : somme de sinusoïdes dont les amplitudes dépendent du tableau      */
/* -------------------------------------------------------------------------- */

// Une toile est un panorama qui boucle : on la retraverse tant qu'elle n'est pas achevée.
// Les ondes tiennent un nombre entier de fois dans la boucle (61 ; 36,6 ; 21,5 ; 12,8 m).
const LOOP = 732;
const WAVE_K = [12, 20, 34, 57].map((n) => TAU * n / LOOP);
const WAVE_PH = [0.4, 1.7, 4.1, 2.6];
const _amp = [0, 0, 0, 0];

// Abscisse où commence chaque toile. La borne suivante n'existe qu'une fois la toile achevée.
const bornes = [0];
const RACCORD = 120;       // distance sur laquelle la houle passe d'une toile à la suivante
function toileAt(x) {
  let i = bornes.length - 1;
  while (i > 0 && x < bornes[i]) i--;
  return i;
}

// La houle passe en douceur d'une toile à la suivante, juste après le cadre
function waveAmps(x) {
  const i = toileAt(x);
  const A = tableau(i).waves;
  const d = x - bornes[i];
  if (i === 0 || d >= RACCORD) return A;
  const B = tableau(i - 1).waves, m = smoothstep(0, RACCORD, d);
  for (let j = 0; j < 4; j++) _amp[j] = B[j] + (A[j] - B[j]) * m;
  return _amp;
}
export function terrainH(x) {
  const a = waveAmps(x);
  let h = 0;
  for (let j = 0; j < 4; j++) h += a[j] * Math.sin(WAVE_K[j] * x + WAVE_PH[j]);
  return h;
}
export function ampAt(x) {
  const a = waveAmps(x);
  return a[0] + a[1] + a[2] + a[3];
}

/* -------------------------------------------------------------------------- */
/*  Surfaces de glisse : la vague (infinie) et les rubans suspendus            */
/* -------------------------------------------------------------------------- */

const GROUND = { f: terrainH, x0: -Infinity, x1: Infinity, isGround: true };
const EPS = 0.05;
const surfSlope = (s, x) => (s.f(x + EPS) - s.f(x - EPS)) / (2 * EPS);
const surfCurv = (s, x) => (s.f(x + EPS) - 2 * s.f(x) + s.f(x - EPS)) / (EPS * EPS);
export const terrainSlope = (x) => surfSlope(GROUND, x);

// Un ruban : coup de pinceau flottant, surface y = f(x) sur [x0, x1]
function makeRibbon(rng, xs, y0, tier) {
  const L = 46 + rng() * 40;
  const type = (rng() * 3) | 0;
  const r = { x0: xs, x1: xs + L, L, seed: rng(), th: 1.4 + rng() * 0.8, tier, type };
  if (type === 0) {
    // toboggan : longue descente puis lèvre de lancement
    const D = 6 + rng() * 6, U = 3 + rng() * 3.5;
    r.f = (x) => {
      const t = (x - xs) / L;
      const a = clamp(t / 0.7, 0, 1);
      const lip = Math.max(0, (t - 0.7) / 0.3);
      return y0 + D * 0.5 * Math.cos(Math.PI * a) + U * lip * lip;
    };
  } else if (type === 1) {
    // vague suspendue
    const A = 2 + rng() * 1.5, n = 1 + rng() * 0.6, ph = rng() * TAU;
    r.f = (x) => { const t = (x - xs) / L; return y0 + A * Math.sin(TAU * n * t + ph) - 3 * t; };
  } else {
    // arche
    const A = 4 + rng() * 3;
    r.f = (x) => y0 + A * Math.sin(Math.PI * (x - xs) / L);
  }
  return r;
}

/* -------------------------------------------------------------------------- */
/*  Constantes de jeu                                                          */
/* -------------------------------------------------------------------------- */

const G = 42;              // gravité
const DIVE_AIR = 2.7;      // poids en plongeon aérien
const DIVE_GROUND = 2.3;   // poids en plongeon sur une surface
const LIGHT_GROUND = 0.62; // légèreté sur une surface, bouton relâché
const GLIDE_UP = 0.56;     // portance en montée (ailes ouvertes)
const GLIDE_DOWN = 0.47;   // portance en vol plané
const MIN_S = 11, CRUISE = 15, RAIL = 27, MAX_S = 78;
const STEP = 1 / 120;      // pas de simulation fixe
const STRATO = 45;         // altitude des courants ascendants

// Vitesse d'impact (normale à la surface) au-delà de laquelle le choc blesse. Un plongeon
// court passe toujours ; un long piqué doit trouver une pente. Le seuil se resserre au fil
// des tableaux : le premier pardonne, les derniers exigent.
const hurtImpact = (tab) => Math.max(52, 62 - tab);
const START_LIVES = 3, MAX_LIVES = 4;
const INVULN = 2.4;
const MAX_WINGS = 3, WING_COST = 4;      // lumières par coup d'aile
const GRACE_TIME = 6.5, GRACE_SPEED = 46;
const BLANC_START = 70, BLANC_MAX = 95;  // retard initial et retard maximal du Blanc
const FINALE_SWEEP = 2.6;                // secondes que met le Blanc à recouvrir l'écran au terme du voyage

const TERR_N = 360;        // colonnes de la bande de vague
const TERR_MARGIN = 2.2;   // marge au-dessus de la surface (écume)
const RIB_VIS = 16;        // rubans visibles simultanément
const RIB_SEG = 36;
const RIB_TOP = 0.2;       // marge d'anticrénelage au-dessus du ruban
const TRAIL_MAX = 96;
const MAX_PART = 1200;
const MAX_ORBS = 300;
const MAX_GADGETS = 64;
const CHUNK = 122;         // une boucle = 6 tronçons
const LOOP_CHUNKS = LOOP / CHUNK;

// Masque de peinture de la toile en cours : la boucle en largeur, une bande d'altitude en hauteur
const PW = 1024, PH = 128;
const PY0 = -14, PY1 = 58;             // altitudes couvertes par le masque
const BAND = 42;                       // hauteur à peindre au-dessus de la vague ; plus haut, le ciel ne compte pas
const SEUIL = 0.8;                     // part de la toile à peindre pour qu'elle s'achève
const BRUSH = 9;                       // rayon du pinceau de l'esprit
const BLEED = 0.45;                    // vitesse (m/s) à laquelle la peinture fraîche diffuse dans la toile
const PAINT_PTS = 0.04;                // score par élément de toile peint
const AVANCE = 260;                    // distance entre l'achèvement et le cadre suivant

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

function stripIndices(strips, seg) {
  const idx = new Uint16Array(strips * seg * 6);
  let k = 0;
  for (let s = 0; s < strips; s++) {
    const base = s * (seg + 1) * 2;
    for (let i = 0; i < seg; i++) {
      const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = c; idx[k++] = b; idx[k++] = d;
    }
  }
  return idx;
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
/*  Le monde                                                                   */
/* -------------------------------------------------------------------------- */

export class World {
  constructor(scene) {
    // masque de peinture : 0 esquisse, 255 couleur ; `countable` marque ce qui compte pour l'achèvement
    this.paint = new Uint8Array(PW * PH);
    this.countable = new Uint8Array(PW * PH);
    this.paintTex = new THREE.DataTexture(this.paint, PW, PH, THREE.RedFormat, THREE.UnsignedByteType);
    this.paintTex.wrapS = THREE.RepeatWrapping;
    this.paintTex.magFilter = THREE.LinearFilter;
    this.paintTex.minFilter = THREE.LinearFilter;

    // uniformes partagés par tous les matériaux du monde
    this.uniforms = {
      uPaint: { value: this.paintTex },
      uPaintMap: { value: new THREE.Vector4() },
      uPaintSide: { value: new THREE.Vector4() },
      uTime: { value: 0 },
      uCamTex: { value: new THREE.Vector2() },
      uHalfH: { value: 15 },
      uBaseH: { value: 15 },
      uAspect: { value: 1.6 },
      uStyleA: { value: 0 },
      uStyleB: { value: 4 },
      uSeam: { value: 1e6 },
      uSeamOn: { value: 0 },
      uProgA: { value: 0 },
      uSeedA: { value: 0 },
      uSeedB: { value: 0 },
      uGrace: { value: 0 },
      uFever: { value: 0 },
      uAlt: { value: 0 },
      uBands: { value: new THREE.Vector3() },
      uPulse: { value: 0 },
      uPlayer: { value: new THREE.Vector2() },
      uSpeed: { value: 0 },
      uAmp: { value: 4 },
      uRadiance: { value: 0 },
    };

    this.events = [];          // événements du pas en cours (y compris ceux émis par les entrées)
    this._spare = [];
    this.player = {};
    this.view = {};

    // sillage
    this.trailX = new Float64Array(TRAIL_MAX);
    this.trailY = new Float64Array(TRAIL_MAX);

    // particules
    this.pX = new Float64Array(MAX_PART);
    this.pY = new Float64Array(MAX_PART);
    this.pVX = new Float32Array(MAX_PART);
    this.pVY = new Float32Array(MAX_PART);
    this.pLife = new Float32Array(MAX_PART);
    this.pMax = new Float32Array(MAX_PART);
    this.pSize = new Float32Array(MAX_PART);
    this.pCol = new Float32Array(MAX_PART * 4);
    this.pKind = new Float32Array(MAX_PART);
    this.pGrav = new Float32Array(MAX_PART);
    this.pDrag = new Float32Array(MAX_PART);
    this.pStretch = new Float32Array(MAX_PART);

    // tronçons de monde générés : lucioles, rubans, objets
    this.chunks = new Map();
    this.ribbons = [];
    this.gadgets = [];

    this._buildSky(scene);
    this._buildTerrain(scene);
    this._buildRibbons(scene);
    this._buildFrame(scene);
    this._buildTrail(scene);
    this._buildInstances(scene);
    this._buildSpirit(scene);

    this.autopilot = true;
    this.reset('paisible');
  }

  // Nouvelle partie : retour au premier tableau
  reset(mode) {
    this.mode = mode;                 // 'paisible' | 'survie'
    bornes.length = 1;
    const y0 = terrainH(0);
    Object.assign(this.player, { x: 0, y: y0, px: 0, py: y0, vx: CRUISE, vy: 0, s: CRUISE, surf: GROUND, air: 0 });
    Object.assign(this.view, { x: 0, y: y0, cx: 0, cy: y0, vx: CRUISE, vy: 0, speed: CRUISE, angle: 0, ground: true, alt: 0 });
    this.inputHold = false;
    this.hold = false;
    this.pressVy = 0;
    this.pressAir = false;
    this.acc = 0;
    this.time = 0;
    this.events.length = 0;

    // survie
    this.alive = true;
    this.lives = START_LIVES;
    this.maxLives = MAX_LIVES;
    this.invuln = 0;
    this.blancX = -BLANC_START;
    this.blancOn = mode === 'survie';

    // maîtrise
    this.wings = 1;
    this.wingLights = 0;
    this.chain = 0;
    this.graceMeter = 0;              // l'élan : il monte à chaque plongeon parfait, et s'accomplit en état de grâce
    this.grace = 0;
    this.catapulte = false;

    // voyage, toile en cours, score
    this.tabIndex = 0;
    this.finished = false;            // dernier cadre franchi
    this.finale = 0;                  // avancée du Blanc final (1 : écran recouvert)
    this.score = 0;
    this.stats = { lights: 0, perfects: 0, bestChain: 0, maxAlt: 0, toiles: 0 };
    this._newToile(0);

    // état visuel lissé
    this.angle = 0;
    this.wing = 0;
    this.dive = 0;
    this.squash = 0;
    this.fever = 0;
    this.altF = 0;
    this.flapT = 0;

    this.trailN = 0;
    this.pLife.fill(0);
    this.pHead = 0;
    this.emitAcc = 0;
    this.moteAcc = 0;
    this.sparkAcc = 0;

    this.chunks.clear();
    this.ribbons = [];
    this.gadgets = [];
    this.spirit.visible = true;
    this._updateChunks();
  }

  get playing() { return !this.autopilot && this.alive; }
  get elan() { return this.grace > 0 ? 1 : this.graceMeter; }
  // avancée de la toile en cours : 1 quand elle est achevée
  get progress() { return this.done ? 1 : Math.min(1, this.toPainted / (this.toTotal * SEUIL)); }
  get vulnerable() { return this.mode === 'survie' && this.playing && this.invuln <= 0 && this.grace <= 0; }

  /* ------------------------------ construction --------------------------- */

  _buildSky(scene) {
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uCover: { value: 40 } },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      depthTest: true,
      depthWrite: false,
    });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    scene.add(sky);
  }

  _buildTerrain(scene) {
    const n = TERR_N;
    this.terrPos = new Float32Array(n * 2 * 3);
    this.terrData = new Float32Array(n * 2 * 3);
    this.terrH = new Float64Array(n + 2);
    const geo = new THREE.BufferGeometry();
    this.terrPosAttr = new THREE.BufferAttribute(this.terrPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.terrDataAttr = new THREE.BufferAttribute(this.terrData, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.terrPosAttr);
    geo.setAttribute('aData', this.terrDataAttr);
    geo.setIndex(new THREE.BufferAttribute(stripIndices(1, n - 1), 1));

    // occulteur de profondeur : évite de peindre le ciel sous la vague
    const occluder = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uMargin: { value: TERR_MARGIN } },
      vertexShader: OCCLUDER_VERT,
      fragmentShader: OCCLUDER_FRAG,
      colorWrite: false,
      depthTest: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    }));
    occluder.frustumCulled = false;
    occluder.renderOrder = -2;
    scene.add(occluder);

    const terrain = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: TERRAIN_VERT,
      fragmentShader: TERRAIN_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    terrain.frustumCulled = false;
    terrain.renderOrder = 0;
    scene.add(terrain);
  }

  _buildRibbons(scene) {
    const verts = RIB_VIS * (RIB_SEG + 1) * 2;
    this.rbPos = new Float32Array(verts * 3);
    this.rbData = new Float32Array(verts * 4);
    this.rbGeo = new THREE.BufferGeometry();
    this.rbPosAttr = new THREE.BufferAttribute(this.rbPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.rbDataAttr = new THREE.BufferAttribute(this.rbData, 4).setUsage(THREE.DynamicDrawUsage);
    this.rbGeo.setAttribute('position', this.rbPosAttr);
    this.rbGeo.setAttribute('aRib', this.rbDataAttr);
    this.rbGeo.setIndex(new THREE.BufferAttribute(stripIndices(RIB_VIS, RIB_SEG), 1));
    this.rbGeo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(this.rbGeo, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    scene.add(mesh);
  }

  // Montant de cadre doré, dressé à la frontière entre deux tableaux
  _buildFrame(scene) {
    this.frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: FRAME_VERT,
      fragmentShader: FRAME_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }));
    this.frame.frustumCulled = false;
    this.frame.renderOrder = 1.5;
    scene.add(this.frame);
  }

  _buildTrail(scene) {
    const n = TRAIL_MAX;
    this.ribPos = new Float32Array(n * 2 * 3);
    this.ribUV = new Float32Array(n * 2 * 2);
    this.ribGeo = new THREE.BufferGeometry();
    this.ribPosAttr = new THREE.BufferAttribute(this.ribPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.ribUVAttr = new THREE.BufferAttribute(this.ribUV, 2).setUsage(THREE.DynamicDrawUsage);
    this.ribGeo.setAttribute('position', this.ribPosAttr);
    this.ribGeo.setAttribute('aUV', this.ribUVAttr);
    this.ribGeo.setIndex(new THREE.BufferAttribute(stripIndices(1, n - 1), 1));
    this.ribGeo.setDrawRange(0, 0);
    this.trailMesh = new THREE.Mesh(this.ribGeo, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      side: THREE.DoubleSide,
      ...PREMULTIPLIED,
    }));
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 2;
    scene.add(this.trailMesh);
  }

  _buildInstances(scene) {
    const cap = MAX_PART + MAX_ORBS + MAX_GADGETS;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    ]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.iPos = new Float32Array(cap * 3);
    this.iSize = new Float32Array(cap * 2);
    this.iColor = new Float32Array(cap * 4);
    this.iKind = new Float32Array(cap * 2);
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
      uniforms: { uTime: this.uniforms.uTime },
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      ...PREMULTIPLIED,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
  }

  _buildSpirit(scene) {
    this.spiritUniforms = {
      ...this.uniforms,
      uWing: { value: 0 },
      uDive: { value: 0 },
      uSquash: { value: 0 },
      uGhost: { value: 0 },
    };
    this.spirit = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), new THREE.ShaderMaterial({
      uniforms: this.spiritUniforms,
      vertexShader: SPIRIT_VERT,
      fragmentShader: SPIRIT_FRAG,
      ...PREMULTIPLIED,
    }));
    this.spirit.frustumCulled = false;
    this.spirit.renderOrder = 4;
    scene.add(this.spirit);
  }

  /* ----------------------------- entrées du joueur ----------------------- */

  press() {
    if (this.inputHold) return;
    this.inputHold = true;
    this.pressVy = this.player.vy;
    this.pressAir = !this.player.surf;
  }

  // Un appui bref en plein vol est un coup d'aile : l'amorce de plongeon est annulée
  release(duration) {
    this.inputHold = false;
    const p = this.player;
    if (duration < 0.17 && this.pressAir && !p.surf && p.y - terrainH(p.x) > 2.5) {
      p.vy = Math.max(p.vy, this.pressVy);
      this.flap();
    }
  }

  flap() {
    const p = this.player;
    if (!this.playing || p.surf || this.wings <= 0) return false;
    this.wings--;
    p.vy = Math.max(p.vy, 2) + 19;
    p.vx += 4;
    this.flapT = 1;
    this.events.push({ type: 'flap', x: p.x, y: p.y });
    return true;
  }

  /* -------------------------------- physique ----------------------------- */

  // Surface traversée par le haut entre (px,py) et (x,y) : ruban (sens unique) ou vague
  _probe(px, py, x, y) {
    for (const r of this.ribbons) {
      if (x < r.x0 || x > r.x1) continue;
      if (py >= r.f(Math.max(px, r.x0)) - 0.02 && y <= r.f(x)) return r;
    }
    return y <= terrainH(x) ? GROUND : null;
  }

  _padAt(x) {
    for (const g of this.gadgets) {
      if (g.type === 'pad' && g.cd <= 0 && Math.abs(x - g.x) < 1.9) return g;
    }
    return null;
  }

  // Fleur-trampoline : renvoie l'esprit vers le ciel, amortit n'importe quelle chute
  _bounce(pad) {
    const p = this.player;
    const sp = Math.max(Math.hypot(p.vx, p.vy), 20);
    p.surf = null;
    p.air = 0;
    p.y = terrainH(p.x) + 0.05;
    p.vy = 21 + 0.22 * sp;
    p.vx = Math.max(p.vx, 16);
    pad.cd = 0.6;
    pad.flash = 1;
    this._gain(20);
    this._splash(p.x, p.y, 15);
    this.events.push({ type: 'pad', x: p.x, y: p.y });
  }

  _gain(pts) { if (this.playing) this.score += pts * (this.grace > 0 ? 2 : 1); }

  /* ------------------------------- peinture ------------------------------ */

  // Toile vierge : le masque s'efface, et l'on recense ce qu'il y aura à peindre (une bande au-dessus de la vague)
  _newToile(i) {
    this.paint.fill(0);
    this.paintDirty = true;
    const w = tableau(i).waves;
    let total = 0;
    for (let c = 0; c < PW; c++) {
      const x = (c + 0.5) * LOOP / PW;
      let h = 0;
      for (let j = 0; j < 4; j++) h += w[j] * Math.sin(WAVE_K[j] * x + WAVE_PH[j]);
      for (let r = 0; r < PH; r++) {
        const y = PY0 + (r + 0.5) * (PY1 - PY0) / PH;
        const ok = y > h && y < h + BAND ? 1 : 0;
        this.countable[r * PW + c] = ok;
        total += ok;
      }
    }
    this.toTotal = total;
    this.toPainted = 0;
    this.toileT = 0;                  // temps passé sur la toile
    this.bleedT = 0;
    this.done = false;                // achevée : le cadre suivant est dressé
    this.bloomed = false;             // achevée et entièrement en couleur
  }

  // Une touche de peinture : disque au bord fondu, replié sur la boucle
  _dab(x, y, R) {
    const sx = PW / LOOP, sy = PH / (PY1 - PY0);
    const cx = x * sx, cy = (y - PY0) * sy;
    const c0 = Math.floor(cx - R * sx), c1 = Math.ceil(cx + R * sx);
    const r0 = Math.max(0, Math.floor(cy - R * sy)), r1 = Math.min(PH - 1, Math.ceil(cy + R * sy));
    const core = R * 0.7, m = this.paint, ok = this.countable;
    let gained = 0;
    for (let r = r0; r <= r1; r++) {
      const dy = (r + 0.5 - cy) / sy;
      for (let c = c0; c <= c1; c++) {
        const dx = (c + 0.5 - cx) / sx;
        const d = Math.hypot(dx, dy);
        if (d >= R) continue;
        const v = d <= core ? 255 : (255 * (R - d) / (R - core)) | 0;
        const k = r * PW + ((c % PW) + PW) % PW;
        if (v > m[k]) {
          if (m[k] < 128 && v >= 128 && ok[k]) gained++;
          m[k] = v;
        }
      }
    }
    this.toPainted += gained;
    this.paintDirty = true;
    if (gained) this._gain(gained * PAINT_PTS);
  }

  // La peinture fraîche diffuse lentement, comme une aquarelle sur papier humide : aucun recoin
  // ne reste hors d'atteinte, mais peindre large reste bien plus rapide qu'attendre
  _bleed(dt) {
    const m = this.paint, ok = this.countable;
    const inc = Math.max(1, Math.round(255 * dt * BLEED * PW / LOOP));   // un élément se remplit le temps que le front le traverse
    let gained = 0;
    for (let r = 0; r < PH; r++) {
      const row = r * PW, up = r > 0 ? row - PW : row, dn = r < PH - 1 ? row + PW : row;
      for (let c = 0; c < PW; c++) {
        const k = row + c, v = m[k];
        if (v === 255) continue;
        if (v >= 128 || m[row + (c === 0 ? PW - 1 : c - 1)] > 200 || m[row + (c === PW - 1 ? 0 : c + 1)] > 200
          || m[up + c] > 200 || m[dn + c] > 200) {
          const nv = Math.min(255, v + inc);
          if (v < 128 && nv >= 128 && ok[k]) gained++;
          m[k] = nv;
        }
      }
    }
    this.toPainted += gained;
    this.paintDirty = true;
  }

  // Éclaboussure : une grande touche et ses gouttes projetées
  _splash(x, y, R) {
    this._dab(x, y, R);
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * TAU, d = R * (0.75 + 0.55 * Math.random());
      this._dab(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, R * (0.18 + 0.22 * Math.random()));
    }
  }

  // La toile est achevée : elle s'épanouit d'elle-même, et le cadre suivant se dresse plus loin
  _achever() {
    const p = this.player, i = this.tabIndex;
    this.done = true;
    const next = Math.ceil((p.x + AVANCE) / CHUNK) * CHUNK;
    bornes.push(next);
    for (const c of [...this.chunks.keys()]) if (c * CHUNK >= next) this.chunks.delete(c);   // la suite appartient à la toile suivante
    const secs = this.toileT, passages = Math.floor((p.x - bornes[i]) / LOOP) + 1;
    if (this.playing) {
      this.stats.toiles++;
      this._gain(300 + 1200 * clamp(1 - (secs - 25) / 75, 0, 1));          // peindre vite rapporte davantage
      if (this.mode === 'survie' && this.lives < this.maxLives) {
        this.lives++;                                                        // chaque toile achevée rend une vie
        this.events.push({ type: 'life', lives: this.lives });
      }
    }
    this.events.push({ type: 'acheve', index: i, secs, passages });
  }

  // Ce qui restait en esquisse prend sa couleur
  _eclore(dt) {
    const m = this.paint, add = Math.max(1, Math.round(255 * dt / 0.9));
    let low = false;
    for (let k = 0; k < m.length; k++) {
      if (m[k] < 255) { m[k] = Math.min(255, m[k] + add); if (m[k] < 255) low = true; }
    }
    this.bloomed = !low;
    this.paintDirty = true;
  }

  _addGrace(v) {
    if (!this.playing || this.grace > 0) return;
    this.graceMeter = Math.min(1, this.graceMeter + v);
    if (this.graceMeter >= 1) {
      // état de grâce : vitesse, invulnérabilité, score doublé
      this.grace = GRACE_TIME;
      const p = this.player;
      if (p.surf) p.s = Math.max(p.s, GRACE_SPEED); else p.vx = Math.max(p.vx, GRACE_SPEED * 0.9);
      this.events.push({ type: 'grace' });
    }
  }

  _hurt(cause) {
    const p = this.player;
    this.lives--;
    this.invuln = INVULN;
    this.chain = 0;
    this.graceMeter = 0;
    this.squash = 1;
    this.events.push({ type: 'hurt', cause, lives: this.lives, x: p.x, y: p.y });
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * TAU, sp = 4 + Math.random() * 16;
      this._spawn(p.x, p.y + 0.6, Math.cos(a) * sp + p.vx * 0.3, Math.sin(a) * sp, 0.5 + Math.random() * 0.8,
        0.2 + Math.random() * 0.4, INK, 0.95, 0, 26, 0.8);
    }
    if (this.lives <= 0) {
      // la toile s'efface : l'esprit se dissout en encre dorée
      this.alive = false;
      this.blancOn = true;
      this.spirit.visible = false;
      for (let i = 0; i < 90; i++) {
        const a = Math.random() * TAU, sp = 2 + Math.random() * 20;
        this._spawn(p.x, p.y + 0.6, Math.cos(a) * sp, Math.sin(a) * sp, 0.8 + Math.random() * 1.6,
          0.2 + Math.random() * 0.3, GOLD, 1.3, 1, 8, 1.2, 0.04);
      }
      this.events.push({ type: 'death', cause });
    }
  }

  // Objets propres aux peintres : rebonds, tourbillons, colonnes d'air, flèches, taches
  _gadgets(dt) {
    const p = this.player;
    const cx = p.x, cy = p.y + 0.6;
    for (const g of this.gadgets) {
      if (g.dead || g.type === 'pad') continue;
      const dx = cx - g.x;
      if (dx < -g.reach || dx > g.reach) continue;
      const dy = cy - g.y;
      const d2 = dx * dx + dy * dy;

      if (g.type === 'bumper') {
        const R = g.r + 0.55;
        if (p.surf || g.cd > 0 || d2 >= R * R) continue;
        const d = Math.sqrt(d2) || 1;
        let nx = dx / d, ny = dy / d;
        if (g.up) {                        // ombrelles et feuilles : toujours vers le haut
          nx *= 0.35; ny = Math.abs(ny) * 0.6 + 0.8;
          const l = Math.hypot(nx, ny); nx /= l; ny /= l;
        }
        const vn = p.vx * nx + p.vy * ny;
        if (vn < 0) { p.vx -= 2 * vn * nx; p.vy -= 2 * vn * ny; }
        const sp = Math.max(Math.hypot(p.vx, p.vy) * 1.04, 30);
        let ux = p.vx, uy = p.vy;
        const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
        if (ux < 0.45) { ux = 0.45; uy = (uy < 0 ? -1 : 1) * 0.893; }   // on avance toujours
        if (g.up && uy < 0.5) { uy = 0.5; ux = 0.866; }
        p.vx = ux * sp; p.vy = uy * sp;
        p.x = g.x + nx * R; p.y = g.y + ny * R - 0.6;
        g.cd = 0.3; g.flash = 1;
        this._gain(25);
        this._addGrace(0.1);
        this._splash(g.x, g.y, 15);
        this.events.push({ type: 'bump', x: g.x, y: g.y, note: g.note });

      } else if (g.type === 'boost') {
        const R = g.r + 0.7;
        if (g.cd > 0 || d2 >= R * R) continue;
        if (p.surf) {
          p.s = Math.max(p.s + 10, 40);
        } else {
          const sp = Math.max(Math.hypot(p.vx, p.vy) + 12, 44);
          p.vx = Math.cos(g.ang) * sp; p.vy = Math.sin(g.ang) * sp;
        }
        g.cd = 0.5; g.flash = 1;
        this._gain(20);
        this._addGrace(0.12);
        this._splash(g.x, g.y, 15);
        this.events.push({ type: 'boost', x: g.x, y: g.y });

      } else if (g.type === 'blot') {
        const R = g.r * 0.8 + 0.5;
        if (d2 >= R * R) continue;
        g.dead = true;
        for (let i = 0; i < 26; i++) {
          const a = Math.random() * TAU, sp = 3 + Math.random() * 12;
          this._spawn(g.x, g.y, Math.cos(a) * sp + p.vx * 0.3, Math.sin(a) * sp, 0.5 + Math.random() * 0.7,
            0.2 + Math.random() * 0.45, INK, 0.95, 0, 24, 0.8);
        }
        if (this.grace > 0) {
          this._gain(50);                    // en état de grâce, l'esprit traverse l'encre
          this.events.push({ type: 'blotPop', x: g.x, y: g.y });
        } else if (this.vulnerable) {
          this._hurt('tache');
        } else if (this.invuln <= 0) {
          // sans enjeu de vie, l'encre englue : on perd son élan
          if (p.surf) p.s *= 0.6; else { p.vx *= 0.6; p.vy *= 0.6; }
          this.events.push({ type: 'blotPop', x: g.x, y: g.y });
        }

      } else if (g.type === 'swirl') {
        if (p.surf || d2 >= g.r * g.r) continue;
        const d = Math.sqrt(d2) || 1;
        const fall = 1 - d / g.r;
        const k = 0.5 - 0.5 * dy / d;                 // la volute aspire par le bas, relâche vers le haut
        p.vx += (-dy / d) * 62 * k * fall * dt;
        p.vy += ((dx / d) * 62 * k + 26) * fall * dt;
        p.vx = Math.max(p.vx, 9);
        const sp = Math.hypot(p.vx, p.vy);
        if (sp > 66) { p.vx *= 66 / sp; p.vy *= 66 / sp; }
        if (this.time - g.seen > 0.4) {
          this._gain(15);
          this._splash(g.x, g.y, 15);
          this.events.push({ type: 'swirl', x: g.x, y: g.y });
        }
        g.seen = this.time;

      } else if (g.type === 'shaft') {
        if (p.surf || Math.abs(dx) > g.w || cy > g.top) continue;
        if (!this.hold) p.vy = Math.min(p.vy + 72 * dt, 30);
        if (this.time - g.seen > 0.4) {
          this._gain(15);
          this._splash(g.x, cy, 15);
          this.events.push({ type: 'shaft', x: g.x, y: cy });
        }
        g.seen = this.time;
      }
    }
  }

  _step(dt) {
    const p = this.player;
    const hold = this.hold;
    p.px = p.x; p.py = p.y;

    if (p.surf) {
      const s = p.surf;
      if (s.isGround) {
        const pad = this._padAt(p.x);
        if (pad) { this._bounce(pad); return; }
      }
      const sl = surfSlope(s, p.x);
      const inv = 1 / Math.hypot(1, sl);
      const tx = inv, ty = sl * inv;
      const g = G * (hold ? DIVE_GROUND : LIGHT_GROUND);   // lourd en plongeon, léger relâché
      p.s -= g * ty * dt;                         // la pente donne ou reprend l'élan
      if (this.grace > 0) {
        if (p.s < GRACE_SPEED) p.s += 40 * dt;    // l'état de grâce emporte tout
      } else if (s.isGround) {
        p.s -= p.s * 0.045 * dt;                  // frottement de la peinture
        if (p.s < CRUISE) p.s += 12 * dt;         // le courant de la toile porte l'esprit
      } else if (p.s < RAIL) {
        p.s += 16 * dt;                           // un ruban est un rail : il entraîne
      }
      p.s = clamp(p.s, MIN_S, MAX_S);
      const vx = p.s * tx;
      let vy = p.s * ty;
      p.vx = vx; p.vy = vy;
      // envol : la surface se dérobe plus vite que la gravité ne rappelle, ou le ruban s'achève
      if (vx * vx * -surfCurv(s, p.x) > g || p.x + vx * dt > s.x1) {
        if (s.isGround && vy > 4 && this.catapulte) { vy *= 1.35; p.vy = vy; }   // Hokusai : la crête projette
        p.surf = null;
        p.air = 0;
        p.x += vx * dt;
        p.y += vy * dt;
        if (vy > 4 && p.s > 15) this.events.push({ type: 'takeoff', power: vy, speed: p.s, x: p.x, y: p.y });
      } else {
        p.x += vx * dt;
        p.y = s.f(p.x);
      }
      this._gadgets(dt);
    } else {
      let g = G;
      if (hold) g *= DIVE_AIR;
      else g *= (p.vy > 0 ? GLIDE_UP : GLIDE_DOWN) * (p.y > STRATO ? 0.85 : 1);
      p.vy = Math.max(p.vy - g * dt, -72);
      p.vx = Math.max(p.vx - p.vx * 0.02 * dt, 8);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.air += dt;
      this._gadgets(dt);
      if (!this.alive) return;
      const s = this._probe(p.px, p.py, p.x, p.y);
      if (!s) return;

      const pad = s.isGround ? this._padAt(p.x) : null;
      if (pad) { this._bounce(pad); return; }

      const sl = surfSlope(s, p.x);
      const inv = 1 / Math.hypot(1, sl);
      const tx = inv, ty = sl * inv;
      const sp = Math.hypot(p.vx, p.vy);
      const vt = p.vx * tx + p.vy * ty;
      const align = vt / sp;
      const impact = Math.abs(-p.vx * ty + p.vy * tx);
      const long = p.air > 0.25;
      const perfect = hold && sl < -0.18 && align > 0.86 && p.air > 0.3 && sp > 14;
      const violent = long && !perfect && impact > hurtImpact(this.tabIndex);

      if (perfect) {
        this.chain++;
        this.stats.perfects++;
        this.stats.bestChain = Math.max(this.stats.bestChain, this.chain);
        this._gain(100 * Math.min(this.chain, 5));
        this._addGrace(0.4);
        this._splash(p.x, p.y + 2, 24 + 2 * Math.min(this.chain, 5));
      } else if (p.air > 0.6 && align < 0.75) {
        this.chain = 0;                 // la série s'arrête, et l'élan retombe d'un palier
        if (this.grace <= 0) this.graceMeter = Math.max(0, this.graceMeter - 0.34);
      }
      // plongeon parfait : toute la vitesse est conservée, et la surface en rend davantage
      p.s = clamp(perfect ? sp + 4 + Math.min(this.chain, 5) : vt, MIN_S, MAX_S);
      p.y = s.f(p.x);
      p.surf = s;
      if (long) {
        this.events.push({
          type: 'land', perfect, violent, impact, speed: p.s, chain: this.chain, ribbon: !s.isGround,
          x: p.x, y: p.y, nx: -ty, ny: tx,
        });
      }
      if (violent && this.vulnerable) {
        p.s = Math.max(MIN_S, vt * 0.5);
        this._hurt('choc');
      }
    }
  }

  // Pilote automatique de l'écran d'accueil : plonge quand le plongeon mène à une pente descendante
  _autoDecide() {
    const p = this.player;
    if (p.surf) return surfSlope(p.surf, p.x + p.vx * 0.05) < -0.03;
    if (p.vy > 3) return false;
    let x = p.x, y = p.y, vx = p.vx, vy = p.vy;
    const dt = 1 / 30;
    for (let i = 0; i < 70; i++) {
      const ox = x, oy = y;
      vy = Math.max(vy - G * DIVE_AIR * dt, -72);
      x += vx * dt; y += vy * dt;
      const s = this._probe(ox, oy, x, y);
      if (s) {
        const sl = surfSlope(s, x);
        const inv = 1 / Math.hypot(1, sl);
        const align = (vx * inv + vy * sl * inv) / Math.hypot(vx, vy);
        return sl < -0.15 && align > 0.8;
      }
    }
    return false;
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

  _pigment() {
    const pal = tableau(this.tabIndex).palette;
    return pal[(Math.random() * pal.length) | 0];
  }

  _burst(e) {
    if (e.type === 'takeoff') {
      const n = 10 + Math.min(16, e.power | 0);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 0.9 + 0.2, sp = 4 + Math.random() * 10;
        this._spawn(e.x, e.y + 0.4, e.speed * 0.5 + Math.cos(a) * sp, Math.sin(a) * sp + e.power * 0.4,
          0.5 + Math.random() * 0.6, 0.22 + Math.random() * 0.2, GOLD, 1.3, 1, 6, 1.5, 0.05);
      }
    } else if (e.type === 'land') {
      const n = e.perfect ? 70 : Math.min(26, 6 + e.impact * 0.9) | 0;
      for (let i = 0; i < n; i++) {
        const spread = (Math.random() - 0.5) * (e.perfect ? 2.6 : 1.8);
        const sp = (e.perfect ? 9 : 4) + Math.random() * (e.perfect ? 22 : 6 + e.impact * 0.5);
        const dx = e.nx * Math.cos(spread) - e.ny * Math.sin(spread);
        const dy = e.nx * Math.sin(spread) + e.ny * Math.cos(spread);
        const gold = e.perfect && Math.random() < 0.4;
        this._spawn(e.x + (Math.random() - 0.5), e.y + 0.2, dx * sp + e.speed * 0.45, dy * sp,
          0.6 + Math.random() * 0.9, gold ? 0.3 : 0.16 + Math.random() * 0.34,
          gold ? GOLD : this._pigment(), gold ? 1.4 : 0.95, gold ? 1 : 0, gold ? 10 : 34, 0.6, gold ? 0.04 : 0);
      }
    } else if (e.type === 'collect' || e.type === 'flap' || e.type === 'bump' || e.type === 'boost' || e.type === 'pad') {
      const golden = e.type === 'collect' || e.type === 'flap';
      const n = e.type === 'collect' ? 9 : 18;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, sp = 3 + Math.random() * (e.type === 'collect' ? 8 : 13);
        this._spawn(e.x, e.y, Math.cos(a) * sp + this.player.vx * 0.5, Math.sin(a) * sp + this.player.vy * 0.3,
          0.35 + Math.random() * 0.45, 0.2 + Math.random() * 0.16, golden ? GOLD : this._pigment(), 1.4, 1, 0, 2.5, 0.05);
      }
    }
  }

  _emit(dt, cam) {
    const p = this.player, v = this.view;
    if (this.alive) {
      // poussière d'or et embruns de pigment dans le sillage ; la grâce les décuple
      this.emitAcc += dt * (10 + v.speed * (p.surf ? 1.6 : 0.7)) * (this.grace > 0 ? 2.2 : 1);
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        if (p.surf && Math.random() < 0.6 && this.grace <= 0) {
          this._spawn(v.x - Math.random() * 0.6, v.y + 0.1, p.vx * (0.25 + Math.random() * 0.3), 2 + Math.random() * (3 + v.speed * 0.16),
            0.4 + Math.random() * 0.5, 0.1 + Math.random() * 0.2, this._pigment(), 0.9, 0, 30, 0.5);
        } else {
          this._spawn(v.cx - Math.cos(this.angle) * 0.8 + (Math.random() - 0.5) * 0.5, v.cy - Math.sin(this.angle) * 0.8 + (Math.random() - 0.5) * 0.5,
            p.vx * 0.35, p.vy * 0.35 + (Math.random() - 0.3) * 2, 0.5 + Math.random() * 0.7, 0.12 + Math.random() * 0.14, GOLD, 1.0, 1, -1.5, 1.2);
        }
      }
    }
    // atmosphère propre au tableau : pollens, feuilles, pétales, embruns, paillettes
    const amb = tableau(this.tabIndex).ambient;
    const k = cam.viewH / cam.baseH;
    this.moteAcc += dt * amb.rate;
    while (this.moteAcc >= 1) {
      this.moteAcc -= 1;
      const col = amb.colors ? amb.colors[(Math.random() * amb.colors.length) | 0] : this._pigment();
      this._spawn(cam.x + (Math.random() * 2 - 0.6) * cam.halfW, cam.y + (Math.random() * 2 - 0.8) * cam.viewH,
        rand(amb.vx[0], amb.vx[1]), rand(amb.vy[0], amb.vy[1]), rand(amb.life[0], amb.life[1]),
        rand(amb.size[0], amb.size[1]) * k, col, amb.alpha, amb.kind, amb.grav, amb.drag);
    }
    // éclats lumineux des courants ascendants
    this.sparkAcc += dt * this.altF * 34;
    while (this.sparkAcc >= 1) {
      this.sparkAcc -= 1;
      this._spawn(cam.x + (Math.random() * 2 - 0.7) * cam.halfW, cam.y + (Math.random() * 2 - 1) * cam.viewH,
        p.vx * 0.2, 8 + Math.random() * 14, 0.9 + Math.random() * 1.1,
        (0.16 + Math.random() * 0.2) * k, [1.0, 0.92, 0.7], 1.2, 1, -3, 0.3, 0.09);
    }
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

  /* ---------------- génération : rubans, lucioles, objets ---------------- */

  _genChunk(c) {
    const orbs = [], ribbons = [], gadgets = [];
    const x0 = c * CHUNK;
    const toile = toileAt(x0);
    // même contenu à chaque passage : le tronçon est tiré de la toile et de sa place dans la boucle
    const rng = mulberry32((toile * 131 + c % LOOP_CHUNKS) * 7919 + 13);
    const tab = tableau(toile);
    const has = (t) => tab.regles.find((r) => r.t === t);
    const orb = (x, y, kind) => orbs.push({ x, y, ox: x, oy: y, kind, seed: rng(), got: false, pull: 0 });
    const gadget = (type, x, y, extra) => gadgets.push({
      type, x, y, r: 2.4, reach: 4, seed: rng(), cd: 0, flash: 0, dead: false, seen: -9, skin: 0, ...extra,
    });
    const top = (x) => ampAt(x) * 0.75;

    // rubans suspendus, par étages de plus en plus hauts
    if (c > 0) {
      const tiers = [[5, 4, 0.9], [13, 7, 0.8], [26, 10, 0.7], [45, 14, 0.55], [70, 18, 0.4]];
      for (let t = 0; t < tiers.length; t++) {
        const [base, span, prob] = tiers[t];
        if (rng() > prob) continue;
        const xs = x0 + rng() * CHUNK * 0.6;
        const r = makeRibbon(rng, xs, top(xs) + base + rng() * span, t);
        ribbons.push(r);
        // perles de lumière le long du ruban
        if (rng() < 0.8) {
          for (let x = r.x0 + r.L * 0.12; x < r.x0 + r.L * 0.9; x += 7) orb(x, r.f(x) + 1.4, t >= 3 ? 1 : 0);
        }
      }
    }

    const padRule = has('pad');
    let s0 = terrainSlope(x0);
    for (let x = x0; x < x0 + CHUNK; x += 1) {
      const s1 = terrainSlope(x + 1);
      if (x > 70 && s0 > 0 && s1 <= 0) {
        // crête : arche de lumière le long d'une trajectoire d'envol
        const xc = x + s0 / (s0 - s1), hc = terrainH(xc);
        if (hc > 0.8 && rng() < 0.6) {
          const vx = 24 + rng() * 10, vy = 15 + rng() * 10;
          for (let i = 0; i < 4; i++) {
            const t = (i + 1) * 0.33;
            const ox = xc + vx * t, oy = hc + 1.6 + vy * t - 0.5 * G * 0.47 * t * t;
            if (oy > terrainH(ox) + 1.5) orb(ox, oy, 0);
          }
        }
      } else if (x > 70 && s0 < 0 && s1 >= 0) {
        const xt = x + s0 / (s0 - s1);
        if (padRule && rng() < 0.7) {
          // fleur-trampoline au creux de la vague, couronnée de lumières
          gadget('pad', xt, terrainH(xt), { skin: padRule.skin, reach: 3 });
          for (let i = 0; i < 3; i++) orb(xt + 4 + i * 4.8, terrainH(xt) + 9 + i * 5.1 - i * i * 1.125, 0);
        } else if (rng() < 0.4) {
          // creux : perles posées sur l'eau
          for (let i = 0; i < 3; i++) {
            const ox = xt + (i - 1) * 3.3;
            orb(ox, terrainH(ox) + 1.3, 0);
          }
        }
      }
      s0 = s1;
    }

    // objets flottants selon les règles du peintre
    if (c > 0) {
      for (const rule of tab.regles) {
        if (rule.t === 'bumper') {
          const n = 2 + ((rng() * 2) | 0);
          for (let i = 0; i < n; i++) {
            const x = x0 + (i + 0.2 + rng() * 0.6) * CHUNK / n;
            const r = 2.1 + rng() * 1.1;
            gadget('bumper', x, top(x) + 7 + rng() * 26, { r, reach: r + 1.5, skin: rule.skin, up: !!rule.up, note: (rng() * 8) | 0 });
          }
        } else if (rule.t === 'swirl') {
          if (rng() < 0.85) {
            const x = x0 + rng() * CHUNK, r = 8 + rng() * 3.5;
            gadget('swirl', x, top(x) + 15 + rng() * 26, { r, reach: r });
          }
        } else if (rule.t === 'shaft') {
          if (rng() < 0.8) {
            const x = x0 + rng() * CHUNK;
            gadget('shaft', x, 34, { w: 3.6, top: 74, reach: 3.6 });
          }
        } else if (rule.t === 'boost') {
          const n = 1 + ((rng() * 2) | 0);
          for (let i = 0; i < n; i++) {
            const x = x0 + (i + 0.2 + rng() * 0.6) * CHUNK / n;
            gadget('boost', x, top(x) + 4 + rng() * 24, { r: 2.3, reach: 3.2, ang: -0.05 + rng() * 0.6 });
          }
        } else if (rule.t === 'blot') {
          const n = 1 + ((rng() * 2.4) | 0);
          for (let i = 0; i < n; i++) {
            const x = x0 + (i + 0.2 + rng() * 0.6) * CHUNK / n;
            const r = 1.7 + rng() * 0.9;
            gadget('blot', x, top(x) + 5 + rng() * 24, { r, reach: r + 1 });
          }
        }
      }
    }
    return { orbs, ribbons, gadgets };
  }

  _updateChunks() {
    const x = this.view.x;
    const c0 = Math.max(0, Math.floor((x - 280) / CHUNK)), c1 = Math.floor((x + 480) / CHUNK);
    let changed = false;
    for (let c = c0; c <= c1; c++) {
      if (!this.chunks.has(c)) { this.chunks.set(c, this._genChunk(c)); changed = true; }
    }
    for (const c of this.chunks.keys()) {
      if (c < c0 || c > c1) { this.chunks.delete(c); changed = true; }
    }
    if (changed) {
      this.ribbons = [];
      this.gadgets = [];
      for (const ch of this.chunks.values()) {
        this.ribbons.push(...ch.ribbons);
        this.gadgets.push(...ch.gadgets);
      }
      // ne jamais perdre le ruban sur lequel on glisse
      const s = this.player.surf;
      if (s && !s.isGround && !this.ribbons.includes(s)) this.ribbons.push(s);
    }
  }

  _updateOrbs(dt) {
    const v = this.view;
    if (!this.alive) return;
    for (const ch of this.chunks.values()) {
      for (const o of ch.orbs) {
        if (o.got) continue;
        const dx = v.cx - o.x, dy = v.cy - o.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 30 || o.pull > 0) {
          // aimantation : la lumière vient à l'esprit
          o.pull += dt * 3;
          const d = Math.sqrt(d2) + 1e-6;
          const sp = Math.min((8 + v.speed) * o.pull * 2.2 * dt, d);
          o.x += dx / d * sp;
          o.y += dy / d * sp;
        }
        if (d2 < 2.4) {
          o.got = true;
          this._collect(o);
        }
      }
    }
  }

  // Une lumière : une goutte de pigment là où elle flottait, et une charge d'aile
  _collect(o) {
    const n = o.kind === 1 ? 2 : 1;
    this._dab(o.ox, o.oy, 6 + n);
    this.events.push({ type: 'collect', x: o.x, y: o.y, kind: o.kind });
    if (!this.playing) return;
    this.stats.lights += n;
    this._gain(10 * n);
    if (this.wings < MAX_WINGS) {
      this.wingLights += n;
      if (this.wingLights >= WING_COST) {
        this.wingLights = 0;
        this.wings++;
        this.events.push({ type: 'wing' });
      }
    }
  }

  /* ------------------------------ mise à jour ---------------------------- */

  update(dt, cam) {
    this.time += dt;
    const p = this.player, v = this.view;
    this.catapulte = tableau(this.tabIndex).regles.some((r) => r.t === 'catapulte');

    if (this.alive && this.finale < 1) {
      this.hold = this.autopilot ? this._autoDecide() : this.inputHold;
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 12 && this.alive) { this._step(STEP); this.acc -= STEP; n++; }
      if (n === 12) this.acc = 0;
    } else {
      this.hold = false;
    }

    // état visuel interpolé entre deux pas de simulation
    const a = this.alive ? this.acc / STEP : 1;
    v.x = lerp(p.px, p.x, a);
    v.y = lerp(p.py, p.y, a);
    v.vx = p.vx; v.vy = p.vy;
    v.speed = Math.hypot(p.vx, p.vy);
    v.ground = !!p.surf;
    v.alt = v.y - terrainH(v.x);
    this.angle += (Math.atan2(p.vy, p.vx) - this.angle) * damp(16, dt);
    v.angle = this.angle;
    v.cx = v.x - Math.sin(this.angle) * 0.6;
    v.cy = v.y + Math.cos(this.angle) * 0.6;

    // l'esprit peint là où il passe ; plus son élan est grand, plus la touche est large
    if (this.alive && !this.finished) {
      this.toileT += dt;
      this._dab(v.cx, v.cy, BRUSH * (1 + 0.8 * this.elan));
      this.bleedT += dt;
      if (!this.done && this.bleedT >= 0.05) { this._bleed(this.bleedT); this.bleedT = 0; }
    }
    if (this.done && !this.bloomed) this._eclore(dt);

    this._updateChunks();
    this._updateOrbs(dt);
    this._rules(dt, cam);
    for (const e of this.events) {
      this._burst(e);
      if (e.type === 'land') this.squash = e.perfect ? 1 : Math.min(0.8, e.impact * 0.05);
    }
    this._emit(dt, cam);
    this._updateParticles(dt);
    for (const g of this.gadgets) {
      if (g.cd > 0) g.cd -= dt;
      g.flash *= Math.exp(-dt * 6);
    }

    this.flapT *= Math.exp(-dt * 5);
    this.wing += ((p.surf ? 0 : this.hold ? 0.22 : 1) - this.wing) * damp(9, dt);
    this.dive += ((this.hold ? 1 : 0) - this.dive) * damp(12, dt);
    this.squash *= Math.exp(-dt * 7);
    this.fever += (smoothstep(50, 68, v.speed) - this.fever) * damp(2.5, dt);
    this.altF += (smoothstep(30, 95, v.y) - this.altF) * damp(2, dt);

    // mémoire du sillage
    const lx = this.trailX[0], ly = this.trailY[0];
    if (this.alive && (this.trailN === 0 || (v.cx - lx) ** 2 + (v.cy - ly) ** 2 > 0.1)) {
      this.trailX.copyWithin(1, 0, TRAIL_MAX - 1);
      this.trailY.copyWithin(1, 0, TRAIL_MAX - 1);
      this.trailX[0] = v.cx; this.trailY[0] = v.cy;
      this.trailN = Math.min(TRAIL_MAX, this.trailN + 1);
    }
    // on rend les événements de ce pas ; ceux émis d'ici le prochain pas (entrées) s'y ajouteront
    const out = this.events;
    this.events = this._spare;
    this.events.length = 0;
    this._spare = out;
    return out;
  }

  // Règles au long cours : voyage, score, grâce, le Blanc
  _rules(dt, cam) {
    const p = this.player;
    if (!this.alive) {
      this.blancX += 260 * dt;          // le Blanc balaie toute la toile
      return;
    }
    if (this.finished) {
      // le Blanc traverse l'écran d'un bord à l'autre, sans reculer s'il talonnait déjà l'esprit
      this.finale += dt / FINALE_SWEEP;
      const front = cam.x + cam.halfW * (2.6 * this.finale - 1.3);
      this.blancX = this.mode === 'survie' ? Math.max(this.blancX, front) : front;
      return;
    }
    if (this.invuln > 0) this.invuln -= dt;

    // franchissement d'un cadre : une toile vierge à peindre
    const ti = toileAt(p.x);
    if (ti >= TABLEAU_COUNT) {
      // dernier cadre : le voyage s'achève, l'esprit poursuit seul sa route sous la toile vierge
      this._gain(250);
      this.finished = true;
      this.autopilot = true;
      this.grace = 0;
      this.events.push({ type: 'finale' });
      return;
    }
    if (ti > this.tabIndex) {
      this.tabIndex = ti;
      this._newToile(ti);
      if (this.playing) {
        this._gain(250);
        this.blancX = Math.min(this.blancX, p.x - 80);     // chaque toile conquise offre un répit
      }
      this.events.push({ type: 'gate', index: ti });
    }
    if (!this.done && this.toPainted >= this.toTotal * SEUIL) this._achever();

    if (this.playing) this.stats.maxAlt = Math.max(this.stats.maxAlt, p.y);

    if (this.grace > 0) {
      this.grace -= dt;
      if (this.grace <= 0) {
        this.grace = 0;
        this.graceMeter = 0;
        this.chain = 0;
        this.events.push({ type: 'graceEnd' });
      }
    } else if (this.graceMeter > 0) {
      this.graceMeter = Math.max(0, this.graceMeter - dt * 0.012);
    }

    // le Blanc : la toile vierge remonte derrière l'esprit et ronge la peinture
    if (this.mode === 'survie' && this.playing) {
      const speed = Math.min(31, 17 + 1.1 * this.tabIndex) * (this.grace > 0 ? 0.5 : 1);
      this.blancX = Math.max(this.blancX + speed * dt, p.x - BLANC_MAX);
      if (this.blancX >= p.x - 1) {
        if (this.invuln <= 0 && this.grace <= 0) {
          this._hurt('blanc');
          this.blancX = p.x - 55;
          if (p.surf) p.s = Math.max(p.s, 30); else p.vx = Math.max(p.vx, 30);
        } else {
          this.blancX = p.x - 14;
        }
      }
    } else {
      this.blancX = p.x - BLANC_START;
    }
  }

  /* ------------------- synchronisation GPU (relatif caméra) -------------- */

  sync(cam, audio) {
    const u = this.uniforms, v = this.view;
    const R = Math.hypot(cam.halfW, cam.viewH) * 1.03 + 3;

    // frontière entre la toile de gauche (A) et celle de droite (B)
    const iA = toileAt(cam.x - R);
    const seam = iA + 1 < bornes.length ? bornes[iA + 1] - cam.x : 1e6;
    const A = tableau(iA), B = tableau(iA + 1);
    u.uStyleA.value = A.style;
    u.uStyleB.value = B.style;
    u.uSeedA.value = A.seed;
    u.uSeedB.value = B.seed;
    u.uSeam.value = seam;
    u.uSeamOn.value = seam < R + 6 ? 1 : 0;
    u.uProgA.value = iA === this.tabIndex ? this.progress : 1;

    // peinture : la toile en cours suit le masque, une toile achevée est en couleur, la suivante en esquisse
    u.uPaintMap.value.set((cam.x % LOOP) / LOOP, 1 / LOOP, PY0 - cam.y, 1 / (PY1 - PY0));
    u.uPaintSide.value.set(iA === this.tabIndex ? 1 : 0, iA < this.tabIndex ? 1 : 0, iA + 1 === this.tabIndex ? 1 : 0, 0);
    if (this.paintDirty) { this.paintTex.needsUpdate = true; this.paintDirty = false; }

    u.uTime.value = this.time;
    u.uCamTex.value.set(cam.x % 65536, cam.y);
    u.uHalfH.value = cam.viewH;
    u.uBaseH.value = cam.baseH;
    u.uAspect.value = cam.aspect;
    u.uFever.value = this.fever;
    u.uGrace.value += ((this.grace > 0 ? 1 : 0) - u.uGrace.value) * 0.12;
    u.uAlt.value = this.altF;
    u.uBands.value.set(audio.bands[0], audio.bands[1], audio.bands[2]);
    u.uPulse.value = audio.pulse;
    u.uPlayer.value.set(v.cx - cam.x, v.cy - cam.y);
    u.uSpeed.value = v.speed;
    u.uAmp.value = ampAt(v.x) * 0.7;
    u.uRadiance.value = this.elan;
    this.skyMat.uniforms.uCover.value = R;

    this.frame.visible = seam < R + 6;
    this.frame.position.set(seam, 0, 0);
    this.frame.scale.set(3.6 * Math.pow(cam.viewH / cam.baseH, 0.6), 2 * R, 1);

    this._syncTerrain(cam, R);
    this._syncRibbons(cam, R);
    this._syncSpirit(cam);
    this._syncTrail(cam);
    this._syncInstances(cam);
  }

  _syncTerrain(cam, R) {
    const n = TERR_N, hs = this.terrH;
    const x0 = cam.x - R, dx = 2 * R / (n - 1);
    for (let i = 0; i < n + 2; i++) hs[i] = terrainH(x0 + (i - 1) * dx);
    const pos = this.terrPos, dat = this.terrData;
    for (let i = 0; i < n; i++) {
      const h = hs[i + 1];
      const sl = (hs[i + 2] - hs[i]) / (2 * dx);
      const xr = x0 + i * dx - cam.x, yr = h - cam.y;
      const yb = Math.min(-R - 2, yr - 2);
      const k = i * 6;
      pos[k] = xr; pos[k + 1] = yr + TERR_MARGIN; pos[k + 2] = 0;
      pos[k + 3] = xr; pos[k + 4] = yb; pos[k + 5] = 0;
      dat[k] = -TERR_MARGIN; dat[k + 1] = sl; dat[k + 2] = h;
      dat[k + 3] = yr - yb; dat[k + 4] = sl; dat[k + 5] = h;
    }
    this.terrPosAttr.needsUpdate = true;
    this.terrDataAttr.needsUpdate = true;
  }

  _syncRibbons(cam, R) {
    const pos = this.rbPos, dat = this.rbData;
    let n = 0;
    const thick = Math.pow(cam.viewH / cam.baseH, 0.7);     // le trait s'épaissit en dézoom
    for (const r of this.ribbons) {
      if (n >= RIB_VIS) break;
      if (r.x1 < cam.x - R || r.x0 > cam.x + R) continue;
      const base = n * (RIB_SEG + 1) * 2;
      for (let j = 0; j <= RIB_SEG; j++) {
        const t = j / RIB_SEG;
        const x = r.x0 + r.L * t;
        const top = r.f(x) - cam.y;
        const th = Math.max(0.03, r.th * thick * Math.pow(Math.sin(Math.PI * t), 0.4));
        const k = (base + j * 2) * 3, m = (base + j * 2) * 4;
        pos[k] = x - cam.x; pos[k + 1] = top + RIB_TOP; pos[k + 2] = 0;
        pos[k + 3] = x - cam.x; pos[k + 4] = top - th; pos[k + 5] = 0;
        dat[m] = t; dat[m + 1] = -RIB_TOP; dat[m + 2] = th; dat[m + 3] = r.seed;
        dat[m + 4] = t; dat[m + 5] = th; dat[m + 6] = th; dat[m + 7] = r.seed;
      }
      n++;
    }
    this.rbPosAttr.needsUpdate = true;
    this.rbDataAttr.needsUpdate = true;
    this.rbGeo.setDrawRange(0, n * RIB_SEG * 6);
  }

  _syncSpirit(cam) {
    const v = this.view, su = this.spiritUniforms;
    this.spirit.position.set(v.cx - cam.x, v.cy - cam.y, 0);
    this.spirit.rotation.z = this.angle;
    this.spirit.scale.setScalar(1.6 * Math.pow(cam.viewH / cam.baseH, 0.6));   // lisible en dézoom
    su.uWing.value = Math.min(1.5, this.wing + this.flapT * 0.9);
    su.uDive.value = this.dive;
    su.uSquash.value = this.squash;
    su.uGhost.value = this.invuln > 0 && this.alive ? 1 : 0;
  }

  _syncTrail(cam) {
    const v = this.view;
    this.trailMesh.visible = this.alive;
    const boost = this.elan;
    const n = Math.min(this.trailN, Math.floor(26 + 70 * boost));
    if (n < 3) { this.ribGeo.setDrawRange(0, 0); return; }
    const pos = this.ribPos, uv = this.ribUV;
    const ca = Math.cos(this.angle), sa = Math.sin(this.angle);
    const width = (0.32 + 0.12 * boost) * Math.pow(cam.viewH / cam.baseH, 0.6);
    const t = this.time;
    // le ruban part de la queue de l'esprit puis suit sa mémoire, en ondulant
    const px = (i) => (i === 0 ? v.cx - ca * 0.85 : this.trailX[i]);
    const py = (i) => {
      const uu = i / (n - 1);
      return (i === 0 ? v.cy - sa * 0.85 : this.trailY[i]) + Math.sin(uu * 9 - t * 5) * 0.24 * uu;
    };
    for (let i = 0; i < n; i++) {
      const uu = i / (n - 1);
      const x = px(i), y = py(i);
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, n - 1);
      let tx = px(i0) - px(i1), ty = py(i0) - py(i1);
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const w = width * Math.pow(1 - uu, 0.7) * (0.5 + 0.5 * Math.min(1, uu * 6));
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
    const zoom = Math.sqrt(cam.viewH / cam.baseH);   // les lucioles restent lisibles en dézoom
    const mx = cam.halfW * 1.3 + 14, my = cam.viewH * 1.3 + 14;
    const put = (x, y, rot, w, h, r, g, b, a, kind, misc) => {
      iPos[n * 3] = x; iPos[n * 3 + 1] = y; iPos[n * 3 + 2] = rot;
      iSize[n * 2] = w; iSize[n * 2 + 1] = h;
      iCol[n * 4] = r; iCol[n * 4 + 1] = g; iCol[n * 4 + 2] = b; iCol[n * 4 + 3] = a;
      iKind[n * 2] = kind; iKind[n * 2 + 1] = misc;
      n++;
    };

    // objets des peintres (dessinés en premier : derrière les lumières et les particules)
    let ng = 0;
    for (const g of this.gadgets) {
      if (g.dead || ng >= MAX_GADGETS) continue;
      const rx = g.x - cam.x, ry = g.y - cam.y;
      if (Math.abs(rx) > mx || (g.type !== 'shaft' && Math.abs(ry) > my)) continue;
      const pal = tableau(toileAt(g.x)).palette;
      const c = pal[(g.seed * pal.length) | 0];
      const misc = g.skin + g.seed * 0.98;
      const a = 1 + g.flash;
      if (g.type === 'pad') {
        put(rx, ry + 0.3, Math.atan(terrainSlope(g.x)), 4.2, 2.0, c[0], c[1], c[2], a, 3, misc);
      } else if (g.type === 'swirl') {
        put(rx, ry, 0, g.r * 2, g.r * 2, c[0], c[1], c[2], a, 4, misc);
      } else if (g.type === 'bumper') {
        const s = g.r * 2.2 * (1 + 0.18 * g.flash);
        put(rx, ry + Math.sin(t * 1.3 + g.seed * TAU) * 0.3, 0, s, s, c[0], c[1], c[2], a, 5, misc);
      } else if (g.type === 'shaft') {
        put(rx, 34 - cam.y, 0, g.w * 2.6, 84, c[0], c[1], c[2], a, 6, misc);
      } else if (g.type === 'boost') {
        const s = g.r * 2.4 * (1 + 0.25 * g.flash);
        put(rx, ry, g.ang, s, s, c[0], c[1], c[2], a, 7, misc);
      } else if (g.type === 'blot') {
        const s = g.r * 3.0;
        put(rx, ry + Math.sin(t * 0.9 + g.seed * TAU) * 0.5, 0, s, s, 0, 0, 0, 1, 8, misc);
      }
      ng++;
    }

    let no = 0;
    for (const ch of this.chunks.values()) {
      for (const o of ch.orbs) {
        if (o.got || no >= MAX_ORBS) continue;
        const rx = o.x - cam.x, ry = o.y - cam.y;
        if (Math.abs(rx) > cam.halfW * 1.3 + 6 || Math.abs(ry) > cam.viewH * 1.3 + 6) continue;
        const s = (o.kind === 1 ? 2.9 : 2.3) * zoom;
        put(rx, ry + Math.sin(t * 1.7 + o.seed * TAU) * 0.25, 0, s, s, 1.0, 0.8, 0.4, 1, 2, o.seed);
        no++;
      }
    }

    for (let i = 0; i < MAX_PART; i++) {
      const life = this.pLife[i];
      if (life <= 0) continue;
      const f = life / this.pMax[i];
      const vx = this.pVX[i], vy = this.pVY[i];
      const st = this.pStretch[i];
      const sz = this.pSize[i] * (0.55 + 0.45 * f);
      put(this.pX[i] - cam.x, this.pY[i] - cam.y, st > 0 ? Math.atan2(vy, vx) : 0,
        sz * (1 + Math.hypot(vx, vy) * st), sz,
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
