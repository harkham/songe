// main.js — Rendu, post-traitement, caméra, pinceau (souris), interface et boucle de jeu.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { World, BOTTOM, TOP, INK, RED, BLUE, INK_MAX } from './world.js';
import { tableau, romain } from './tableaux.js';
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
renderer.setClearColor(0x1a120c, 1);

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
camera.position.z = 10;

const world = new World(scene);
const audio = new AudioEngine();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.6, 0.99);
composer.addPass(bloom);
const postMat = new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uPixelRatio: { value: 1 },
    uTime: { value: 0 },
    uAberr: { value: 0.0008 },
    uFlash: { value: 0 },
    uHurt: { value: 0 },
    uDanger: { value: 0 },
    uGrace: { value: 0 },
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
/*  Caméra                                                                     */
/* -------------------------------------------------------------------------- */

const BASE_H = 17, MAX_H = 24;
const MID = (BOTTOM + TOP) / 2, SPAN = TOP - BOTTOM;
const cam = { x: 0, y: 6, halfH: BASE_H, viewH: BASE_H, halfW: BASE_H * 1.6, baseH: BASE_H, aspect: 1.6, punch: 0, punchV: 0, shake: 0 };
const endPan = { t: 0, x0: 0, x1: 0 };

function updateCamera(dt, snap) {
  const v = world.view;
  const aspect = window.innerWidth / window.innerHeight;
  const baseH = Math.max(BASE_H, 22 / aspect);            // en portrait, garder de la largeur pour peindre
  cam.aspect = aspect;
  cam.baseH = baseH;
  const k = (r) => (snap ? 1 : damp(r, dt));

  if (world.endView) {
    // contemplation : la caméra recule jusqu'à voir toute la hauteur du rouleau, puis le parcourt
    endPan.t += dt;
    cam.halfH += (SPAN / 2 + 4 - cam.halfH) * k(1.2);
    cam.viewH = cam.halfH;
    cam.halfW = cam.viewH * aspect;
    const span = Math.max(0, endPan.x1 - endPan.x0 - cam.halfW * 1.2);
    const u = 0.5 - 0.5 * Math.cos(Math.min(endPan.t / Math.max(8, span / 26), 1e9) * Math.PI);
    cam.x += (endPan.x1 - cam.halfW * 0.6 - span * (1 - u) - cam.x) * k(1.5);
    cam.y += (MID - cam.y) * k(1.5);
  } else {
    // en jeu : l'esprit reste à gauche, pour laisser du papier où peindre devant lui
    const targetH = clamp(baseH + v.speed * 0.06, baseH, MAX_H);
    cam.halfH += (targetH - cam.halfH) * k(targetH > cam.halfH ? 2.4 : 1.1);
    if (snap) { cam.punch = 0; cam.punchV = 0; cam.shake = 0; }
    cam.punchV += (-130 * cam.punch - 15 * cam.punchV) * dt;
    cam.punch += cam.punchV * dt;
    cam.viewH = cam.halfH * (1 - 0.06 * cam.punch);
    cam.halfW = cam.viewH * aspect;
    cam.x += (v.x + cam.halfW * 0.26 - cam.x) * k(7);
    const lo = BOTTOM + cam.viewH - 4, hi = TOP - cam.viewH + 4;
    const ty = lo < hi ? clamp(v.y + 1.5, lo, hi) : MID;
    cam.y += (ty - cam.y) * k(4.5);
  }

  cam.shake *= Math.exp(-dt * 9);
  camera.left = -cam.halfW; camera.right = cam.halfW;
  camera.top = cam.viewH; camera.bottom = -cam.viewH;
  camera.position.x = (Math.random() - 0.5) * cam.shake;
  camera.position.y = (Math.random() - 0.5) * cam.shake;
  camera.updateProjectionMatrix();
}

/* -------------------------------------------------------------------------- */
/*  Ondes de choc de pigments                                                  */
/* -------------------------------------------------------------------------- */

const SHOCK_LIFE = 1.1, SHOCK_SPEED = 26;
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
  for (let i = 0; i < 4; i++) {
    const s = shocks[i];
    if (!s || s.t < 0) { us[i].set(0, 0, 0, 0); continue; }
    const k = 1 - s.t / SHOCK_LIFE;
    us[i].set(0.5 + (s.x - cam.x) / (2 * cam.halfW), 0.5 + (s.y - cam.y) / (2 * cam.viewH), s.t * SHOCK_SPEED / (2 * cam.viewH), s.power * Math.pow(k, 1.5));
    uc[i].set(s.color[0], s.color[1], s.color[2]);
  }
}

/* -------------------------------------------------------------------------- */
/*  Interface                                                                  */
/* -------------------------------------------------------------------------- */

let state = 'titre';            // 'titre' | 'jeu' | 'fin'
const ui = {
  accueil: $('accueil'), hud: $('hud'), vies: $('vies'), sursis: $('sursis'),
  score: $('score'), defis: $('defis'), grace: $('grace'), cartel: $('cartel'), fin: $('fin'), voile: $('voile'),
  figure: $('figure'), encres: $('encres'), pots: [...document.querySelectorAll('.pot')], pinceau: $('pinceau'), notes: $('notes'),
};
const DEFI_ICONS = { receptions: 'i-goutte', lumieres: 'i-etoile', economie: 'i-pinceau' };
const shown = {};               // dernier état écrit dans le DOM (évite les écritures inutiles)

function buildHud() {
  ui.vies.innerHTML = Array.from({ length: world.maxLives }, () => '<i class="vie"></i>').join('');
  ui.defis.innerHTML = world.defis.map((d) =>
    `<span class="defi"><svg viewBox="0 0 24 24"><use href="#${DEFI_ICONS[d.type]}"/></svg></span>`).join('');
  for (const k in shown) delete shown[k];
}

function set(key, value, apply) {
  if (shown[key] === value) return;
  shown[key] = value;
  apply(value);
}

function updateHud() {
  set('lives', world.lives, (n) => [...ui.vies.children].forEach((el, i) => el.classList.toggle('pleine', i < n)));
  set('sursis', Math.round(100 * world.lifeLights / world.lifeGoal), (p) => ui.sursis.style.setProperty('--p', p + '%'));
  set('score', Math.floor(world.score), (n) => { ui.score.firstChild.textContent = n.toLocaleString('fr-FR'); });
  set('x2', world.grace > 0, (on) => ui.score.classList.toggle('double', on));
  const g = world.grace > 0 ? world.grace / 6.5 : world.graceMeter;
  set('grace', Math.round(g * 100), (p) => ui.grace.style.setProperty('--p', p + '%'));
  set('enGrace', world.grace > 0, (on) => { ui.grace.classList.toggle('active', on); ui.encres.classList.toggle('or', on); ui.pinceau.classList.toggle('or', on); });
  for (let i = 0; i < 3; i++) {
    set('ink' + i, Math.round(100 * world.ink[i] / INK_MAX[i]), (p) => {
      ui.pots[i].style.setProperty('--p', p + '%');
      ui.pots[i].classList.toggle('vide', p < 4);
    });
  }
  set('sel', world.inkSel, (s) => {
    ui.pots.forEach((el, i) => el.classList.toggle('active', i === s));
    ui.pinceau.dataset.encre = s;
  });
  world.defis.forEach((d, i) => {
    const el = ui.defis.children[i];
    if (!el) return;
    set('defi' + i, d.done ? 100 : Math.round(100 * Math.min(1, d.val / d.goal)), (p) => {
      el.style.setProperty('--p', p + '%');
      el.classList.toggle('fait', d.done);
    });
  });
}

function pop(el) {
  el.classList.remove('pop');
  void el.offsetWidth;            // relance l'animation
  el.classList.add('pop');
}

let figureTimer = 0;
function announce(title, sub) {
  if (state !== 'jeu') return;
  ui.figure.innerHTML = sub ? `${title}<small>${sub}</small>` : title;
  ui.figure.classList.add('visible');
  clearTimeout(figureTimer);
  figureTimer = setTimeout(() => ui.figure.classList.remove('visible'), 1300);
}

let cartelTimer = 0;
function showCartel(i) {
  const t = tableau(i);
  ui.cartel.querySelector('.num').textContent = romain(i + 1);
  ui.cartel.querySelector('.titre').textContent = t.titre;
  ui.cartel.querySelector('.tech').textContent = `d’après ${t.peintre} · ${t.technique}`;
  ui.cartel.classList.add('visible');
  clearTimeout(cartelTimer);
  cartelTimer = setTimeout(() => ui.cartel.classList.remove('visible'), 4600);
}

// Notes de marge : de petites annotations au crayon, posées sur le rouleau
const noteEls = new Map();
function updateNotes() {
  const W = window.innerWidth, H = window.innerHeight;
  const live = new Set();
  if (state === 'jeu') {
    for (const n of world.notes) {
      const sx = (0.5 + (n.x - cam.x) / (2 * cam.halfW)) * W, sy = (0.5 - (n.y - cam.y) / (2 * cam.viewH)) * H;
      if (sx < -340 || sx > W + 40) continue;
      live.add(n.key);
      let el = noteEls.get(n.key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'note';
        el.textContent = n.text;
        ui.notes.appendChild(el);
        noteEls.set(n.key, el);
      }
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    }
  }
  for (const [key, el] of noteEls) if (!live.has(key)) { el.remove(); noteEls.delete(key); }
}

// Transition : un voile de papier recouvre l'écran le temps de changer de scène
let veiling = false;
function withVeil(fn) {
  if (veiling) return;
  veiling = true;
  ui.voile.classList.add('on');
  setTimeout(() => {
    fn();
    shocks.length = 0;
    hurtFx = 0; flash = 0; aberrPulse = 0; hitStop = 0;
    pointer.down = false;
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
    ui.accueil.classList.add('parti');
    ui.fin.classList.remove('visible');
    document.body.className = 'en-jeu';
    ui.hud.className = 'visible ' + mode;
    buildHud();
    showCartel(0);
  });
}

function toMenu() {
  withVeil(() => {
    world.autopilot = true;
    world.reset('paisible');
    state = 'titre';
    ui.accueil.classList.remove('parti');
    ui.fin.classList.remove('visible');
    ui.cartel.classList.remove('visible');
    ui.figure.classList.remove('visible');
    ui.hud.className = '';
    document.body.className = '';
  });
}

const RECORD_KEY = 'atelier-onirique.trait.record';
function readRecord() {
  try { return Number(localStorage.getItem(RECORD_KEY)) || 0; } catch { return 0; }
}

// Fin de partie : on ne perd pas sa peinture, on la contemple. Le rouleau peint se déroule.
function endRun(finale) {
  state = 'fin';
  pointer.down = false;
  const score = Math.floor(world.score);
  const best = readRecord();
  if (score > best) { try { localStorage.setItem(RECORD_KEY, String(score)); } catch { /* stockage indisponible */ } }
  const n = world.tabIndex + 1, s = world.stats;
  $('fin-titre').textContent = finale ? 'Le rouleau est achevé' : 'Ton rouleau';
  $('fin-dernier').textContent = finale ? 'douze toiles traversées' : `l’esprit s’est éteint devant « ${tableau(world.tabIndex).titre} »`;
  $('fin-score').textContent = score.toLocaleString('fr-FR');
  $('fin-record').textContent = score > best ? 'nouveau record' : `record : ${best.toLocaleString('fr-FR')}`;
  $('fin-toiles').textContent = `${n} toile${n > 1 ? 's' : ''}`;
  $('fin-traits').textContent = `${s.strokes} trait${s.strokes > 1 ? 's' : ''} · ${Math.round(s.ink)} m d’encre`;
  $('fin-receptions').textContent = `${s.receptions} (série de ${s.bestChain})`;
  $('fin-lumieres').textContent = `${s.lights} · ${s.lassos} lasso${s.lassos > 1 ? 's' : ''}`;
  setTimeout(() => {
    if (state !== 'fin') return;
    world.endView = true;
    endPan.t = 0;
    endPan.x1 = world.lastX + 30;
    endPan.x0 = Math.max(-30, world.lastX - 700);
    ui.hud.className = '';
    ui.cartel.classList.remove('visible');
    ui.fin.classList.add('visible');
    document.body.className = '';
  }, finale ? 600 : 1500);
}

function saveImage() {
  composer.render();
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'atelier-onirique-rouleau.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png');
}

$('paisible').addEventListener('click', () => { if (state === 'titre') startGame('paisible'); });
$('survie').addEventListener('click', () => { if (state === 'titre') startGame('survie'); });
$('repeindre').addEventListener('click', () => { if (state === 'fin') startGame(world.mode); });
$('garder').addEventListener('click', saveImage);
$('menu').addEventListener('click', () => { if (state === 'fin') toMenu(); });

/* -------------------------------------------------------------------------- */
/*  Le pinceau : la souris trace, le clic droit (ou 1 · 2 · 3) change d'encre   */
/* -------------------------------------------------------------------------- */

const pointer = { x: innerWidth * 0.6, y: innerHeight * 0.5, down: false, lastMove: 0 };
const cycleInk = (dir) => { if (state === 'jeu') world.selectInk((world.inkSel + dir + 3) % 3); };

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  pointer.x = e.clientX; pointer.y = e.clientY;
  if (state !== 'jeu') return;
  if (e.button === 2) { cycleInk(1); return; }
  if (e.button === 0) { pointer.down = true; canvas.setPointerCapture(e.pointerId); }
});
window.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });
window.addEventListener('pointerup', (e) => { if (e.button === 0) pointer.down = false; });
window.addEventListener('pointercancel', () => { pointer.down = false; });
window.addEventListener('blur', () => { pointer.down = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('wheel', (e) => { cycleInk(e.deltaY > 0 ? 1 : -1); }, { passive: true });
window.addEventListener('keydown', (e) => {
  if (state !== 'jeu') return;
  if (e.code === 'Escape') { toMenu(); return; }
  if (e.repeat) return;
  if (e.code === 'Digit1' || e.code === 'Numpad1') world.selectInk(INK);
  else if (e.code === 'Digit2' || e.code === 'Numpad2') world.selectInk(RED);
  else if (e.code === 'Digit3' || e.code === 'Numpad3') world.selectInk(BLUE);
  else if (e.code === 'Tab' || e.code === 'Space') { e.preventDefault(); cycleInk(1); }
});
ui.pots.forEach((el, i) => el.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (state === 'jeu') world.selectInk(i); }));

function readPointer() {
  const W = window.innerWidth, H = window.innerHeight;
  const c = world.cursor;
  c.lx = (pointer.x / W * 2 - 1) * cam.halfW;
  c.ly = (1 - pointer.y / H * 2) * cam.viewH;
  c.x = cam.x + c.lx; c.y = cam.y + c.ly;
  c.down = pointer.down && state === 'jeu';
  ui.pinceau.style.transform = `translate(${pointer.x}px, ${pointer.y}px)`;
  ui.pinceau.classList.toggle('trace', !!world.cur);
}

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
let drawSound = 0;
const INK_NAMES = ['Encre', 'Vermillon', 'Outremer'];

function handleEvents(events) {
  for (const e of events) {
    switch (e.type) {
      case 'takeoff': audio.takeoff(e.power); break;
      case 'collect': audio.collect(e.kind); break;
      case 'land':
        if (e.perfect) {
          addShock(e.x, e.y, tableau(world.tabIndex).shock, 0.8);
          addShock(e.x, e.y, SHOCK_GOLD, 0.55, 0.12);
          hitStop = 0.07; cam.punchV += 7; cam.shake = 0.3; aberrPulse = 0.8; flash = 0.7;
          audio.perfect(e.chain);
          announce('Réception parfaite', e.chain > 1 ? `série × ${e.chain}` : '');
        } else {
          cam.shake = Math.min(0.5, e.impact * 0.014);
          audio.land(e.impact);
        }
        break;
      case 'bonk': cam.shake = Math.min(0.6, e.impact * 0.02); audio.land(e.impact * 1.5); break;
      case 'bounce': audio.pad(); cam.punchV += 3; break;
      case 'pigment': audio.wing(); pop(ui.pots[e.ink]); break;
      case 'ink': audio.wing(); pop(ui.pots[e.ink]); announce(INK_NAMES[e.ink]); break;
      case 'dry': pop(ui.pots[world.inkSel]); audio.land(8); break;
      case 'lasso': audio.defi(); aberrPulse = Math.max(aberrPulse, 0.4); announce('Lasso', `${e.n} cueilli${e.n > 1 ? 's' : ''}`); break;
      case 'rescue': audio.whoosh(); cam.shake = 0.5; break;
      case 'hurt':
        hurtFx = 1; hitStop = 0.14; cam.shake = 1.0; aberrPulse = 1;
        audio.hurt();
        pop(ui.vies);
        break;
      case 'death': audio.death(); endRun(false); break;
      case 'finale': audio.defiAll(); audio.gate(); flash = 1; if (state === 'jeu') endRun(true); break;
      case 'life': audio.life(); pop(ui.vies); break;
      case 'grace':
        addShock(world.view.x, world.view.y, SHOCK_GOLD, 1);
        flash = 1; aberrPulse = 0.8; cam.punchV += 6;
        audio.grace(true);
        announce('Inspiration', 'l’encre est d’or, et elle ne compte plus');
        break;
      case 'graceEnd': audio.grace(false); break;
      case 'gate':
        if (state === 'jeu') { showCartel(e.index); buildHud(); }
        flash = 0.7; aberrPulse = 0.5;
        audio.gate();
        break;
      case 'bump': audio.bump(e.note); cam.shake = 0.25; break;
      case 'boost': audio.boost(); cam.punchV += 4; break;
      case 'swirl':
      case 'shaft': audio.whoosh(); break;
      case 'blotPop': audio.blot(); cam.shake = 0.35; break;
      case 'defi': audio.defi(); if (ui.defis.children[e.index]) pop(ui.defis.children[e.index]); break;
      case 'defiAll': audio.defiAll(); break;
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
    timeScale = hitStop > 0.05 ? 0.05 : 0.05 + 0.95 * (1 - Math.max(hitStop, 0) / 0.05);
  }
  const dt = dtReal * timeScale;

  readPointer();
  handleEvents(world.update(dt, cam));
  const v = world.view, p = world.rider;
  const survie = world.mode === 'survie' && state === 'jeu';

  // le geste s'entend : plus le pinceau court, plus il frotte
  const c = world.cursor;
  drawSound += ((world.cur && !world.autopilot ? clamp(Math.hypot(c.lx - (c.qlx ?? c.lx), c.ly - (c.qly ?? c.ly)) / Math.max(dtReal, 1e-3) / 40, 0.15, 1) : 0) - drawSound) * 0.25;
  c.qlx = c.lx; c.qly = c.ly;
  audio.update(dtReal, {
    altitude: (v.y - BOTTOM) * 1.3, speed: v.speed, vy: p.vy, ground: v.on, hold: false, draw: drawSound,
    music: tableau(world.tabIndex).music, fever: Math.max(world.fever, world.grace > 0 ? 1 : 0),
    danger: survie && world.alive && world.lives === 1,
    blanc: survie && world.alive ? clamp(1 - (p.x - world.blancX) / 45, 0, 1) : 0,
  });

  updateCamera(dtReal, false);
  world.sync(cam, audio);
  updateShocks(dtReal);
  if (state === 'jeu') updateHud();
  updateNotes();

  aberrPulse *= Math.exp(-dtReal * 4.5);
  flash *= Math.exp(-dtReal * 7);
  hurtFx *= Math.exp(-dtReal * 2.2);
  const pu = postMat.uniforms;
  pu.uTime.value = now / 1000;
  pu.uAberr.value = 0.0006 + 0.009 * aberrPulse;
  pu.uFlash.value = flash;
  pu.uHurt.value = hurtFx;
  pu.uDanger.value = survie && world.alive && world.lives === 1 ? 0.6 + 0.4 * Math.sin(now / 1000 * 4.2) : 0;
  pu.uGrace.value = world.uniforms.uGrace.value * 0.6;
  bloom.strength = 0.45 + 0.25 * aberrPulse + 0.2 * world.uniforms.uGrace.value;

  composer.render();
}

updateCamera(0, true);
requestAnimationFrame(frame);
