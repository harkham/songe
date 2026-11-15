// world.js — Le monde : vagues de peinture, rubans suspendus, physique de glisse,
// esprit, sillage, lucioles, particules. Tout est rendu relativement à la caméra
// (origine flottante) pour rester net à n'importe quelle distance parcourue.

import * as THREE from 'three';
import {
  SKY_VERT, SKY_FRAG, TERRAIN_VERT, TERRAIN_FRAG, OCCLUDER_VERT, OCCLUDER_FRAG,
  RIBBON_VERT, RIBBON_FRAG, SPIRIT_VERT, SPIRIT_FRAG, TRAIL_VERT, TRAIL_FRAG,
  PARTICLE_VERT, PARTICLE_FRAG,
} from './shaders.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

/* -------------------------------------------------------------------------- */
/*  Biomes picturaux                                                           */
/* -------------------------------------------------------------------------- */

export const BIOME_LEN = 1000;   // distance d'un tableau
const BIOME_BLEND = 0.28;        // part du tableau consacrée au fondu vers le suivant

// Couleurs de pigments projetés, par tableau (Monet, Van Gogh, Hokusai, Kandinsky)
export const PALETTES = [
  [[1.0, 0.86, 0.70], [0.72, 0.86, 0.84], [0.80, 0.70, 0.92], [1.0, 0.70, 0.78]],
  [[1.0, 0.80, 0.16], [0.20, 0.42, 0.80], [0.85, 0.90, 0.70], [0.10, 0.25, 0.55]],
  [[0.96, 0.93, 0.85], [0.20, 0.34, 0.60], [0.75, 0.82, 0.84], [0.10, 0.18, 0.40]],
  [[0.86, 0.18, 0.13], [0.98, 0.80, 0.12], [0.12, 0.24, 0.62], [0.07, 0.06, 0.08]],
];
const GOLD = [1.0, 0.78, 0.32];

const _biome = { a: 0, b: 1, mix: 0, frac: 0 };
export function biomeAt(x) {
  const b = Math.max(0, x) / BIOME_LEN;
  const i = Math.floor(b);
  _biome.frac = b - i;
  _biome.a = i % 4;
  _biome.b = (i + 1) % 4;
  _biome.mix = smoothstep(1 - BIOME_BLEND, 1, _biome.frac);
  return _biome;
}

/* -------------------------------------------------------------------------- */
/*  Vagues : somme de sinusoïdes dont les amplitudes dépendent du tableau      */
/* -------------------------------------------------------------------------- */

const WAVE_K = [TAU / 61, TAU / 36.3, TAU / 21.7, TAU / 12.9];
const WAVE_PH = [0.4, 1.7, 4.1, 2.6];
const WAVE_AMP = [
  [2.1, 2.3, 0.9, 0.22],   // Monet : houle douce
  [2.5, 2.6, 1.3, 0.28],   // Van Gogh : collines roulantes
  [5.4, 2.7, 0.8, 0.18],   // Hokusai : vagues monumentales
  [2.0, 3.3, 1.5, 0.20],   // Kandinsky : rythme nerveux
];

export function terrainH(x) {
  const bi = biomeAt(x);
  const A = WAVE_AMP[bi.a], B = WAVE_AMP[bi.b], m = bi.mix;
  let h = 0;
  for (let j = 0; j < 4; j++) h += (A[j] + (B[j] - A[j]) * m) * Math.sin(WAVE_K[j] * x + WAVE_PH[j]);
  return h;
}
export function ampAt(x) {
  const bi = biomeAt(x);
  const A = WAVE_AMP[bi.a], B = WAVE_AMP[bi.b], m = bi.mix;
  let s = 0;
  for (let j = 0; j < 4; j++) s += A[j] + (B[j] - A[j]) * m;
  return s;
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
/*  Constantes de glisse                                                       */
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

const TERR_N = 360;        // colonnes de la bande de vague
const TERR_MARGIN = 2.2;   // marge au-dessus de la surface (écume)
const RIB_VIS = 16;        // rubans visibles simultanément
const RIB_SEG = 36;
const RIB_TOP = 0.2;       // marge d'anticrénelage au-dessus du ruban
const TRAIL_MAX = 96;
const MAX_PART = 1200;
const MAX_ORBS = 300;
const CHUNK = 120;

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
    // uniformes partagés par tous les matériaux du monde
    this.uniforms = {
      uTime: { value: 0 },
      uCamTex: { value: new THREE.Vector2() },
      uHalfH: { value: 15 },
      uBaseH: { value: 15 },
      uAspect: { value: 1.6 },
      uStyleA: { value: 0 },
      uStyleB: { value: 1 },
      uMix: { value: 0 },
      uProg: { value: new THREE.Vector4() },
      uFever: { value: 0 },
      uAlt: { value: 0 },
      uBands: { value: new THREE.Vector3() },
      uPulse: { value: 0 },
      uPlayer: { value: new THREE.Vector2() },
      uSpeed: { value: 0 },
      uAmp: { value: 4 },
      uRadiance: { value: 0 },
    };

    const y0 = terrainH(0);
    this.player = { x: 0, y: y0, px: 0, py: y0, vx: CRUISE, vy: 0, s: CRUISE, surf: GROUND, air: 0 };
    this.inputHold = false;
    this.autopilot = true;
    this.hold = false;
    this.acc = 0;
    this.time = 0;
    this.events = [];
    this.radiance = 0;
    this.chain = 0;          // plongeons parfaits enchaînés

    // état visuel lissé
    this.view = { x: 0, y: y0, cx: 0, cy: y0, vx: CRUISE, vy: 0, speed: CRUISE, angle: 0, ground: true, alt: 0 };
    this.angle = 0;
    this.wing = 0;
    this.dive = 0;
    this.squash = 0;
    this.fever = 0;
    this.altF = 0;

    // sillage
    this.trailX = new Float64Array(TRAIL_MAX);
    this.trailY = new Float64Array(TRAIL_MAX);
    this.trailN = 0;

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
    this.pHead = 0;
    this.emitAcc = 0;
    this.moteAcc = 0;
    this.sparkAcc = 0;

    // tronçons de monde générés : lucioles et rubans
    this.chunks = new Map();
    this.ribbons = [];

    this._buildSky(scene);
    this._buildTerrain(scene);
    this._buildRibbons(scene);
    this._buildTrail(scene);
    this._buildInstances(scene);
    this._buildSpirit(scene);
    this._updateChunks();
  }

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
    const mesh = new THREE.Mesh(this.ribGeo, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      side: THREE.DoubleSide,
      ...PREMULTIPLIED,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
  }

  _buildInstances(scene) {
    const cap = MAX_PART + MAX_ORBS;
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

  /* -------------------------------- physique ----------------------------- */

  // Surface traversée par le haut entre (px,py) et (x,y) : ruban (sens unique) ou vague
  _probe(px, py, x, y) {
    for (const r of this.ribbons) {
      if (x < r.x0 || x > r.x1) continue;
      if (py >= r.f(Math.max(px, r.x0)) - 0.02 && y <= r.f(x)) return r;
    }
    return y <= terrainH(x) ? GROUND : null;
  }

  _step(dt) {
    const p = this.player;
    const hold = this.hold;
    p.px = p.x; p.py = p.y;

    if (p.surf) {
      const s = p.surf;
      const sl = surfSlope(s, p.x);
      const inv = 1 / Math.hypot(1, sl);
      const tx = inv, ty = sl * inv;
      const g = G * (hold ? DIVE_GROUND : LIGHT_GROUND);   // lourd en plongeon, léger relâché
      p.s -= g * ty * dt;                         // la pente donne ou reprend l'élan
      if (s.isGround) {
        p.s -= p.s * 0.045 * dt;                  // frottement de la peinture
        if (p.s < CRUISE) p.s += 12 * dt;          // le courant de la toile porte l'esprit
      } else if (p.s < RAIL) {
        p.s += 16 * dt;                           // un ruban est un rail : il entraîne
      }
      p.s = clamp(p.s, MIN_S, MAX_S);
      const vx = p.s * tx, vy = p.s * ty;
      p.vx = vx; p.vy = vy;
      // envol : la surface se dérobe plus vite que la gravité ne rappelle, ou le ruban s'achève
      if (vx * vx * -surfCurv(s, p.x) > g || p.x + vx * dt > s.x1) {
        p.surf = null;
        p.air = 0;
        p.x += vx * dt;
        p.y += vy * dt;
        if (vy > 4 && p.s > 15) this.events.push({ type: 'takeoff', power: vy, speed: p.s, x: p.x, y: p.y });
      } else {
        p.x += vx * dt;
        p.y = s.f(p.x);
      }
    } else {
      let g = G;
      if (hold) g *= DIVE_AIR;
      else g *= (p.vy > 0 ? GLIDE_UP : GLIDE_DOWN) * (p.y > STRATO ? 0.85 : 1);
      p.vy = Math.max(p.vy - g * dt, -72);
      p.vx = Math.max(p.vx - p.vx * 0.02 * dt, 8);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.air += dt;
      const s = this._probe(p.px, p.py, p.x, p.y);
      if (s) {
        const sl = surfSlope(s, p.x);
        const inv = 1 / Math.hypot(1, sl);
        const tx = inv, ty = sl * inv;
        const sp = Math.hypot(p.vx, p.vy);
        const vt = p.vx * tx + p.vy * ty;
        const align = vt / sp;
        const impact = Math.abs(-p.vx * ty + p.vy * tx);
        const perfect = hold && sl < -0.18 && align > 0.86 && p.air > 0.3 && sp > 14;
        if (perfect) this.chain++;
        else if (p.air > 0.6 && align < 0.75) this.chain = 0;
        // plongeon parfait : toute la vitesse est conservée, et la surface en rend davantage
        p.s = clamp(perfect ? sp + 4 + Math.min(this.chain, 5) : vt, MIN_S, MAX_S);
        p.y = s.f(p.x);
        p.surf = s;
        if (p.air > 0.25) {
          this.events.push({
            type: 'land', perfect, impact, speed: p.s, chain: this.chain, ribbon: !s.isGround,
            x: p.x, y: p.y, nx: -ty, ny: tx,
          });
        }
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
    const bi = biomeAt(this.player.x);
    const pal = PALETTES[Math.random() < bi.mix ? bi.b : bi.a];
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
    } else if (e.type === 'collect') {
      for (let i = 0; i < 9; i++) {
        const a = Math.random() * TAU, sp = 3 + Math.random() * 8;
        this._spawn(e.x, e.y, Math.cos(a) * sp + this.player.vx * 0.6, Math.sin(a) * sp + this.player.vy * 0.4,
          0.35 + Math.random() * 0.4, 0.2 + Math.random() * 0.16, GOLD, 1.5, 1, 0, 2.5, 0.05);
      }
    }
  }

  _emit(dt, cam) {
    const p = this.player, v = this.view;
    // poussière d'or et embruns de pigment dans le sillage
    this.emitAcc += dt * (10 + v.speed * (p.surf ? 1.6 : 0.7));
    while (this.emitAcc >= 1) {
      this.emitAcc -= 1;
      if (p.surf && Math.random() < 0.6) {
        this._spawn(v.x - Math.random() * 0.6, v.y + 0.1, p.vx * (0.25 + Math.random() * 0.3), 2 + Math.random() * (3 + v.speed * 0.16),
          0.4 + Math.random() * 0.5, 0.1 + Math.random() * 0.2, this._pigment(), 0.9, 0, 30, 0.5);
      } else {
        this._spawn(v.cx - Math.cos(this.angle) * 0.8 + (Math.random() - 0.5) * 0.5, v.cy - Math.sin(this.angle) * 0.8 + (Math.random() - 0.5) * 0.5,
          p.vx * 0.35, p.vy * 0.35 + (Math.random() - 0.3) * 2, 0.5 + Math.random() * 0.7, 0.12 + Math.random() * 0.14, GOLD, 1.0, 1, -1.5, 1.2);
      }
    }
    // pollens de pigment en suspension
    this.moteAcc += dt * 5;
    while (this.moteAcc >= 1) {
      this.moteAcc -= 1;
      this._spawn(cam.x + (Math.random() * 2 - 0.6) * cam.halfW, cam.y + (Math.random() * 2 - 1) * cam.viewH,
        -1 - Math.random() * 2, (Math.random() - 0.4) * 1.2, 2.5 + Math.random() * 2.5,
        (0.08 + Math.random() * 0.1) * cam.viewH / cam.baseH, this._pigment(), 0.5, 0, -0.2, 0.2);
    }
    // éclats lumineux des courants ascendants
    this.sparkAcc += dt * this.altF * 34;
    while (this.sparkAcc >= 1) {
      this.sparkAcc -= 1;
      this._spawn(cam.x + (Math.random() * 2 - 0.7) * cam.halfW, cam.y + (Math.random() * 2 - 1) * cam.viewH,
        p.vx * 0.2, 8 + Math.random() * 14, 0.9 + Math.random() * 1.1,
        (0.16 + Math.random() * 0.2) * cam.viewH / cam.baseH, [1.0, 0.92, 0.7], 1.2, 1, -3, 0.3, 0.09);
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

  /* --------------------- génération : rubans et lucioles ----------------- */

  _genChunk(c) {
    const orbs = [], ribbons = [];
    const rng = mulberry32(c * 7919 + 13);
    const x0 = c * CHUNK;
    const orb = (x, y, kind) => orbs.push({ x, y, kind, seed: rng(), got: false, pull: 0 });

    // rubans suspendus, par étages de plus en plus hauts
    if (c > 0) {
      const tiers = [[5, 4, 0.9], [13, 7, 0.8], [26, 10, 0.7], [45, 14, 0.55], [70, 18, 0.4]];
      for (let t = 0; t < tiers.length; t++) {
        const [base, span, prob] = tiers[t];
        if (rng() > prob) continue;
        const xs = x0 + rng() * CHUNK * 0.6;
        const r = makeRibbon(rng, xs, ampAt(xs) * 0.75 + base + rng() * span, t);
        ribbons.push(r);
        // perles de lumière le long du ruban
        if (rng() < 0.8) {
          for (let x = r.x0 + r.L * 0.12; x < r.x0 + r.L * 0.9; x += 3.6) orb(x, r.f(x) + 1.4, t >= 3 ? 1 : 0);
        }
      }
    }

    let s0 = terrainSlope(x0);
    for (let x = x0; x < x0 + CHUNK; x += 1) {
      const s1 = terrainSlope(x + 1);
      if (x > 70 && s0 > 0 && s1 <= 0) {
        // crête : arche de lumière le long d'une trajectoire d'envol
        const xc = x + s0 / (s0 - s1), hc = terrainH(xc);
        if (hc > 0.8 && rng() < 0.6) {
          const vx = 24 + rng() * 10, vy = 15 + rng() * 10;
          for (let i = 0; i < 6; i++) {
            const t = (i + 1) * 0.22;
            const ox = xc + vx * t, oy = hc + 1.6 + vy * t - 0.5 * G * 0.47 * t * t;
            if (oy > terrainH(ox) + 1.5) orb(ox, oy, 0);
          }
        }
      } else if (x > 70 && s0 < 0 && s1 >= 0 && rng() < 0.4) {
        // creux : perles posées sur l'eau
        const xt = x + s0 / (s0 - s1);
        for (let i = 0; i < 4; i++) {
          const ox = xt + (i - 1.5) * 2.2;
          orb(ox, terrainH(ox) + 1.3, 0);
        }
      }
      s0 = s1;
    }
    return { orbs, ribbons };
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
      for (const ch of this.chunks.values()) this.ribbons.push(...ch.ribbons);
      // ne jamais perdre le ruban sur lequel on glisse
      const s = this.player.surf;
      if (s && !s.isGround && !this.ribbons.includes(s)) this.ribbons.push(s);
    }
  }

  _updateOrbs(dt) {
    const v = this.view;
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
          this.radiance = Math.min(1, this.radiance + (o.kind === 1 ? 0.035 : 0.02));
          this.events.push({ type: 'collect', x: o.x, y: o.y, kind: o.kind });
        }
      }
    }
  }

  /* ------------------------------ mise à jour ---------------------------- */

  update(dt, cam) {
    this.events.length = 0;
    this.time += dt;
    this.hold = this.autopilot ? this._autoDecide() : this.inputHold;

    this.acc += dt;
    let n = 0;
    while (this.acc >= STEP && n < 12) { this._step(STEP); this.acc -= STEP; n++; }
    if (n === 12) this.acc = 0;

    // état visuel interpolé entre deux pas de simulation
    const p = this.player, v = this.view;
    const a = this.acc / STEP;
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

    this._updateChunks();
    this._updateOrbs(dt);
    for (const e of this.events) {
      this._burst(e);
      if (e.type === 'land') this.squash = e.perfect ? 1 : Math.min(0.8, e.impact * 0.05);
    }
    this._emit(dt, cam);
    this._updateParticles(dt);

    this.wing += ((p.surf ? 0 : this.hold ? 0.22 : 1) - this.wing) * damp(9, dt);
    this.dive += ((this.hold ? 1 : 0) - this.dive) * damp(12, dt);
    this.squash *= Math.exp(-dt * 7);
    this.fever += (smoothstep(50, 68, v.speed) - this.fever) * damp(2.5, dt);
    this.altF += (smoothstep(30, 95, v.y) - this.altF) * damp(2, dt);
    this.radiance = Math.max(0, this.radiance - dt * 0.004);

    // mémoire du sillage
    const lx = this.trailX[0], ly = this.trailY[0];
    if (this.trailN === 0 || (v.cx - lx) ** 2 + (v.cy - ly) ** 2 > 0.1) {
      this.trailX.copyWithin(1, 0, TRAIL_MAX - 1);
      this.trailY.copyWithin(1, 0, TRAIL_MAX - 1);
      this.trailX[0] = v.cx; this.trailY[0] = v.cy;
      this.trailN = Math.min(TRAIL_MAX, this.trailN + 1);
    }
    return this.events;
  }

  /* ------------------- synchronisation GPU (relatif caméra) -------------- */

  sync(cam, audio) {
    const u = this.uniforms, v = this.view;
    const bi = biomeAt(v.x);
    u.uTime.value = this.time;
    u.uCamTex.value.set(cam.x % 65536, cam.y);
    u.uHalfH.value = cam.viewH;
    u.uBaseH.value = cam.baseH;
    u.uAspect.value = cam.aspect;
    u.uStyleA.value = bi.a;
    u.uStyleB.value = bi.b;
    u.uMix.value = bi.mix;
    const prog = [0, 0, 0, 0];
    prog[bi.a] = bi.frac;
    prog[bi.b] = bi.frac - 1;
    u.uProg.value.set(prog[0], prog[1], prog[2], prog[3]);
    u.uFever.value = this.fever;
    u.uAlt.value = this.altF;
    u.uBands.value.set(audio.bands[0], audio.bands[1], audio.bands[2]);
    u.uPulse.value = audio.pulse;
    u.uPlayer.value.set(v.cx - cam.x, v.cy - cam.y);
    u.uSpeed.value = v.speed;
    u.uAmp.value = ampAt(v.x) * 0.7;
    u.uRadiance.value = this.radiance;

    const R = Math.hypot(cam.halfW, cam.viewH) * 1.03 + 3;
    this.skyMat.uniforms.uCover.value = R;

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
    su.uWing.value = this.wing;
    su.uDive.value = this.dive;
    su.uSquash.value = this.squash;
  }

  _syncTrail(cam) {
    const v = this.view;
    const n = Math.min(this.trailN, Math.floor(26 + 70 * this.radiance));
    if (n < 3) { this.ribGeo.setDrawRange(0, 0); return; }
    const pos = this.ribPos, uv = this.ribUV;
    const ca = Math.cos(this.angle), sa = Math.sin(this.angle);
    const width = (0.34 + 0.2 * this.radiance) * Math.pow(cam.viewH / cam.baseH, 0.6);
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

    for (const ch of this.chunks.values()) {
      for (const o of ch.orbs) {
        if (o.got || n >= MAX_ORBS) continue;
        const rx = o.x - cam.x, ry = o.y - cam.y;
        if (Math.abs(rx) > cam.halfW * 1.3 + 6 || Math.abs(ry) > cam.viewH * 1.3 + 6) continue;
        const s = (o.kind === 1 ? 2.9 : 2.3) * zoom;
        iPos[n * 3] = rx; iPos[n * 3 + 1] = ry + Math.sin(t * 1.7 + o.seed * TAU) * 0.25; iPos[n * 3 + 2] = 0;
        iSize[n * 2] = s; iSize[n * 2 + 1] = s;
        iCol[n * 4] = 1.0; iCol[n * 4 + 1] = 0.8; iCol[n * 4 + 2] = 0.4; iCol[n * 4 + 3] = 1;
        iKind[n * 2] = 2; iKind[n * 2 + 1] = o.seed;
        n++;
      }
    }

    for (let i = 0; i < MAX_PART; i++) {
      const life = this.pLife[i];
      if (life <= 0) continue;
      const f = life / this.pMax[i];
      const vx = this.pVX[i], vy = this.pVY[i];
      const st = this.pStretch[i];
      const sz = this.pSize[i] * (0.55 + 0.45 * f);
      iPos[n * 3] = this.pX[i] - cam.x; iPos[n * 3 + 1] = this.pY[i] - cam.y;
      iPos[n * 3 + 2] = st > 0 ? Math.atan2(vy, vx) : 0;
      iSize[n * 2] = sz * (1 + Math.hypot(vx, vy) * st); iSize[n * 2 + 1] = sz;
      iCol[n * 4] = this.pCol[i * 4]; iCol[n * 4 + 1] = this.pCol[i * 4 + 1]; iCol[n * 4 + 2] = this.pCol[i * 4 + 2];
      iCol[n * 4 + 3] = this.pCol[i * 4 + 3] * Math.min(1, f * 3) * Math.min(1, (1 - f) * 12);
      iKind[n * 2] = this.pKind[i]; iKind[n * 2 + 1] = 0;
      n++;
    }

    this.instGeo.instanceCount = n;
    this.iPosAttr.needsUpdate = true;
    this.iSizeAttr.needsUpdate = true;
    this.iColorAttr.needsUpdate = true;
    this.iKindAttr.needsUpdate = true;
  }
}
