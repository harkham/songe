// main.js — Rendu 3D, filtre de peinture, caméra de poursuite, commandes, interface et boucle.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { World, terrainY } from './world.js';
import { tableau, romain } from './tableaux.js';
import { AudioEngine } from './audio.js';
import { POST_VERT, POST_FRAG } from './shaders.js';
import { KUWAHARA_FRAG } from './shaders3d.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const $ = (id) => document.getElementById(id);

/* -------------------------------------------------------------------------- */
/*  Rendu                                                                      */
/* -------------------------------------------------------------------------- */

const canvas = $('toile');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.3, 2600);

const world = new World(scene);
const audio = new AudioEngine();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// la peinture : un filtre de Kuwahara unifie le rendu 3D en aplats aux contours nets
const kuwaMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.6 }, uMixK: { value: 0.62 } },
  vertexShader: POST_VERT, fragmentShader: KUWAHARA_FRAG,
});
composer.addPass(new ShaderPass(kuwaMat));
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
    uGrace: { value: 0 },
    uBlanc: { value: new THREE.Vector2(-1, 0) },
    uBlancNear: { value: 0 },
    uRush: { value: 0 },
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
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  postMat.uniforms.uRes.value.set(w * pixelRatio, h * pixelRatio);
  postMat.uniforms.uPixelRatio.value = pixelRatio;
  kuwaMat.uniforms.uTexel.value.set(1 / (w * pixelRatio), 1 / (h * pixelRatio));
  kuwaMat.uniforms.uRadius.value = 1.1 * pixelRatio * Math.max(1, h / 900);
  world.pointsMat.uniforms.uScale.value = h * pixelRatio * 0.9;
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
/*  Caméra de poursuite                                                        */
/* -------------------------------------------------------------------------- */

const cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fwd: new THREE.Vector3(0, 0, -1), roll: 0, punch: 0, punchV: 0, shake: 0, air: 0 };
const _look = new THREE.Vector3(), _tgt = new THREE.Vector3();

function updateCamera(dt, snap) {
  const p = world.rider;
  const sp = world.speed;
  const k = (r) => (snap ? 1 : damp(r, dt));

  // direction de marche, lissée : la caméra ne suit pas les vrilles, elle suit la trajectoire
  const h = Math.hypot(p.vx, p.vz);
  if (h > 3) {
    cam.fwd.x += (p.vx / h - cam.fwd.x) * k(p.ground || p.rail ? 4.5 : 1.6);
    cam.fwd.z += (p.vz / h - cam.fwd.z) * k(p.ground || p.rail ? 4.5 : 1.6);
    cam.fwd.y = 0;
    cam.fwd.normalize();
  }
  cam.air += ((p.ground || p.rail ? 0 : 1) - cam.air) * k(3);

  // recul et hauteur grandissent avec la vitesse ; en vol, la caméra prend du champ
  const dist = 5.4 + sp * 0.05 + cam.air * 2.2;
  const height = 2.3 + sp * 0.014 + cam.air * 1.2;
  _tgt.set(p.x - cam.fwd.x * dist, p.y + height, p.z - cam.fwd.z * dist);
  cam.pos.x += (_tgt.x - cam.pos.x) * k(7);
  cam.pos.z += (_tgt.z - cam.pos.z) * k(9);
  cam.pos.y += (_tgt.y - cam.pos.y) * k(5);
  const floor = terrainY(cam.pos.x, cam.pos.z) + 1.5;
  if (cam.pos.y < floor) cam.pos.y = floor;

  // on regarde loin devant, le long de la pente
  const ahead = 9 + sp * 0.16;
  const ax = p.x + cam.fwd.x * ahead, az = p.z + cam.fwd.z * ahead;
  _look.set(ax, Math.max(terrainY(ax, az) + 1.6, p.y - 2.0) * 0.55 + (p.y + 1.2) * 0.45, az);
  cam.look.x += (_look.x - cam.look.x) * k(8);
  cam.look.y += (_look.y - cam.look.y) * k(5);
  cam.look.z += (_look.z - cam.look.z) * k(10);

  // la caméra s'incline dans les courbes ; coup de zoom élastique sur les figures
  cam.roll += (-world.steer * 0.10 * Math.min(1, sp / 25) * (p.ground ? 1 : 0.3) - cam.roll) * k(3.5);
  if (snap) { cam.punch = 0; cam.punchV = 0; cam.shake = 0; }
  cam.punchV += (-130 * cam.punch - 15 * cam.punchV) * dt;
  cam.punch += cam.punchV * dt;
  cam.shake *= Math.exp(-dt * 9);
}

function applyCamera() {
  const O = world.origin;
  const sp = world.speed;
  camera.position.set(
    cam.pos.x - O.x + (Math.random() - 0.5) * cam.shake,
    cam.pos.y - O.y + (Math.random() - 0.5) * cam.shake,
    cam.pos.z - O.z,
  );
  camera.lookAt(cam.look.x - O.x, cam.look.y - O.y, cam.look.z - O.z);
  camera.rotateZ(cam.roll);
  // la vitesse élargit le champ : c'est elle qui donne le vertige
  camera.fov = 58 + 24 * smoothstep(14, 60, sp) + 8 * world.uniforms.uGrace.value - 6 * cam.punch;
  camera.updateProjectionMatrix();
}

/* -------------------------------------------------------------------------- */
/*  Ondes de choc de pigments (à l'écran)                                      */
/* -------------------------------------------------------------------------- */

const SHOCK_LIFE = 1.2;
const SHOCK_GOLD = [1.0, 0.76, 0.30];
const shocks = [];
const _proj = new THREE.Vector3();
function addShock(color, power, delay = 0) {
  if (shocks.length >= 4) shocks.shift();
  const p = world.rider;
  shocks.push({ x: p.x, y: p.y, z: p.z, t: -delay, color, power });
}
function updateShocks(dt) {
  for (const s of shocks) s.t += dt;
  while (shocks.length && shocks[0].t > SHOCK_LIFE) shocks.shift();
  const us = postMat.uniforms.uShock.value, uc = postMat.uniforms.uShockCol.value;
  const O = world.origin;
  for (let i = 0; i < 4; i++) {
    const s = shocks[i];
    if (!s || s.t < 0) { us[i].set(0, 0, 0, 0); continue; }
    _proj.set(s.x - O.x, s.y - O.y, s.z - O.z).project(camera);
    const k = 1 - s.t / SHOCK_LIFE;
    us[i].set(_proj.x * 0.5 + 0.5, _proj.y * 0.5 + 0.5, s.t * 0.75, _proj.z < 1 ? s.power * Math.pow(k, 1.5) : 0);
    uc[i].set(s.color[0], s.color[1], s.color[2]);
  }
}

/* -------------------------------------------------------------------------- */
/*  Interface : menu, affichage discret, cartel, fin de partie                 */
/* -------------------------------------------------------------------------- */

let state = 'titre';            // 'titre' | 'jeu' | 'fin'
const ui = {
  accueil: $('accueil'), hud: $('hud'), vies: $('vies'), sursis: $('sursis'), ailes: $('ailes'),
  score: $('score'), defis: $('defis'), grace: $('grace'), cartel: $('cartel'), fin: $('fin'), voile: $('voile'),
  figure: $('figure'), vitesse: $('vitesse'),
};
const DEFI_ICONS = { figures: 'i-spirale', lumieres: 'i-etoile', rails: 'i-ruban' };
const shown = {};               // dernier état écrit dans le DOM (évite les écritures inutiles)

function buildHud() {
  ui.vies.innerHTML = Array.from({ length: world.maxLives }, () => '<i class="vie"></i>').join('');
  ui.ailes.innerHTML = '<i class="aile"></i>'.repeat(3);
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
  set('wings', world.wings, (n) => [...ui.ailes.children].forEach((el, i) => el.classList.toggle('pleine', i < n)));
  set('wingPart', world.wingLights, (n) => {
    [...ui.ailes.children].forEach((el, i) => el.style.setProperty('--p', i === world.wings ? Math.round(100 * n / 6) + '%' : '0%'));
  });
  set('score', Math.floor(world.score), (n) => { ui.score.firstChild.textContent = n.toLocaleString('fr-FR'); });
  set('x2', world.grace > 0, (on) => ui.score.classList.toggle('double', on));
  const g = world.grace > 0 ? world.grace / 7 : world.graceMeter;
  set('grace', Math.round(g * 100), (p) => ui.grace.style.setProperty('--p', p + '%'));
  set('enGrace', world.grace > 0, (on) => ui.grace.classList.toggle('active', on));
  set('kmh', Math.round(world.speed * 3.6), (v) => { ui.vitesse.innerHTML = `${v}<small>km/h</small>`; });
  world.defis.forEach((d, i) => {
    const el = ui.defis.children[i];
    if (!el) return;
    set('defi' + i, d.done ? 100 : Math.round(100 * Math.min(1, d.val / d.goal)), (p) => {
      el.style.setProperty('--p', p + '%');
      el.classList.toggle('fait', p >= 100);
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
  ui.figure.innerHTML = sub ? `${title}<small>${sub}</small>` : title;
  ui.figure.classList.add('visible');
  clearTimeout(figureTimer);
  figureTimer = setTimeout(() => ui.figure.classList.remove('visible'), 1500);
}

let cartelTimer = 0;
function showCartel(i) {
  const t = tableau(i);
  ui.cartel.querySelector('.num').textContent = romain(i + 1);
  ui.cartel.querySelector('.titre').textContent = t.titre;
  ui.cartel.querySelector('.tech').textContent = `d’après ${t.peintre} · ${t.technique}`;
  ui.cartel.classList.add('visible');
  clearTimeout(cartelTimer);
  cartelTimer = setTimeout(() => ui.cartel.classList.remove('visible'), 5200);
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
    keys.clear();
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
    ui.figure.classList.remove('visible');
    document.body.classList.add('en-jeu');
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
    document.body.classList.remove('en-jeu');
  });
}

const RECORD_KEY = 'atelier-onirique.descente.record';
function readRecord() {
  try { return Number(localStorage.getItem(RECORD_KEY)) || 0; } catch { return 0; }
}
function gameOver(finale = false) {
  state = 'fin';
  $('fin-titre').textContent = finale ? 'Le voyage s’achève' : 'La toile s’efface';
  const score = Math.floor(world.score);
  const best = readRecord();
  if (score > best) { try { localStorage.setItem(RECORD_KEY, String(score)); } catch { /* stockage indisponible */ } }
  const n = world.tabIndex + 1;
  $('fin-toiles').textContent = `${n} toile${n > 1 ? 's' : ''}`;
  $('fin-dernier').textContent = finale ? 'toutes les toiles traversées' : `« ${tableau(world.tabIndex).titre} »`;
  $('fin-distance').textContent = `${Math.floor(world.s).toLocaleString('fr-FR')} m`;
  $('fin-lumieres').textContent = world.stats.lights.toLocaleString('fr-FR');
  $('fin-parfaits').textContent = `${world.stats.figures} · ${world.stats.rails} rail${world.stats.rails > 1 ? 's' : ''}`;
  $('fin-vitesse').textContent = `${Math.round(world.stats.maxSpeed * 3.6)} km/h`;
  $('fin-score').textContent = score.toLocaleString('fr-FR');
  $('fin-record').textContent = score > best ? 'nouveau record' : `record : ${best.toLocaleString('fr-FR')}`;
  // le Blanc finit d'avaler la toile, puis le bilan apparaît sur la toile vierge
  setTimeout(() => {
    if (state !== 'fin') return;
    ui.hud.className = '';
    ui.fin.classList.add('visible');
    document.body.classList.remove('en-jeu');
    $('repeindre').focus();
  }, finale ? 3400 : 2000);
}

$('paisible').addEventListener('click', () => { if (state === 'titre') startGame('paisible'); });
$('survie').addEventListener('click', () => { if (state === 'titre') startGame('survie'); });
$('repeindre').addEventListener('click', () => { if (state === 'fin') startGame(world.mode); });
$('menu').addEventListener('click', () => { if (state === 'fin') toMenu(); });

/* -------------------------------------------------------------------------- */
/*  Commandes : clavier (flèches ou ZQSD/WASD) et manette                      */
/* -------------------------------------------------------------------------- */

const keys = new Set();
const LEFT = ['ArrowLeft', 'KeyA'], RIGHT = ['ArrowRight', 'KeyD'], FWD = ['ArrowUp', 'KeyW'], BACK = ['ArrowDown', 'KeyS'];
const any = (list) => list.some((c) => keys.has(c));
let steer = 0, padJump = false;

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && state === 'jeu') { toMenu(); return; }
  if (state !== 'jeu') return;
  if (e.code === 'Space' || LEFT.includes(e.code) || RIGHT.includes(e.code) || FWD.includes(e.code) || BACK.includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') world.press();
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Space' && state === 'jeu') world.release();
});
window.addEventListener('blur', () => { keys.clear(); world.inputHold = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function readInput(dt) {
  if (state !== 'jeu') return;
  let sx = (any(RIGHT) ? 1 : 0) - (any(LEFT) ? 1 : 0);
  let py = (any(FWD) ? 1 : 0) - (any(BACK) ? 1 : 0);
  // manette : stick gauche pour diriger, bouton du bas pour sauter
  const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
  if (pad) {
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    if (Math.abs(ax) > 0.15) sx = clamp(sx + ax, -1, 1);
    if (Math.abs(ay) > 0.3) py = clamp(py - ay, -1, 1);
    const jump = !!(pad.buttons[0] && pad.buttons[0].pressed);
    if (jump && !padJump) world.press();
    if (!jump && padJump) world.release();
    padJump = jump;
  }
  // le clavier est tout-ou-rien : on l'arrondit pour une courbe progressive
  steer += (sx - steer) * damp(sx === 0 ? 14 : 9, dt);
  world.steer = Math.abs(steer) < 0.02 ? 0 : steer;
  world.pitchIn = py;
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

function handleEvents(events) {
  for (const e of events) {
    switch (e.type) {
      case 'takeoff': audio.takeoff(e.power * 1.6); break;
      case 'collect': audio.collect(e.kind); break;
      case 'trick':
        addShock(tableau(world.tabIndex).shock, 1);
        addShock(SHOCK_GOLD, 0.7, 0.12);
        hitStop = 0.09; cam.punchV += 8; cam.shake = 0.35; aberrPulse = 1; flash = 1;
        audio.perfect(e.chain);
        if (state === 'jeu') announce(e.name, `+ ${e.pts.toLocaleString('fr-FR')}${e.chain > 1 ? ` · série × ${Math.min(e.chain, 4)}` : ''}`);
        break;
      case 'land':
        if (!e.trick) { cam.shake = Math.min(0.5, e.impact * 0.03); audio.land(e.impact * 2.2); }
        break;
      case 'crash': audio.blot(); cam.shake = 1.0; aberrPulse = Math.max(aberrPulse, 0.7); break;
      case 'rail': audio.boost(); cam.punchV += 3; break;
      case 'hoop': audio.bump(4); aberrPulse = Math.max(aberrPulse, 0.5); cam.punchV += 4; if (state === 'jeu') announce('Anneau', '+ 200'); break;
      case 'railEnd':
        if (e.dist > 12 && state === 'jeu') announce(`Glisse ${Math.round(e.dist)} m`, `+ ${Math.round(e.dist * 8).toLocaleString('fr-FR')}`);
        break;
      case 'hurt':
        hurtFx = 1; hitStop = 0.16; cam.shake = 1.2; aberrPulse = 1;
        audio.hurt();
        pop(ui.vies);
        break;
      case 'death': audio.death(); gameOver(); break;
      case 'finale': audio.defiAll(); audio.gate(); flash = 1; if (state === 'jeu') gameOver(true); break;
      case 'life': audio.life(); pop(ui.vies); break;
      case 'wing': audio.wing(); pop(ui.ailes); break;
      case 'flap': audio.flap(); cam.punchV += 3; break;
      case 'grace':
        addShock(SHOCK_GOLD, 1);
        flash = 1; aberrPulse = 0.8; cam.punchV += 7;
        audio.grace(true);
        if (state === 'jeu') announce('État de grâce', 'score × 2');
        break;
      case 'graceEnd': audio.grace(false); break;
      case 'gate':
        if (state === 'jeu') { showCartel(e.index); buildHud(); }
        flash = 0.8; aberrPulse = 0.6;
        audio.gate();
        break;
      case 'defi': audio.defi(); if (ui.defis.children[e.index]) pop(ui.defis.children[e.index]); break;
      case 'defiAll': audio.defiAll(); pop(ui.ailes); break;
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

  readInput(dtReal);
  handleEvents(world.update(dt));
  const p = world.rider;
  const sp = world.speed;
  const survie = world.mode === 'survie' && state !== 'titre';
  const gap = world.s - world.blancS;

  audio.update(dtReal, {
    altitude: (p.y - terrainY(p.x, p.z)) * 5, speed: sp * 1.1, vy: p.vy, ground: p.ground || !!p.rail, hold: world.hold,
    music: tableau(world.tabIndex).music, fever: Math.max(world.fever, world.grace > 0 ? 1 : 0),
    danger: survie && world.alive && world.lives === 1,
    blanc: survie && world.alive ? clamp(1 - gap / 110, 0, 1) : 0,
  });

  updateCamera(dtReal, false);
  world.sync(cam.pos, audio);
  applyCamera();
  updateShocks(dtReal);
  if (state === 'jeu') updateHud();

  aberrPulse *= Math.exp(-dtReal * 4.5);
  flash *= Math.exp(-dtReal * 7);
  hurtFx *= Math.exp(-dtReal * 2.2);
  const pu = postMat.uniforms;
  pu.uTime.value = now / 1000;
  pu.uAberr.value = 0.0014 + 0.0030 * clamp(sp / 60, 0, 1) + 0.002 * world.fever + 0.012 * aberrPulse;
  pu.uFlash.value = flash;
  pu.uHurt.value = hurtFx;
  pu.uDanger.value = survie && world.alive && world.lives === 1 ? 0.6 + 0.4 * Math.sin(now / 1000 * 4.2) : 0;
  pu.uGrace.value = world.uniforms.uGrace.value;
  pu.uRush.value = smoothstep(26, 60, sp) + 0.5 * world.uniforms.uGrace.value;
  const whiteOut = world.finished || !world.alive ? 1 : survie ? clamp(1 - gap / 75, 0, 1) : 0;
  pu.uBlancNear.value += (whiteOut - pu.uBlancNear.value) * damp(world.finished ? 1.2 : 4, dtReal);
  bloom.strength = 0.55 + 0.3 * aberrPulse + 0.25 * world.uniforms.uGrace.value;

  composer.render();
}

updateCamera(0, true);
requestAnimationFrame(frame);
