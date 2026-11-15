// main.js — Rendu, post-traitement, caméra cinématographique, entrées et boucle de jeu.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { World, biomeAt, ampAt } from './world.js';
import { AudioEngine } from './audio.js';
import { POST_VERT, POST_FRAG } from './shaders.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

/* -------------------------------------------------------------------------- */
/*  Rendu                                                                      */
/* -------------------------------------------------------------------------- */

const canvas = document.getElementById('toile');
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
    if (fastTime === 0 && pixelRatio < MAX_PR) upscaleLocked = true;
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
  cam.punchV += (-130 * cam.punch - 15 * cam.punchV) * dt;
  cam.punch += cam.punchV * dt;
  cam.viewH = cam.halfH * (1 - 0.085 * cam.punch);
  cam.halfW = cam.viewH * aspect;

  let ty = Math.max(floor + cam.halfH, v.y - cam.halfH * 0.62);
  cam.y += (ty - cam.y) * (snap ? 1 : damp(5, dt));
  if (v.y - cam.y > cam.viewH * 0.88) cam.y = v.y - cam.viewH * 0.88;
  const tx = v.x + cam.halfW * 0.34;
  cam.x += (tx - cam.x) * (snap ? 1 : damp(6, dt));

  // roulis : la caméra s'incline dans les courbes verticales
  const rollT = clamp(v.angle * 0.11, -0.15, 0.15);
  cam.roll += (rollT - cam.roll) * (snap ? 1 : damp(2.6, dt));

  cam.shake *= Math.exp(-dt * 9);
  const sx = (Math.random() - 0.5) * cam.shake, sy = (Math.random() - 0.5) * cam.shake;

  camera.left = -cam.halfW; camera.right = cam.halfW;
  camera.top = cam.viewH; camera.bottom = -cam.viewH;
  camera.position.x = sx; camera.position.y = sy;
  camera.rotation.z = cam.roll;
  camera.updateProjectionMatrix();
}

/* -------------------------------------------------------------------------- */
/*  Ondes de choc de pigments                                                  */
/* -------------------------------------------------------------------------- */

const SHOCK_LIFE = 1.3, SHOCK_SPEED = 30;
// pigment dominant projeté par tableau, puis sa réplique dorée
const SHOCK_COLORS = [[1.0, 0.50, 0.66], [1.0, 0.82, 0.18], [0.97, 0.95, 0.88], [0.90, 0.20, 0.14]];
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
/*  Entrées : un seul bouton                                                   */
/* -------------------------------------------------------------------------- */

let entered = false;
const held = new Set();
const press = (k) => { if (entered) { held.add(k); world.inputHold = true; } };
const release = (k) => { held.delete(k); world.inputHold = held.size > 0; };

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  if (entered) e.preventDefault();
  if (!e.repeat) press('key');
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') release('key'); });
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); press('p' + e.pointerId); });
window.addEventListener('pointerup', (e) => release('p' + e.pointerId));
window.addEventListener('pointercancel', (e) => release('p' + e.pointerId));
window.addEventListener('blur', () => { held.clear(); world.inputHold = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

const accueil = document.getElementById('accueil');
document.getElementById('entrer').addEventListener('click', () => {
  if (entered) return;
  entered = true;
  world.autopilot = false;
  audio.start();
  accueil.classList.add('parti');
  document.body.classList.add('en-jeu');
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio.suspend(); else if (entered) audio.resume();
});

/* -------------------------------------------------------------------------- */
/*  Boucle                                                                     */
/* -------------------------------------------------------------------------- */

let last = performance.now();
let hitStop = 0;        // gel dramatique (secondes réelles restantes)
let aberrPulse = 0;
let flash = 0;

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

  const events = world.update(dt, cam);
  const v = world.view;
  for (const e of events) {
    if (e.type === 'takeoff') {
      audio.takeoff(e.power);
    } else if (e.type === 'collect') {
      audio.collect(e.kind);
    } else if (e.type === 'land') {
      if (e.perfect) {
        const bi = biomeAt(e.x);
        addShock(e.x, e.y, SHOCK_COLORS[bi.mix > 0.5 ? bi.b : bi.a], 1);
        addShock(e.x, e.y, SHOCK_GOLD, 0.7, 0.14);
        hitStop = 0.1;
        cam.punchV += 9;
        cam.shake = 0.45;
        aberrPulse = 1;
        flash = 1;
        audio.perfect(e.chain);
      } else {
        cam.shake = Math.min(0.3, e.impact * 0.012);
        audio.land(e.impact);
      }
    }
  }

  const bi = biomeAt(v.x);
  audio.update(dtReal, {
    altitude: v.y, speed: v.speed, vy: v.vy, ground: v.ground, hold: world.hold,
    style: bi.mix > 0.5 ? bi.b : bi.a, fever: world.fever,
  });

  updateCamera(dtReal, false);
  world.sync(cam, audio);
  updateShocks(dtReal);

  aberrPulse *= Math.exp(-dtReal * 4.5);
  flash *= Math.exp(-dtReal * 7);
  const pu = postMat.uniforms;
  pu.uTime.value = now / 1000;
  pu.uAberr.value = 0.0016 + 0.0022 * clamp(v.speed / 60, 0, 1) + 0.002 * world.fever + 0.012 * aberrPulse;
  pu.uFlash.value = flash;
  bloom.strength = 0.6 + 0.3 * aberrPulse + 0.1 * world.radiance;

  composer.render();
}

updateCamera(0, true);
requestAnimationFrame(frame);
