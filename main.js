// main.js — Rendu, post-traitement, caméra cinématographique, entrées, interface et boucle de jeu.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { World, ampAt } from './world.js';
import { TABLEAU_COUNT as TOILES, tableau, romain } from './tableaux.js';
import { AudioEngine } from './audio.js';
import { POST_VERT, POST_FRAG } from './shaders.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const $ = (id) => document.getElementById(id);

/* -------------------------------------------------------------------------- */
/*  Rendu                                                                      */
/* -------------------------------------------------------------------------- */

const canvas = $('toile');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
camera.position.z = 10;

const world = new World(scene);
const audio = new AudioEngine();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.7, 0.98);
composer.addPass(bloom);
const postMat = new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uPixelRatio: { value: 1 },
    uTime: { value: 0 },
    uAberr: { value: 0.002 },
    uFlash: { value: 0 },
    uHurt: { value: 0 },
    uDanger: { value: 0 },
    uBlanc: { value: new THREE.Vector2(-1, 0) },
    uShock: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uShockCol: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  },
  vertexShader: POST_VERT,
  fragmentShader: POST_FRAG,
});
composer.addPass(new ShaderPass(postMat));

// Résolution adaptative : on préfère 60 images par seconde à des pixels superflus
const MAX_PR = Math.min(window.devicePixelRatio || 1, 2);
let pixelRatio = MAX_PR;
let frameAvg = 16.7, slowTime = 0, fastTime = 0, upscaleLocked = false;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w, h);
  postMat.uniforms.uRes.value.set(w * pixelRatio, h * pixelRatio);
  postMat.uniforms.uPixelRatio.value = pixelRatio;
}
window.addEventListener('resize', resize);
resize();

function adaptResolution(dtReal) {
  frameAvg += (dtReal * 1000 - frameAvg) * 0.05;
  if (frameAvg > 21) { slowTime += dtReal; fastTime = 0; }
  else if (frameAvg < 17.6) { fastTime += dtReal; slowTime = 0; }
  else { slowTime = 0; fastTime = 0; }
  if (slowTime > 1.2 && pixelRatio > 0.5) {
    if (pixelRatio < MAX_PR) upscaleLocked = true;
    pixelRatio = Math.max(0.5, pixelRatio * 0.82);
    slowTime = 0; frameAvg = 16.7;
    resize();
  } else if (fastTime > 20 && pixelRatio < MAX_PR && !upscaleLocked) {
    pixelRatio = Math.min(MAX_PR, pixelRatio * 1.15);
    fastTime = 0;
    resize();
  }
}

/* -------------------------------------------------------------------------- */
/*  Caméra cinématographique                                                   */
/* -------------------------------------------------------------------------- */

const BASE_H = 15, MAX_H = 64;
const cam = {
  x: 0, y: 6, halfH: BASE_H, viewH: BASE_H, halfW: BASE_H * 1.6, baseH: BASE_H, aspect: 1.6,
  roll: 0, punch: 0, punchV: 0, shake: 0,
};

function updateCamera(dt, snap) {
  const v = world.view;
  const aspect = window.innerWidth / window.innerHeight;
  const baseH = Math.max(BASE_H, 17 / aspect);          // en portrait, garder de la largeur
  cam.aspect = aspect;
  cam.baseH = baseH;

  // dézoom vertigineux : la vue contient toujours la vague et l'esprit
  const floor = -ampAt(v.x) * 0.75 - 2;
  const need = (v.y - floor) / 1.62 + 2;
  const targetH = clamp(Math.max(baseH + v.speed * 0.06, need), baseH, MAX_H);
  cam.halfH += (targetH - cam.halfH) * (snap ? 1 : damp(targetH > cam.halfH ? 3.2 : 1.3, dt));

  // coup de zoom élastique (plongeon parfait)
  if (snap) { cam.punch = 0; cam.punchV = 0; cam.shake = 0; }
  cam.punchV += (-130 * cam.punch - 15 * cam.punchV) * dt;
  cam.punch += cam.punchV * dt;
  cam.viewH = cam.halfH * (1 - 0.085 * cam.punch);
  cam.halfW = cam.viewH * aspect;

  const ty = Math.max(floor + cam.halfH, v.y - cam.halfH * 0.62);
  cam.y += (ty - cam.y) * (snap ? 1 : damp(5, dt));
  if (v.y - cam.y > cam.viewH * 0.88) cam.y = v.y - cam.viewH * 0.88;
  const tx = v.x + cam.halfW * 0.34;
  cam.x += (tx - cam.x) * (snap ? 1 : damp(6, dt));

  // roulis : la caméra s'incline dans les courbes verticales
  const rollT = clamp(v.angle * 0.11, -0.15, 0.15);
  cam.roll += (rollT - cam.roll) * (snap ? 1 : damp(2.6, dt));

  cam.shake *= Math.exp(-dt * 9);
  camera.left = -cam.halfW; camera.right = cam.halfW;
  camera.top = cam.viewH; camera.bottom = -cam.viewH;
  camera.position.x = (Math.random() - 0.5) * cam.shake;
  camera.position.y = (Math.random() - 0.5) * cam.shake;
  camera.rotation.z = cam.roll;
  camera.updateProjectionMatrix();
}

/* -------------------------------------------------------------------------- */
/*  Ondes de choc de pigments                                                  */
/* -------------------------------------------------------------------------- */

const SHOCK_LIFE = 1.3, SHOCK_SPEED = 30;
const SHOCK_GOLD = [1.0, 0.76, 0.30];
const shocks = [];
function addShock(x, y, color, power, delay = 0) {
  if (shocks.length >= 4) shocks.shift();
  shocks.push({ x, y, t: -delay, color, power });
}
function updateShocks(dt) {
  for (const s of shocks) s.t += dt;
  while (shocks.length && shocks[0].t > SHOCK_LIFE) shocks.shift();
  const us = postMat.uniforms.uShock.value, uc = postMat.uniforms.uShockCol.value;
  const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
  for (let i = 0; i < 4; i++) {
    const s = shocks[i];
    if (!s || s.t < 0) { us[i].set(0, 0, 0, 0); continue; }
    const rx = s.x - cam.x, ry = s.y - cam.y;
    const vx = rx * cr + ry * sr, vy = -rx * sr + ry * cr;
    const k = 1 - s.t / SHOCK_LIFE;
    us[i].set(0.5 + vx / (2 * cam.halfW), 0.5 + vy / (2 * cam.viewH), s.t * SHOCK_SPEED / (2 * cam.viewH), s.power * Math.pow(k, 1.5));
    uc[i].set(s.color[0], s.color[1], s.color[2]);
  }
}

/* -------------------------------------------------------------------------- */
/*  Interface : menu, affichage discret, cartel, fin de partie                 */
/* -------------------------------------------------------------------------- */

let state = 'titre';            // 'titre' | 'jeu' | 'fin'
const ui = {
  accueil: $('accueil'), hud: $('hud'), vies: $('vies'), ailes: $('ailes'), blanc: $('blanc'), blancM: $('blanc-m'),
  score: $('score'), distance: $('distance'), peinte: $('peinte'), peintePct: $('peinte-pct'),
  cartel: $('cartel'), fin: $('fin'), voile: $('voile'),
};
const shown = {};               // dernier état écrit dans le DOM (évite les écritures inutiles)

function buildHud() {
  ui.vies.innerHTML = Array.from({ length: world.maxLives }, () => '<i class="vie"></i>').join('');
  ui.ailes.innerHTML = '<i class="aile"></i>'.repeat(world.maxWings);
  for (const k in shown) delete shown[k];
}

function set(key, value, apply) {
  if (shown[key] === value) return;
  shown[key] = value;
  apply(value);
}

function updateHud() {
  set('lives', world.lives, (n) => [...ui.vies.children].forEach((el, i) => el.classList.toggle('pleine', i < n)));
  set('wings', world.wings, (n) => [...ui.ailes.children].forEach((el, i) => el.classList.toggle('pleine', i < n)));
  set('wingPart', world.wingLights, (n) => {
    [...ui.ailes.children].forEach((el, i) => el.style.setProperty('--p', i === world.wings ? Math.round(100 * n / world.wingCost) + '%' : '0%'));
  });
  set('score', Math.floor(world.score), (n) => { ui.score.firstChild.textContent = n.toLocaleString('fr-FR'); });
  set('distance', Math.floor(world.player.x), (n) => { ui.distance.textContent = `${n.toLocaleString('fr-FR')} m`; });
  set('blanc', Math.max(0, Math.round(world.player.x - world.blancX)), (d) => {
    ui.blancM.textContent = `${d} m`;
    ui.blanc.style.setProperty('--p', Math.min(100, Math.round(100 * d / world.blancMax)) + '%');
    ui.blanc.classList.toggle('proche', d < 60);
  });
  set('peinte', Math.floor(100 * world.progress), (p) => {
    ui.peinte.style.setProperty('--p', p + '%');
    ui.peinte.classList.toggle('achevee', p >= 100);
    ui.peintePct.textContent = `${p} %`;
  });
}

function pop(el) {
  el.classList.remove('pop');
  void el.offsetWidth;            // relance l'animation
  el.classList.add('pop');
}

let cartelTimer = 0;
function showCartel(i, titre, detail, ms = 5200) {
  ui.cartel.querySelector('.num').textContent = romain(i + 1);
  ui.cartel.querySelector('.titre').textContent = titre;
  ui.cartel.querySelector('.tech').textContent = detail;
  ui.cartel.classList.add('visible');
  clearTimeout(cartelTimer);
  cartelTimer = setTimeout(() => ui.cartel.classList.remove('visible'), ms);
}
function showToile(i) {
  const t = tableau(i);
  showCartel(i, t.titre, `d’après ${t.peintre} · ${t.technique}`);
}
const duree = (e) => `${Math.round(e.secs)} s · ${e.passages} passage${e.passages > 1 ? 's' : ''}`;

// Souvenirs du voyage : une vignette de chaque toile, prise à l'écran juste après le rendu
const galerie = [];             // par toile : { img, secs, passages } ; sans durée si elle est restée inachevée
const captures = [];            // vignettes à prendre : { index, at }
const vignette = document.createElement('canvas');
vignette.width = 384; vignette.height = 216;
function takeCaptures(now) {
  const w = canvas.width, h = canvas.height;
  const cw = Math.min(w, h * 16 / 9), ch = cw * 9 / 16;       // cadrage 16:9 centré
  vignette.getContext('2d').drawImage(canvas, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, vignette.width, vignette.height);
  const img = vignette.toDataURL('image/jpeg', 0.85);
  for (let i = captures.length - 1; i >= 0; i--) {
    if (now < captures[i].at) continue;
    (galerie[captures[i].index] ||= {}).img = img;
    captures.splice(i, 1);
  }
}

// Transition : un voile de toile vierge recouvre l'écran le temps de changer de scène
let veiling = false;
function withVeil(fn) {
  if (veiling) return;
  veiling = true;
  ui.voile.classList.add('on');
  setTimeout(() => {
    fn();
    shocks.length = 0;
    hurtFx = 0; flash = 0; aberrPulse = 0; hitStop = 0;
    updateCamera(0, true);
    ui.voile.classList.remove('on');
    veiling = false;
  }, 480);
}

function startGame(mode) {
  audio.start(tableau(0).music);
  withVeil(() => {
    world.autopilot = false;
    world.reset(mode);
    state = 'jeu';
    held.clear();
    galerie.length = 0;
    captures.length = 0;
    ui.accueil.classList.add('parti');
    ui.fin.classList.remove('visible');
    document.body.classList.add('en-jeu');
    ui.hud.className = 'visible ' + mode;
    buildHud();
    showToile(0);
  });
}

// Version de dev : reprendre après la mort, au même endroit, score et toile conservés
function continuer() {
  withVeil(() => {
    world.revive();
    state = 'jeu';
    held.clear();
    ui.fin.classList.remove('visible');
    document.body.classList.add('en-jeu');
    ui.hud.className = 'visible ' + world.mode;
    buildHud();
    showToile(world.tabIndex);
  });
}

function toMenu() {
  withVeil(() => {
    world.autopilot = true;
    world.reset('paisible');
    state = 'titre';
    held.clear();
    ui.accueil.classList.remove('parti');
    ui.fin.classList.remove('visible');
    ui.cartel.classList.remove('visible');
    ui.hud.className = '';
    document.body.classList.remove('en-jeu');
  });
}

const RECORD_KEY = 'atelier-onirique.record.peinture';
function readRecord() {
  try { return Number(localStorage.getItem(RECORD_KEY)) || 0; } catch { return 0; }
}
function gameOver(finale = false) {
  state = 'fin';
  held.clear();
  $('continuer').hidden = finale;
  $('fin-titre').textContent = finale ? 'Le voyage s’achève' : 'La toile s’efface';
  const score = Math.floor(world.score);
  const best = readRecord();
  if (score > best) { try { localStorage.setItem(RECORD_KEY, String(score)); } catch { /* stockage indisponible */ } }
  const n = world.stats.toiles;
  $('fin-dernier').textContent = finale ? 'votre exposition : douze toiles peintes'
    : `« ${tableau(world.tabIndex).titre} » ${world.done ? 'venait d’être achevée' : 'est restée inachevée'}`;
  $('fin-bilan').textContent = [
    `${n} toile${n > 1 ? 's' : ''} achevée${n > 1 ? 's' : ''}`,
    `${Math.floor(world.player.x).toLocaleString('fr-FR')} m`,
    `${world.stats.lights.toLocaleString('fr-FR')} lumières`,
    `${world.stats.perfects} plongeons parfaits (série de ${world.stats.bestChain})`,
  ].join(' · ');
  $('fin-score').textContent = score.toLocaleString('fr-FR');
  $('fin-record').textContent = score > best ? 'nouveau record' : `record : ${best.toLocaleString('fr-FR')}`;
  // le Blanc finit de balayer la toile, puis l'exposition apparaît sur la toile vierge
  setTimeout(() => {
    if (state !== 'fin') return;
    buildGalerie();
    ui.cartel.classList.remove('visible');
    ui.hud.className = '';
    ui.fin.classList.add('visible');
    document.body.classList.remove('en-jeu');
    $('repeindre').focus();
  }, finale ? 3200 : 1900);
}

// Le mur d'exposition : les douze toiles, peintes, inachevée ou jamais atteintes
function buildGalerie() {
  const mur = $('galerie');
  mur.textContent = '';
  for (let i = 0; i < TOILES; i++) {
    const g = galerie[i], t = tableau(i);
    const fig = document.createElement('figure');
    fig.className = !g ? 'vide' : g.secs === undefined ? 'inachevee' : '';
    if (g && g.img) {
      const img = document.createElement('img');
      img.src = g.img; img.alt = '';
      fig.append(img);
    } else {
      fig.append(document.createElement('span'));
    }
    const cap = document.createElement('figcaption');
    const num = document.createElement('b');
    num.textContent = romain(i + 1);
    cap.append(num, g ? ` ${t.titre}` : '');
    if (g) {
      const d = document.createElement('small');
      d.textContent = g.secs === undefined ? 'inachevée' : duree(g);
      cap.append(d);
    }
    fig.append(cap);
    mur.append(fig);
  }
}

$('paisible').addEventListener('click', () => { if (state === 'titre') startGame('paisible'); });
$('survie').addEventListener('click', () => { if (state === 'titre') startGame('survie'); });
$('continuer').addEventListener('click', () => { if (state === 'fin') continuer(); });
$('repeindre').addEventListener('click', () => { if (state === 'fin') startGame(world.mode); });
$('menu').addEventListener('click', () => { if (state === 'fin') toMenu(); });

/* -------------------------------------------------------------------------- */
/*  Entrées : maintenir pour plonger, relâcher pour s'envoler,                 */
/*  appui bref en vol (ou flèche haut / clic droit) pour un coup d'aile        */
/* -------------------------------------------------------------------------- */

const held = new Set();
let pressStart = 0;
function press(k) {
  if (state !== 'jeu') return;
  if (held.size === 0) { pressStart = performance.now(); world.press(); }
  held.add(k);
}
function release(k) {
  if (!held.delete(k) || held.size > 0) return;
  if (state === 'jeu') world.release((performance.now() - pressStart) / 1000); else world.inputHold = false;
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && state === 'jeu') { toMenu(); return; }
  if (state !== 'jeu' || e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); press('key'); }
  else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyZ') { e.preventDefault(); world.flap(); }
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') release('key'); });

// Mode dev (?dev) : flèches gauche / droite ou boutons pour passer d'un tableau à l'autre
if (new URLSearchParams(location.search).has('dev')) {
  const go = (d) => {
    if (state !== 'jeu') return;
    world.devToile(world.tabIndex + d);
    updateCamera(0, true);
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft') go(-1); else if (e.code === 'ArrowRight') go(1);
  });
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:50;display:flex;gap:8px;opacity:.6';
  for (const [txt, d] of [['‹ tableau', -1], ['tableau ›', 1]]) {
    const b = document.createElement('button');
    b.textContent = txt;
    b.style.cssText = 'font:12px sans-serif;padding:6px 10px;border-radius:6px;border:1px solid #fff8;background:#0006;color:#fff';
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', () => go(d));
    bar.appendChild(b);
  }
  document.body.appendChild(bar);
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (e.button === 2) { if (state === 'jeu') world.flap(); } else press('p' + e.pointerId);
});
window.addEventListener('pointerup', (e) => release('p' + e.pointerId));
window.addEventListener('pointercancel', (e) => release('p' + e.pointerId));
window.addEventListener('blur', () => { held.clear(); world.inputHold = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio.suspend(); else if (state !== 'titre') audio.resume();
});

/* -------------------------------------------------------------------------- */
/*  Boucle                                                                     */
/* -------------------------------------------------------------------------- */

let last = performance.now();
let hitStop = 0;        // gel dramatique (secondes réelles restantes)
let aberrPulse = 0;
let flash = 0;
let hurtFx = 0;

function handleEvents(events) {
  for (const e of events) {
    switch (e.type) {
      case 'takeoff': audio.takeoff(); break;
      case 'collect': audio.collect(e.kind); break;
      case 'land':
        if (e.perfect) {
          addShock(e.x, e.y, tableau(world.tabIndex).shock, 1);
          addShock(e.x, e.y, SHOCK_GOLD, 0.7, 0.14);
          hitStop = 0.1; cam.punchV += 9; cam.shake = 0.45; aberrPulse = 1; flash = 1;
          audio.perfect(e.chain);
        } else {
          cam.shake = Math.min(e.violent ? 0.7 : 0.3, e.impact * 0.014);
          audio.land(e.impact);
        }
        break;
      case 'hurt':
        hurtFx = 1; hitStop = 0.16; cam.shake = 1.1; aberrPulse = 1;
        audio.hurt();
        pop(ui.vies);
        break;
      case 'death':
        // les vignettes en attente sont prises tout de suite, avant que le Blanc ne recouvre l'écran ;
        // la toile en cours, si elle n'était pas achevée, est accrochée telle quelle
        for (const c of captures) c.at = 0;
        if (!galerie[world.tabIndex]) {
          galerie[world.tabIndex] = {};
          captures.push({ index: world.tabIndex, at: 0 });
        }
        audio.death(); gameOver();
        break;
      case 'acheve':
        addShock(world.view.x, world.view.y, tableau(e.index).shock, 1);
        addShock(world.view.x, world.view.y, SHOCK_GOLD, 0.7, 0.14);
        flash = 1; aberrPulse = 0.7; cam.punchV += 6;
        audio.acheve();
        if (state === 'jeu') {
          galerie[e.index] = { secs: e.secs, passages: e.passages };
          captures.push({ index: e.index, at: performance.now() + 1300 });   // le temps que la toile s'épanouisse
          showCartel(e.index, 'Toile achevée', duree(e), 3600);
          pop(ui.peinte);
        }
        break;
      case 'finale':
        if (state === 'jeu') { flash = 1; audio.finale(); gameOver(true); }
        else toMenu();                  // à l'accueil, la démonstration repart du premier tableau
        break;
      case 'life': audio.life(); pop(ui.vies); break;
      case 'wing': pop(ui.ailes); break;
      case 'flap': audio.flap(); cam.punchV += 3; break;
      case 'gate':
        if (state === 'jeu') showToile(e.index);
        flash = 0.8; aberrPulse = 0.6;
        audio.gate();
        break;
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dtReal = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (dtReal <= 0) return;
  adaptResolution(dtReal);

  // hit-stop : le temps se fige presque, puis reprend en douceur
  let timeScale = 1;
  if (hitStop > 0) {
    hitStop -= dtReal;
    timeScale = hitStop > 0.05 ? 0.04 : 0.04 + 0.96 * (1 - Math.max(hitStop, 0) / 0.05);
  }
  const dt = dtReal * timeScale;

  handleEvents(world.update(dt, cam));
  const v = world.view;
  const survie = world.mode === 'survie' && state !== 'titre';

  audio.update(dtReal, {
    altitude: v.y, speed: v.speed, vy: v.vy, ground: v.ground, hold: world.hold,
    music: tableau(world.tabIndex).music, voyage: Math.min(1, world.tabIndex / (TOILES - 1)), progress: world.progress, fever: world.fever,
    danger: survie && world.playing && world.lives === 1,
    blanc: survie && world.playing ? clamp(1 - (world.player.x - world.blancX) / 60, 0, 1) : 0,
    alive: world.alive,
  });

  updateCamera(dtReal, false);
  world.sync(cam, audio);
  updateShocks(dtReal);
  if (state === 'jeu') updateHud();

  aberrPulse *= Math.exp(-dtReal * 4.5);
  flash *= Math.exp(-dtReal * 7);
  hurtFx *= Math.exp(-dtReal * 2.2);
  const pu = postMat.uniforms;
  pu.uTime.value = now / 1000;
  pu.uAberr.value = 0.0016 + 0.0022 * clamp(v.speed / 60, 0, 1) + 0.002 * world.fever + 0.012 * aberrPulse;
  pu.uFlash.value = flash;
  pu.uHurt.value = hurtFx;
  pu.uDanger.value = survie && world.playing && world.lives === 1 ? 0.6 + 0.4 * Math.sin(now / 1000 * 4.2) : 0;
  pu.uBlanc.value.set(0.5 + (world.blancX - cam.x) / (2 * cam.halfW), survie || world.finished ? 1 : 0);
  bloom.strength = 0.6 + 0.3 * aberrPulse;

  if (captures.some((c) => now >= c.at)) {
    // vignette : un rendu de plus, cette image-ci seulement, sans le voile rouge des blessures
    const hurt = pu.uHurt.value, danger = pu.uDanger.value;
    pu.uHurt.value = 0; pu.uDanger.value = 0;
    composer.render();
    takeCaptures(now);
    pu.uHurt.value = hurt; pu.uDanger.value = danger;
  }
  composer.render();
}

updateCamera(0, true);
requestAnimationFrame(frame);
