// lutherie.js — Les instruments de l'atelier. Aucun fichier son : chaque note est calculée par un
// modèle de l'instrument (corde pincée de Karplus-Strong étendue, lames et tines par synthèse
// modale, piano électrique par modulation de fréquence, peaux et balais par bruit filtré), puis
// gardée en mémoire par le moteur. Tout est en JavaScript pur : ces fonctions tournent aussi bien
// dans le navigateur que dans Node, où elles sont vérifiées.

export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Générateur pseudo-aléatoire reproductible : une même note sonne toujours de la même façon
export function alea(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* -------------------------------------------------------------------------- */
/*  Outils : filtres en place, enveloppes                                      */
/* -------------------------------------------------------------------------- */

// Filtre biquadratique (formules de Robert Bristow-Johnson), appliqué en place
export function biquad(x, sr, type, f, q, gainDb = 0) {
  const w = TAU * clamp(f, 10, sr * 0.45) / sr, cs = Math.cos(w), sn = Math.sin(w);
  const alpha = sn / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
  else if (type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
  else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
  else { // 'peaking'
    b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

function passeBas1(x, sr, f) {
  const k = 1 - Math.exp(-TAU * f / sr);
  let y = 0;
  for (let i = 0; i < x.length; i++) { y += (x[i] - y) * k; x[i] = y; }
  return x;
}

function normaliser(x, crete = 0.9) {
  let m = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) m = a; }
  if (m > 0) { const k = crete / m; for (let i = 0; i < x.length; i++) x[i] *= k; }
  return x;
}

function fondu(x, sr, sec = 0.03) {
  const n = Math.min(x.length, (sr * sec) | 0);
  for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
  return x;
}

// Table de sinus : bien plus rapide que Math.sin dans les boucles d'échantillons
const SIN_N = 4096;
const SIN = new Float32Array(SIN_N + 1);
for (let i = 0; i <= SIN_N; i++) SIN[i] = Math.sin(TAU * i / SIN_N);
function sin1(ph) {           // sinus d'une phase exprimée en tours
  ph -= Math.floor(ph);
  const x = ph * SIN_N, j = x | 0;
  return SIN[j] + (SIN[j + 1] - SIN[j]) * (x - j);
}

// Durée de résonance (temps pour perdre 60 dB) selon la hauteur : les graves chantent plus longtemps
const tenue = (o, f0) => clamp(o.t60 * Math.pow(o.fref / f0, o.pente), o.t60min ?? 0.25, o.t60max ?? 8);

/* -------------------------------------------------------------------------- */
/*  Corde pincée : Karplus-Strong étendu                                       */
/* -------------------------------------------------------------------------- */

// Une ligne à retard de la longueur d'une période, rebouclée à travers un filtre passe-bas (les
// harmoniques aiguës s'éteignent les premières, comme sur une vraie corde) et un passe-tout qui
// accorde la corde au centième près. La corde est lancée par une période en forme de corde tirée
// par un doigt : un triangle dont le sommet est le point de pincement. La caisse de l'instrument
// (ses résonances, sa douceur dans l'aigu) est appliquée à cette seule période et non à la note
// entière : le résultat est le même, pour une fraction du calcul.
function corde(sr, f0, o, rand, pos) {
  const P = sr / f0, w0 = TAU * f0 / sr;
  const t60 = tenue(o, f0);
  // filtre de boucle : un pôle p et un gain rho tels que la fondamentale dure t60 et que la
  // région de fa (≈ 3 kHz) dure t60 * o.aigu
  const fa = clamp(Math.max(o.fa ?? 3000, 2.5 * f0), 0, sr * 0.42), wa = TAU * fa / sr;
  const mag = (p, w) => (1 - p) / Math.sqrt(1 - 2 * p * Math.cos(w) + p * p);
  const g0 = Math.pow(10, -3 / (f0 * t60)), g1 = Math.pow(10, -3 / (f0 * t60 * o.aigu));
  let lo = 0, hi = 0.995;
  for (let k = 0; k < 40; k++) {
    const p = (lo + hi) / 2;
    if (mag(p, wa) / mag(p, w0) > g1 / g0) lo = p; else hi = p;
  }
  const p = (lo + hi) / 2;
  const rho = Math.min(0.99999, g0 / mag(p, w0));
  // accord : retard entier + passe-tout fractionnaire, en comptant le retard du passe-bas
  const tlp = Math.atan2(p * Math.sin(w0), 1 - p * Math.cos(w0)) / w0;
  const N = Math.floor(P - tlp - 0.3), d = P - tlp - N, C = (1 - d) / (1 + d);

  // excitation : la période initiale, suivie de la queue des filtres de caisse
  const L = N + 4096, exc = new Float32Array(L);
  const apex = clamp(Math.round(pos * N), 1, N - 1);
  const haut = (N - apex) / N, bas = -apex / N;           // créneau de moyenne nulle (attaque à l'ongle)
  if (o.marteau) {
    // corde frappée : le marteau feutré donne une impulsion ronde, plus large dans le grave ; un
    // second choc, plus bref, donne un peu de netteté. L'onde repart du point de frappe dans les
    // deux sens : sa réflexion revient en opposition (c'est ce qui creuse certains harmoniques).
    const w = Math.max(4, Math.round(sr * o.marteau * Math.pow(261.6 / f0, 0.35)));
    const w2 = Math.max(2, Math.round(w / 4));
    for (let i = 0; i < w && i < L; i++) exc[i] = 0.5 - 0.5 * Math.cos(TAU * i / w);
    for (let i = 0; i < w2 && i < L; i++) exc[i] += o.eclat * (0.5 - 0.5 * Math.cos(TAU * i / w2));
    for (let i = L - 1; i >= apex; i--) exc[i] -= exc[i - apex];
  } else {
    let moy = 0;
    for (let i = 0; i < N; i++) {
      const tri = i < apex ? i / apex : (N - i) / (N - apex);
      exc[i] = (1 - o.ongle) * (tri - 0.5) + o.ongle * (i < apex ? haut : bas) + o.bruit * (rand() * 2 - 1);
      moy += exc[i];
    }
    moy /= N;
    for (let i = 0; i < N; i++) exc[i] -= moy;
    passeBas1(exc, sr, o.durete);
    passeBas1(exc, sr, o.durete);
  }
  for (const [f, q, db] of o.caisse ?? []) biquad(exc, sr, 'peaking', f, q, db);
  if (o.coupe) biquad(exc, sr, 'lowpass', o.coupe, 0.6);
  biquad(exc, sr, 'highpass', 30, 0.7);

  const n = Math.ceil(sr * Math.min(o.long ?? 5, t60 * 1.15 + 0.2));
  const out = new Float32Array(n), line = new Float32Array(N);
  let idx = 0, lp = 0, x1 = 0, y1 = 0;
  for (let i = 0; i < n; i++) {
    const x = line[idx];
    lp = x + p * (lp - x);
    const a = C * lp + x1 - C * y1;
    x1 = lp; y1 = a;
    const y = (i < L ? exc[i] : 0) + rho * a;
    line[idx] = y;
    out[i] = y;
    if (++idx === N) idx = 0;
  }
  return out;
}

// Glissement de hauteur (l'ongle du koto tend la corde, puis la relâche) : le début de la note est
// relu à une vitesse variable. `pli` : [[seconde, centièmes de demi-ton], ...], qui finit à zéro.
function plier(x, sr, pli) {
  const out = new Float32Array(x.length);
  const fin = Math.min(out.length, (pli[pli.length - 1][0] * sr) | 0);
  let pos = 0, k = 0;
  for (let i = 0; i < fin; i++) {
    const t = i / sr;
    while (k < pli.length - 2 && t > pli[k + 1][0]) k++;
    const [t0, c0] = pli[k], [t1, c1] = pli[k + 1];
    const c = c0 + (c1 - c0) * clamp((t - t0) / (t1 - t0), 0, 1);
    const j = pos | 0, f = pos - j;
    out[i] = x[j] + (x[j + 1] - x[j]) * f;
    pos += Math.pow(2, c / 1200);
  }
  // au-delà, la vitesse est exactement 1 : simple décalage
  const j0 = pos | 0, f = pos - j0;
  for (let i = fin, j = j0; i < out.length && j + 1 < x.length; i++, j++) out[i] = x[j] + (x[j + 1] - x[j]) * f;
  return out;
}

function pincee(sr, f0, o, rand) {
  let out = corde(sr, f0, o, rand, o.pos);
  if (o.double) {
    // seconde corde à peine désaccordée : le son s'élargit et bat doucement
    const b = corde(sr, f0 * Math.pow(2, o.double / 1200), o, rand, o.pos * 1.3);
    for (let i = 0; i < out.length && i < b.length; i++) out[i] = out[i] * 0.72 + b[i] * 0.42;
  }
  if (o.choeur) {
    // piano : trois cordes par note, jamais tout à fait à l'unisson ; leur battement fait vivre la tenue
    for (const [cents, gain] of o.choeur) {
      const b = corde(sr, f0 * Math.pow(2, cents / 1200), o, rand, o.pos);
      for (let i = 0; i < out.length && i < b.length; i++) out[i] += b[i] * gain;
    }
  }
  if (o.pli) out = plier(out, sr, o.pli);
  if (o.coup) choc(out, sr, rand, o.coup, o.coupF ?? 180);      // la table d'harmonie reçoit le choc du doigt
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Lames, tines, cloches de bois : synthèse modale                            */
/* -------------------------------------------------------------------------- */

// Une sinusoïde amortie (résonateur à deux pôles), ajoutée à `out` : la brique des lames et du piano
function resonateur(out, sr, f, amp, t60) {
  const w = TAU * f / sr, r = Math.pow(10, -3 / (t60 * sr));
  const a1 = 2 * r * Math.cos(w), a2 = -r * r, L = Math.min(out.length, Math.ceil(sr * t60 * 1.3));
  let y2 = 0, y1 = amp * r * Math.sin(w);
  if (L > 1) out[1] += y1;
  for (let i = 2; i < L; i++) {
    const y = a1 * y1 + a2 * y2;
    y2 = y1; y1 = y;
    out[i] += y;
  }
}

// Bref bruit sourd ajouté au début d'une note : le doigt sur la table, le feutre du marteau
function choc(out, sr, rand, part, f) {
  const m = Math.min(out.length, (sr * 0.09) | 0), c = new Float32Array(m);
  for (let i = 0; i < m; i++) c[i] = (rand() * 2 - 1) * Math.exp(-i / (sr * 0.018));
  biquad(c, sr, 'lowpass', f, 0.8);
  let e = 0;
  for (let i = 0; i < Math.min(out.length, 4096); i++) e = Math.max(e, Math.abs(out[i]));
  normaliser(c, e * part);
  for (let i = 0; i < m; i++) out[i] += c[i];
}

// Chaque mode de vibration est une sinusoïde amortie, avec sa propre
// durée. Les rapports de fréquence font le caractère : 1-4-10 pour une lame accordée de marimba,
// 1-5,8-9,3 pour la tine d'une kalimba. Un bref bruit filtré figure la mailloche ou le pouce.
function lames(sr, f0, o, rand) {
  const t60 = tenue(o, f0);
  const n = Math.ceil(sr * Math.min(o.long ?? 6, t60 * 1.1 + 0.15));
  const out = new Float32Array(n);
  for (const [ratio, amp, part] of o.modes) {
    if (f0 * ratio < sr * 0.45) resonateur(out, sr, f0 * ratio, amp, t60 * part);
  }
  // attaque adoucie : deux millièmes de seconde, ou davantage pour un toucher feutré
  const na = (sr * (o.attaque ?? 0.002)) | 0;
  for (let i = 0; i < na; i++) out[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / na);
  if (o.trem) {
    // vibraphone : les disques tournants font respirer le son
    const [hz, prof] = o.trem;
    for (let i = 0; i < n; i++) out[i] *= 1 - prof * (0.5 - 0.5 * sin1(0.25 + hz * i / sr));
  }
  if (o.clic) {
    const [amp, f, q, ms] = o.clic;
    const m = Math.min(n, (sr * ms * 0.004) | 0);
    const c = new Float32Array(m);
    for (let i = 0; i < m; i++) c[i] = (rand() * 2 - 1) * Math.exp(-i / (sr * ms * 0.001));
    biquad(c, sr, 'bandpass', Math.min(f, f0 * 6), q);
    normaliser(c, amp);
    for (let i = 0; i < m; i++) out[i] += c[i];
  }
  if (o.coupe) biquad(out, sr, 'lowpass', o.coupe, 0.6);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Piano : synthèse additive                                                  */
/* -------------------------------------------------------------------------- */

// La note est la somme de ses partiels, chacun avec sa force et sa durée. Ce qui fait un piano et
// non une harpe : les partiels ne sont pas des multiples exacts de la fondamentale (la corde d'acier
// est raide, ils sont un peu trop hauts, de plus en plus) ; chaque note a plusieurs cordes jamais
// tout à fait à l'unisson, dont le battement prolonge la tenue ; le marteau feutré arrondit
// l'attaque et y laisse un bruit sourd.
function additif(sr, f0, o, rand) {
  const midi = 69 + 12 * Math.log2(f0 / 440);
  const B = Math.max(0.0002, o.raideur * Math.pow(2, (midi - 57) / 14));
  const t60 = tenue(o, f0);
  const out = new Float32Array(Math.ceil(sr * Math.min(o.long ?? 6, t60 * 1.1 + 0.2)));
  const utiles = o.partiels * Math.pow(261.6 / f0, 0.3);     // moins de partiels dans l'aigu
  for (let k = 1; k <= 32; k++) {
    const f = k * f0 * Math.sqrt(1 + B * k * k);
    if (f > sr * 0.45) break;
    // le point de frappe du marteau creuse certains partiels (un sur huit environ)
    const amp = Math.pow(k, -o.spectre) * Math.exp(-(k - 1) / utiles) * (0.35 + 0.65 * Math.abs(Math.sin(k * Math.PI * o.pos)));
    if (amp < 2e-4) break;
    const tk = t60 / (1 + o.amorti * Math.pow(k - 1, 1.3));
    resonateur(out, sr, f, amp, tk);
    resonateur(out, sr, f * Math.pow(2, o.unisson * (rand() * 2 - 1) / 1200), amp * 0.45, tk * 1.5);
  }
  const na = (sr * o.attaque) | 0;
  for (let i = 0; i < na; i++) out[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / na);
  if (o.coup) choc(out, sr, rand, o.coup, o.coupF ?? 400);
  for (const [f, q, db] of o.caisse ?? []) biquad(out, sr, 'peaking', f, q, db);
  if (o.coupe) biquad(out, sr, 'lowpass', o.coupe, 0.6);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Piano électrique : modulation de fréquence                                 */
/* -------------------------------------------------------------------------- */

// Deux paires porteuse/modulante : le corps de la note (rapport 1:1, dont l'indice retombe vite :
// l'attaque « aboie » puis s'arrondit) et la tine (modulante très aiguë, qui ne dure qu'un instant)
function pianoElectrique(sr, f0, o) {
  const t60 = tenue(o, f0);
  const n = Math.ceil(sr * Math.min(o.long ?? 6, t60 + 0.2));
  const out = new Float32Array(n);
  const ka = Math.pow(10, -3 / (t60 * sr)), ki = Math.exp(-1 / (o.ti * sr)), kt = Math.exp(-1 / (0.07 * sr));
  const rt = f0 * 14 < sr * 0.4 ? 14 : f0 * 7 < sr * 0.4 ? 7 : 0;
  let amp = 1, ind = 1, tin = 1, ph = 0;
  const dph = f0 / sr, na = (sr * 0.004) | 0;
  for (let i = 0; i < n; i++) {
    const idx = o.indice * (0.22 + 0.78 * ind);
    let y = sin1(ph + idx * sin1(ph) / TAU);
    if (rt) y += o.tine * tin * sin1(ph + 1.6 * sin1(ph * rt) / TAU);
    out[i] = y * amp * (i < na ? i / na : 1);
    ph += dph; amp *= ka; ind *= ki; tin *= kt;
  }
  if (o.coupe) biquad(out, sr, 'lowpass', o.coupe, 0.6);
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Percussions de l'atelier                                                   */
/* -------------------------------------------------------------------------- */

// Peau frappée à la main : une sinusoïde qui descend vite, deux modes de membrane, le bruit de la paume
function peau(sr, o, rand) {
  const n = (sr * o.long) | 0, out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = o.f1 + (o.f0 - o.f1) * Math.exp(-t / o.chute);
    ph += f / sr;
    out[i] = (sin1(ph) + 0.28 * sin1(ph * 1.59) * Math.exp(-t / (o.tau * 0.5)) + 0.12 * sin1(ph * 2.14) * Math.exp(-t / (o.tau * 0.3)))
      * Math.exp(-t / o.tau) * Math.min(1, i / (sr * 0.0015));
  }
  if (o.paume) {
    const m = Math.min(n, (sr * 0.05) | 0), c = new Float32Array(m);
    for (let i = 0; i < m; i++) c[i] = (rand() * 2 - 1) * Math.exp(-i / (sr * 0.008));
    biquad(c, sr, 'bandpass', o.paumeF ?? 700, 0.8);
    normaliser(c, o.paume);
    for (let i = 0; i < m; i++) out[i] += c[i];
  }
  return out;
}

// Balai ou pinceau : un souffle de bruit filtré qui enfle puis retombe
function souffle(sr, o, rand) {
  const n = (sr * o.long) | 0, out = new Float32Array(n);
  const na = Math.max(1, (sr * o.att) | 0);
  for (let i = 0; i < n; i++) {
    const env = i < na ? i / na : Math.exp(-(i - na) / (sr * o.tau));
    out[i] = (rand() * 2 - 1) * env;
  }
  biquad(out, sr, 'bandpass', o.f, o.q);
  if (o.haut) biquad(out, sr, 'highpass', o.haut, 0.7);
  return out;
}

// Caisse claire feutrée : un souffle court et le « toc » de la peau, comme sur un vieux disque
function caisse(sr, rand) {
  const out = souffle(sr, { long: 0.22, att: 0.001, tau: 0.05, f: 1700, q: 0.8, haut: 500 }, rand);
  const peauF = peau(sr, { long: 0.22, f0: 230, f1: 175, chute: 0.02, tau: 0.045 }, rand);
  normaliser(out, 1); normaliser(peauF, 0.6);
  for (let i = 0; i < out.length && i < peauF.length; i++) out[i] += peauF[i];
  return biquad(out, sr, 'lowpass', 5000, 0.6);
}

// Goutte d'eau ou de peinture : la bulle qui se referme fait monter la note en un éclair
function goutte(sr, f0) {
  const n = (sr * 0.22) | 0, out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    ph += f0 * (1 + 0.75 * (1 - Math.exp(-t / 0.014))) / sr;
    out[i] = sin1(ph) * Math.exp(-t / 0.036) * Math.min(1, i / (sr * 0.001));
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Les instruments                                                            */
/* -------------------------------------------------------------------------- */

// `demi` : l'instrument est sombre, on le calcule à demi-fréquence d'échantillonnage (deux fois
// moins de calcul et de mémoire, sans rien perdre d'audible)
export const INSTRUMENTS = {
  // --- cordes pincées
  harpe: {
    type: 'corde', t60: 4.6, fref: 220, pente: 0.5, t60min: 1.3, t60max: 7, aigu: 0.3,
    pos: 0.36, ongle: 0.12, bruit: 0.03, durete: 3800, caisse: [[240, 0.8, 2.5], [520, 1.0, 1.5]], coupe: 7000, double: 2.5,
  },
  guitare: {
    type: 'corde', t60: 2.8, fref: 220, pente: 0.45, t60min: 0.9, t60max: 4.5, aigu: 0.2,
    pos: 0.17, ongle: 0.28, bruit: 0.06, durete: 3400, caisse: [[105, 1.4, 4], [215, 1.2, 3], [420, 1.0, 1.5]],
    coup: 0.1, coupe: 6000,
  },
  koto: {
    type: 'corde', t60: 2.4, fref: 220, pente: 0.4, t60min: 0.9, t60max: 4, aigu: 0.42,
    pos: 0.085, ongle: 0.7, bruit: 0.1, durete: 6000, caisse: [[330, 2, 3], [860, 1.5, 3.5], [2300, 1.2, 2]],
    coupe: 8000, pli: [[0, 20], [0.07, 0]],
  },
  pizz: {
    type: 'corde', t60: 0.75, fref: 220, pente: 0.55, t60min: 0.3, t60max: 1.5, aigu: 0.3,
    pos: 0.22, ongle: 0.18, bruit: 0.08, durete: 2600, caisse: [[280, 1.5, 4], [470, 2, 3], [900, 1.2, 2]],
    coup: 0.08, coupe: 4500, demi: true,
  },
  contrebasse: {
    type: 'corde', t60: 1.7, fref: 110, pente: 0.35, t60min: 0.8, t60max: 2.6, aigu: 0.14, fa: 1500,
    pos: 0.28, ongle: 0.08, bruit: 0.05, durete: 1200, caisse: [[95, 1.2, 3.5], [185, 1.2, 3]],
    coup: 0.22, coupF: 140, coupe: 2400, demi: true,
  },
  // piano feutré : cordes frappées par un marteau doux, trois cordes par note
  piano: {
    type: 'corde', t60: 7.5, fref: 220, pente: 0.6, t60min: 2.2, t60max: 9, long: 6, aigu: 0.22,
    pos: 0.12, marteau: 0.0009, eclat: 0.5, choeur: [[1.3, 0.8], [-1.7, 0.7]],
    caisse: [[115, 1, 2], [250, 1, 2.5], [470, 1.2, 1.5]], coup: 0.1, coupF: 320, coupe: 6500, demi: true,
  },
  // piano par synthèse additive : partiels légèrement trop hauts, deux cordes par partiel, marteau feutré
  pianoA: {
    type: 'additif', t60: 6.5, fref: 261.6, pente: 0.75, t60min: 1.6, t60max: 10, long: 6,
    raideur: 0.00035, partiels: 7, spectre: 1.2, pos: 0.125, amorti: 0.05, unisson: 1.4, attaque: 0.005,
    coup: 0.1, coupF: 420, caisse: [[115, 1, 2], [250, 1, 2]], coupe: 6500, demi: true,
  },
  // clavier doux : presque une sinusoïde, attaque ronde, aucune corde
  clavier: {
    type: 'lames', t60: 3.2, fref: 440, pente: 0.45, t60min: 1.4, t60max: 5, attaque: 0.008,
    modes: [[1, 1, 1], [2, 0.28, 0.6], [3, 0.1, 0.4], [4, 0.04, 0.25], [5, 0.015, 0.2]], coupe: 5000, demi: true,
  },
  // verre : une note qui naît doucement et flotte longtemps
  verre: {
    type: 'lames', t60: 3.8, fref: 440, pente: 0.4, t60min: 2, t60max: 5.5, attaque: 0.045,
    modes: [[1, 1, 1], [2, 0.12, 0.5], [3, 0.03, 0.3]], coupe: 4500, demi: true,
  },
  // basse ronde : presque une sinusoïde, attaque douce, note courte
  basseDouce: {
    type: 'lames', t60: 1.0, fref: 110, pente: 0.3, t60min: 0.6, t60max: 1.6, attaque: 0.006,
    modes: [[1, 1, 1], [2, 0.3, 0.5], [3, 0.08, 0.3]], coupe: 1800, demi: true,
  },
  // --- lames et tines
  kalimba: {
    type: 'lames', t60: 2.4, fref: 440, pente: 0.4, t60min: 0.9, t60max: 3.5,
    modes: [[1, 1, 1], [2, 0.07, 0.5], [3, 0.03, 0.3], [5.8, 0.2, 0.07], [9.3, 0.05, 0.03]],
    clic: [0.12, 2800, 1.2, 7], coupe: 7000,
  },
  marimba: {
    type: 'lames', t60: 1.1, fref: 220, pente: 0.6, t60min: 0.3, t60max: 1.8,
    modes: [[1, 1, 1], [4, 0.22, 0.3], [9.6, 0.06, 0.1]],
    clic: [0.22, 900, 0.9, 5], coupe: 5000, demi: true,
  },
  vibraphone: {
    type: 'lames', t60: 5.5, fref: 220, pente: 0.45, t60min: 2, t60max: 7, long: 5,
    modes: [[1, 1, 1], [4, 0.2, 0.35], [9.8, 0.05, 0.1]],
    trem: [4.3, 0.2], clic: [0.08, 1800, 1, 4], coupe: 6000,
  },
  celesta: {
    type: 'lames', t60: 1.6, fref: 440, pente: 0.5, t60min: 0.6, t60max: 2.4,
    modes: [[1, 1, 1], [2, 0.3, 0.7], [3, 0.1, 0.45], [4.07, 0.05, 0.25]],
    clic: [0.06, 3500, 1, 3], coupe: 6500,
  },
  handpan: {
    type: 'lames', t60: 2.8, fref: 220, pente: 0.4, t60min: 1.2, t60max: 4,
    modes: [[1, 1, 1], [1.004, 0.35, 1], [2, 0.45, 0.8], [3, 0.22, 0.55], [4.05, 0.04, 0.2]],
    clic: [0.28, 600, 0.8, 9], coupe: 5000, demi: true,
  },
  // --- piano électrique
  rhodesDoux: { type: 'fm', t60: 5, fref: 220, pente: 0.45, t60min: 1.6, t60max: 6.5, long: 5, indice: 0.6, ti: 0.4, tine: 0.05, coupe: 4500, demi: true },
  rhodes: { type: 'fm', t60: 5, fref: 220, pente: 0.45, t60min: 1.6, t60max: 6.5, long: 5, indice: 1.25, ti: 0.3, tine: 0.13, coupe: 5000, demi: true },
};

// Percussions : pas de hauteur de note, un simple nom
export const PERCUSSIONS = {
  kick: (sr, r) => peau(sr, { long: 0.45, f0: 115, f1: 47, chute: 0.04, tau: 0.15, paume: 0.12, paumeF: 250 }, r),
  caisse: (sr, r) => caisse(sr, r),
  charley: (sr, r) => souffle(sr, { long: 0.07, att: 0.001, tau: 0.014, f: 5500, q: 1.2, haut: 3500 }, r),
  tambour: (sr, r) => peau(sr, { long: 0.6, f0: 150, f1: 66, chute: 0.03, tau: 0.15, paume: 0.22, paumeF: 500 }, r),
  tambourin: (sr, r) => peau(sr, { long: 0.35, f0: 330, f1: 205, chute: 0.02, tau: 0.075, paume: 0.3, paumeF: 1200 }, r),
  coeur: (sr, r) => peau(sr, { long: 0.5, f0: 82, f1: 46, chute: 0.035, tau: 0.13 }, r),
  balai: (sr, r) => souffle(sr, { long: 0.42, att: 0.05, tau: 0.09, f: 1700, q: 0.7, haut: 500 }, r),
  tape: (sr, r) => souffle(sr, { long: 0.12, att: 0.001, tau: 0.022, f: 2100, q: 0.9, haut: 700 }, r),
  graines: (sr, r) => souffle(sr, { long: 0.1, att: 0.004, tau: 0.018, f: 3400, q: 1.2, haut: 1800 }, r),
  bois: (sr, r) => lames(sr, 640, { t60: 0.085, fref: 640, pente: 0, modes: [[1, 1, 1], [2.71, 0.45, 0.6], [5.2, 0.18, 0.35]], clic: [0.25, 1800, 1, 2] }, r),
  cadre: (sr, r) => lames(sr, 196, { t60: 0.22, fref: 196, pente: 0, modes: [[1, 1, 1], [2.3, 0.5, 0.6], [4.4, 0.25, 0.3]], clic: [0.4, 500, 0.8, 6] }, r),
};

// Rend une note. Renvoie { data, sr } : les échantillons (mono) et leur fréquence d'échantillonnage.
export function rendre(nom, midi, srMoteur) {
  const o = INSTRUMENTS[nom];
  const sr = o.demi ? srMoteur / 2 : srMoteur;
  const f0 = mtof(midi), rand = alea(midi * 7919 + nom.length * 104729);
  const data = o.type === 'corde' ? pincee(sr, f0, o, rand) : o.type === 'lames' ? lames(sr, f0, o, rand)
    : o.type === 'additif' ? additif(sr, f0, o, rand) : pianoElectrique(sr, f0, o);
  return { data: fondu(normaliser(data), sr), sr };
}

export function rendrePercussion(nom, srMoteur) {
  return { data: fondu(normaliser(PERCUSSIONS[nom](srMoteur, alea(nom.length * 9973 + 17))), srMoteur, 0.01), sr: srMoteur };
}

export function rendreGoutte(midi, srMoteur) {
  return { data: normaliser(goutte(srMoteur, mtof(midi))), sr: srMoteur };
}

/* -------------------------------------------------------------------------- */
/*  Bruits et salles                                                           */
/* -------------------------------------------------------------------------- */

// Bruit blanc, ou brun (plus de grave que d'aigu : eau, vent lointain, tonnerre)
export function bruit(n, sorte, rand) {
  const out = new Float32Array(n);
  let b = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    if (sorte === 'brun') { b = (b + 0.02 * w) / 1.02; out[i] = b * 3.5; } else out[i] = w;
  }
  return out;
}

// Réponse impulsionnelle d'une salle : premières réflexions éparses, puis une queue de bruit dont
// le grave, le médium et l'aigu s'éteignent chacun à leur rythme (l'aigu d'abord : la salle est
// tendue de toile). Deux canaux indépendants pour la largeur.
export function salle(sr, o, seed = 1) {
  const n = (sr * o.long) | 0, pre = (sr * (o.pre ?? 0.012)) | 0;
  const canaux = [];
  for (let ch = 0; ch < 2; ch++) {
    const rand = alea(seed * 31 + ch * 977);
    const blanc = bruit(n, 'blanc', rand);
    const grave = passeBas1(Float32Array.from(blanc), sr, 350);
    const bas = passeBas1(Float32Array.from(blanc), sr, o.fAigu ?? 2600);
    const ir = new Float32Array(n);
    const [tg, tm, ta] = o.t60;
    const kg = Math.pow(10, -3 / (tg * sr)), km = Math.pow(10, -3 / (tm * sr)), ka = Math.pow(10, -3 / (ta * sr));
    let eg = 1, em = 1, ea = 1;
    const montee = (sr * (o.montee ?? 0.03)) | 0;
    for (let i = pre; i < n; i++) {
      const k = i - pre;
      const g = grave[k], m = bas[k] - g, a = blanc[k] - bas[k];
      ir[i] = (g * eg * 1.4 + m * em + a * ea * (o.brillance ?? 0.5)) * Math.min(1, k / montee);
      eg *= kg; em *= km; ea *= ka;
    }
    // premières réflexions : quelques échos très courts, différents à gauche et à droite
    for (let k = 0; k < (o.reflexions ?? 7); k++) {
      const t = pre + (((0.004 + 0.05 * rand()) * sr) | 0);
      if (t < n) ir[t] += (rand() < 0.5 ? -1 : 1) * (0.5 - 0.3 * k / 7);
    }
    fondu(ir, sr, 0.15);
    canaux.push(ir);
  }
  // énergie normalisée : toutes les salles rendent le même volume
  let e = 0;
  for (const c of canaux) for (let i = 0; i < c.length; i++) e += c[i] * c[i];
  const k = 1 / Math.sqrt(e / 2);
  for (const c of canaux) for (let i = 0; i < c.length; i++) c[i] *= k;
  return canaux;
}
