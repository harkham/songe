// tableaux.js — Le voyage : une suite d'hommages à des peintres, traversés sans jamais revenir
// en arrière. Chaque tableau définit son décor (style de shader), sa houle, ses pigments,
// son atmosphère et sa couleur harmonique. Au-delà des toiles composées à la main, des
// « drippings » uniques sont engendrés à l'infini à partir de leur numéro.

export const TABLEAU_LEN = 1800;      // longueur de descente d'un tableau, en mètres
export const TABLEAU_COUNT = 12;      // le voyage a une fin : onze hommages composés, puis un dripping

// Règles de jeu (champ « regles ») : chaque peintre change la façon de jouer.
//   pad       : fleurs-trampolines posées sur la vague
//   bumper    : formes flottantes sur lesquelles on rebondit (up : toujours vers le haut)
//   swirl     : tourbillons qui aspirent puis projettent
//   shaft     : colonnes d'air ascendant
//   boost     : flèches qui relancent dans leur direction
//   blot      : taches d'encre à éviter
//   catapulte : les crêtes projettent plus haut

// Identifiants de style, partagés avec les shaders
export const STYLE = {
  MONET: 0, VAN_GOGH: 1, HOKUSAI: 2, KANDINSKY: 3,
  KLIMT: 4, SEURAT: 5, MUNCH: 6, TURNER: 7, MATISSE: 8, KLEE: 9, KORIN: 10, POLLOCK: 11,
};

const POLLEN = { rate: 5, kind: 0, colors: null, vx: [-3, -1], vy: [-0.5, 0.7], grav: -0.2, drag: 0.2, size: [0.08, 0.18], life: [2.5, 5], alpha: 0.5 };

const COMPOSES = [
  {
    titre: 'Jardin d’eau', peintre: 'Claude Monet', technique: 'huile sur toile', style: STYLE.MONET,
    brume: [0.93, 0.80, 0.74], arbres: { forme: 'boule', tronc: [0.35, 0.28, 0.30], teintes: [[0.38, 0.62, 0.52], [0.62, 0.72, 0.50], [0.70, 0.62, 0.84]] },
    regles: [{ t: 'pad', skin: 0 }],
    waves: [2.1, 2.3, 0.9, 0.22],
    palette: [[1.0, 0.86, 0.70], [0.72, 0.86, 0.84], [0.80, 0.70, 0.92], [1.0, 0.70, 0.78]],
    shock: [1.0, 0.50, 0.66],
    ambient: POLLEN,
    music: { // ré majeur, lumineux
      chords: [[50, 57, 61, 64, 66], [55, 59, 62, 66, 69], [47, 54, 57, 62, 66], [45, 52, 57, 61, 66]],
      scale: [74, 76, 78, 81, 83, 86, 88, 90, 93, 95], density: 0.16,
    },
  },
  {
    titre: 'Sous-bois d’or', peintre: 'Gustav Klimt', technique: 'huile et feuille d’or', style: STYLE.KLIMT,
    brume: [1.0, 0.82, 0.48], arbres: { forme: 'bouleau', tronc: [0.94, 0.90, 0.80], teintes: [[0.86, 0.25, 0.10], [0.96, 0.52, 0.10], [1.0, 0.78, 0.18]] },
    regles: [{ t: 'bumper', skin: 1 }],
    waves: [2.3, 2.4, 1.1, 0.25],
    palette: [[0.86, 0.25, 0.10], [0.96, 0.52, 0.10], [1.0, 0.78, 0.18], [0.58, 0.20, 0.10]],
    shock: [1.0, 0.72, 0.18],
    // feuilles mortes qui tombent en tournoyant
    ambient: { rate: 10, kind: 0, colors: null, vx: [-4, -0.5], vy: [-3.5, -1.2], grav: 1.2, drag: 0.5, size: [0.16, 0.32], life: [3, 5.5], alpha: 0.9 },
    music: { // sol majeur, boisé
      chords: [[43, 50, 59, 62, 64], [48, 55, 60, 64, 67], [45, 52, 57, 60, 64], [50, 57, 60, 66, 69]],
      scale: [67, 69, 71, 74, 76, 79, 81, 83, 86, 88], density: 0.22,
    },
  },
  {
    titre: 'Nuit tourbillonnante', peintre: 'Vincent van Gogh', technique: 'huile en empâtements', style: STYLE.VAN_GOGH,
    brume: [0.12, 0.24, 0.48], arbres: { forme: 'cypres', tronc: [0.05, 0.08, 0.10], teintes: [[0.05, 0.13, 0.12], [0.08, 0.20, 0.16], [0.04, 0.10, 0.16]] },
    regles: [{ t: 'swirl' }],
    waves: [2.5, 2.6, 1.3, 0.28],
    palette: [[1.0, 0.80, 0.16], [0.20, 0.42, 0.80], [0.85, 0.90, 0.70], [0.10, 0.25, 0.55]],
    shock: [1.0, 0.82, 0.18],
    ambient: POLLEN,
    music: { // si mineur, nocturne
      chords: [[47, 54, 57, 61, 62], [43, 50, 54, 59, 62], [40, 47, 54, 55, 62], [42, 49, 52, 57, 61]],
      scale: [71, 74, 76, 78, 81, 83, 86, 88, 90, 93], density: 0.24,
    },
  },
  {
    titre: 'Dimanche en pointillés', peintre: 'Georges Seurat', technique: 'pointillisme', style: STYLE.SEURAT,
    brume: [0.93, 0.90, 0.74], arbres: { forme: 'boule', tronc: [0.36, 0.26, 0.30], teintes: [[0.30, 0.56, 0.30], [0.50, 0.68, 0.32], [0.26, 0.40, 0.44]] },
    regles: [{ t: 'bumper', skin: 2, up: true }],
    waves: [2.4, 2.0, 1.0, 0.22],
    palette: [[0.98, 0.84, 0.36], [0.46, 0.68, 0.36], [0.42, 0.36, 0.70], [0.95, 0.52, 0.30]],
    shock: [0.98, 0.62, 0.22],
    ambient: { rate: 9, kind: 0, colors: null, vx: [-2.5, -0.8], vy: [-0.4, 0.6], grav: -0.1, drag: 0.2, size: [0.10, 0.18], life: [2.5, 5], alpha: 0.8 },
    music: { // la majeur, ensoleillé
      chords: [[45, 52, 57, 61, 66], [50, 57, 61, 66, 69], [42, 49, 57, 61, 64], [40, 47, 56, 61, 64]],
      scale: [69, 71, 73, 76, 78, 81, 83, 85, 88, 90], density: 0.3,
    },
  },
  {
    titre: 'La grande vague', peintre: 'Katsushika Hokusai', technique: 'estampe ukiyo-e', style: STYLE.HOKUSAI,
    brume: [0.90, 0.83, 0.68], arbres: { forme: 'cypres', tronc: [0.10, 0.14, 0.26], teintes: [[0.12, 0.22, 0.42], [0.20, 0.32, 0.50], [0.30, 0.42, 0.56]] },
    regles: [{ t: 'catapulte' }],
    waves: [5.4, 2.7, 0.8, 0.18],
    palette: [[0.96, 0.93, 0.85], [0.20, 0.34, 0.60], [0.75, 0.82, 0.84], [0.10, 0.18, 0.40]],
    shock: [0.97, 0.95, 0.88],
    ambient: POLLEN,
    music: { // gamme japonaise (in) sur ré
      chords: [[50, 57, 58, 62, 67], [43, 50, 55, 58, 63], [46, 51, 58, 62, 67], [45, 50, 57, 58, 62]],
      scale: [74, 75, 79, 81, 82, 86, 87, 91, 93, 94], density: 0.2,
    },
  },
  {
    titre: 'Ciel de feu', peintre: 'Edvard Munch', technique: 'tempera et pastel', style: STYLE.MUNCH,
    brume: [0.98, 0.62, 0.26], arbres: { forme: 'cypres', tronc: [0.05, 0.06, 0.14], teintes: [[0.06, 0.10, 0.24], [0.10, 0.16, 0.32], [0.20, 0.12, 0.14]] },
    regles: [{ t: 'blot' }],
    waves: [3.2, 3.0, 1.2, 0.2],
    palette: [[0.88, 0.24, 0.10], [0.97, 0.52, 0.12], [0.99, 0.78, 0.30], [0.10, 0.16, 0.34]],
    shock: [1.0, 0.40, 0.12],
    ambient: POLLEN,
    music: { // mi phrygien dominant, inquiet
      chords: [[40, 47, 52, 56, 59], [41, 48, 53, 57, 60], [45, 52, 57, 60, 64], [50, 57, 62, 65, 69]],
      scale: [64, 65, 68, 69, 71, 76, 77, 80, 81, 83], density: 0.2,
    },
  },
  {
    titre: 'Composition sonore', peintre: 'Vassily Kandinsky', technique: 'abstraction géométrique', style: STYLE.KANDINSKY,
    brume: [0.92, 0.88, 0.77], arbres: { forme: 'geo', tronc: [0.07, 0.06, 0.08], teintes: [[0.84, 0.17, 0.13], [0.97, 0.78, 0.10], [0.11, 0.23, 0.60], [0.07, 0.06, 0.08]] },
    regles: [{ t: 'bumper', skin: 0 }],
    waves: [2.0, 3.3, 1.5, 0.20],
    palette: [[0.86, 0.18, 0.13], [0.98, 0.80, 0.12], [0.12, 0.24, 0.62], [0.07, 0.06, 0.08]],
    shock: [0.90, 0.20, 0.14],
    ambient: POLLEN,
    music: { // do lydien, éclatant
      chords: [[48, 55, 59, 64, 66], [48, 57, 62, 66, 69], [52, 59, 62, 66, 67], [47, 54, 57, 62, 64]],
      scale: [72, 74, 76, 78, 81, 84, 86, 88, 90, 93], density: 0.42,
    },
  },
  {
    titre: 'Lumière et tempête', peintre: 'J. M. W. Turner', technique: 'huile, glacis frottés', style: STYLE.TURNER,
    brume: [0.92, 0.72, 0.46], arbres: { forme: 'cypres', tronc: [0.20, 0.16, 0.14], teintes: [[0.30, 0.26, 0.24], [0.42, 0.34, 0.28]] },
    regles: [{ t: 'shaft' }, { t: 'blot' }],
    waves: [3.8, 2.6, 1.3, 0.25],
    palette: [[1.0, 0.86, 0.52], [0.95, 0.60, 0.32], [0.97, 0.94, 0.86], [0.36, 0.40, 0.42]],
    shock: [1.0, 0.82, 0.42],
    // embruns et braises
    ambient: { rate: 12, kind: 1, colors: [[1.0, 0.82, 0.5], [1.0, 0.95, 0.85]], vx: [-6, -2], vy: [-1, 2.5], grav: 0.5, drag: 0.3, size: [0.10, 0.20], life: [1.5, 3.5], alpha: 0.8 },
    music: { // fa lydien, flottant
      chords: [[41, 48, 52, 57, 59], [41, 50, 55, 59, 62], [40, 47, 50, 55, 62], [45, 52, 55, 59, 60]],
      scale: [72, 74, 76, 79, 81, 84, 86, 88, 91, 93], density: 0.18,
    },
  },
  {
    titre: 'Papiers découpés', peintre: 'Henri Matisse', technique: 'gouaches découpées', style: STYLE.MATISSE,
    brume: [0.26, 0.52, 0.82], arbres: { forme: 'geo', tronc: [0.07, 0.06, 0.08], teintes: [[0.96, 0.52, 0.10], [0.10, 0.56, 0.34], [0.88, 0.20, 0.46], [0.98, 0.82, 0.16], [0.96, 0.95, 0.90]] },
    regles: [{ t: 'bumper', skin: 3, up: true }],
    waves: [2.2, 3.1, 1.5, 0.22],
    palette: [[0.96, 0.52, 0.10], [0.10, 0.56, 0.34], [0.88, 0.20, 0.46], [0.98, 0.82, 0.16]],
    shock: [0.98, 0.82, 0.16],
    // confettis de papier
    ambient: { rate: 8, kind: 0, colors: null, vx: [-2.5, -0.5], vy: [-2.2, -0.6], grav: 0.6, drag: 0.5, size: [0.16, 0.30], life: [3, 5], alpha: 1.0 },
    music: { // fa majeur, dansant
      chords: [[41, 48, 57, 60, 67], [46, 53, 57, 62, 65], [43, 50, 58, 62, 69], [48, 55, 58, 64, 69]],
      scale: [65, 67, 69, 72, 74, 77, 79, 81, 84, 86], density: 0.36,
    },
  },
  {
    titre: 'Cité de carreaux', peintre: 'Paul Klee', technique: 'mosaïque de couleurs', style: STYLE.KLEE,
    brume: [0.70, 0.38, 0.38], arbres: { forme: 'geo', tronc: [0.10, 0.07, 0.08], teintes: [[0.93, 0.50, 0.16], [0.80, 0.22, 0.16], [0.90, 0.72, 0.30], [0.20, 0.36, 0.66]] },
    regles: [{ t: 'boost' }],
    waves: [2.6, 3.0, 1.6, 0.25],
    palette: [[0.93, 0.50, 0.16], [0.80, 0.22, 0.16], [0.90, 0.72, 0.30], [0.20, 0.36, 0.66]],
    shock: [1.0, 0.50, 0.16],
    ambient: { rate: 8, kind: 1, colors: [[1.0, 0.55, 0.25], [1.0, 0.80, 0.40]], vx: [-1.5, -0.3], vy: [0.3, 1.6], grav: -0.3, drag: 0.2, size: [0.12, 0.22], life: [2.5, 4.5], alpha: 0.8 },
    music: { // mi mineur, boîte à musique
      chords: [[40, 47, 54, 55, 59], [48, 55, 59, 64, 67], [50, 55, 59, 62, 66], [47, 54, 57, 62, 66]],
      scale: [76, 79, 81, 83, 86, 88, 91, 93, 95, 98], density: 0.34,
    },
  },
  {
    titre: 'Paravent d’or', peintre: 'Ogata Kōrin', technique: 'encre et or sur paravent', style: STYLE.KORIN,
    brume: [0.86, 0.68, 0.30], arbres: { forme: 'boule', tronc: [0.13, 0.08, 0.06], teintes: [[0.22, 0.42, 0.30], [0.10, 0.26, 0.20], [0.92, 0.50, 0.56], [0.96, 0.94, 0.90]] },
    regles: [{ t: 'pad', skin: 1 }, { t: 'swirl' }],
    waves: [4.4, 2.6, 1.2, 0.20],
    palette: [[0.96, 0.94, 0.90], [0.84, 0.16, 0.20], [1.0, 0.78, 0.32], [0.98, 0.72, 0.76]],
    shock: [0.96, 0.94, 0.90],
    // pétales de prunier
    ambient: { rate: 11, kind: 0, colors: [[0.97, 0.95, 0.92], [0.92, 0.50, 0.56], [0.86, 0.20, 0.24]], vx: [-3, -0.5], vy: [-2.4, -0.8], grav: 0.5, drag: 0.5, size: [0.12, 0.22], life: [3, 5.5], alpha: 0.95 },
    music: { // la hirajoshi
      chords: [[45, 52, 57, 59, 64], [41, 48, 53, 57, 60], [40, 47, 52, 57, 60], [45, 52, 59, 60, 64]],
      scale: [69, 71, 72, 76, 77, 81, 83, 84, 88, 89], density: 0.22,
    },
  },
];

function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash11 = (p) => { p = (p * 0.1031) % 1; if (p < 0) p += 1; p *= p + 33.33; p *= p + p; return p % 1; };

// Palette en cosinus — même formule que seedPal() dans les shaders
function seedPal(t, seed) {
  const k = 0.35 + 0.65 * hash11(seed * 1.7 + 1.0), o = hash11(seed * 3.1 + 0.3);
  return [0, 0.33, 0.67].map((p) => 0.52 + 0.44 * Math.cos(Math.PI * 2 * (t * 0.85 + p * k + o)));
}

// Dripping n° k : palette, houle et tonalité tirées du numéro — aucun ne se répète
function dripping(i) {
  const k = i - COMPOSES.length + 1;
  const r = rng32(i * 2654435761);
  const seed = 1 + r() * 97;
  const base = COMPOSES[(r() * COMPOSES.length) | 0].music;
  const tr = ((r() * 7) | 0) - 3;                 // transposition
  return {
    titre: `Dripping n° ${k}`, peintre: 'Jackson Pollock', technique: 'peinture projetée', style: STYLE.POLLOCK, seed,
    waves: [2 + 2.6 * r(), 2 + 1.6 * r(), 0.8 + 0.9 * r(), 0.2],
    palette: [0.1, 0.35, 0.6, 0.85].map((t) => seedPal(t, seed)),
    shock: seedPal(0.5, seed),
    brume: [0.84, 0.78, 0.66], arbres: { forme: 'geo', tronc: [0.06, 0.05, 0.06], teintes: [seedPal(0.15, seed), seedPal(0.62, seed), [0.06, 0.05, 0.06], [0.95, 0.93, 0.86]] },
    // chaque dripping mêle les taches d'encre à une règle tirée au sort
    regles: [{ t: 'blot' }, [{ t: 'swirl' }, { t: 'boost' }, { t: 'bumper', skin: 0 }, { t: 'shaft' }][(r() * 4) | 0]],
    ambient: POLLEN,
    music: {
      chords: base.chords.map((c) => c.map((n) => n + tr)),
      scale: base.scale.map((n) => n + tr),
      density: 0.34 + 0.2 * r(),
    },
  };
}

const cache = new Map();
export function tableau(i) {
  let t = cache.get(i);
  if (!t) {
    t = i < COMPOSES.length ? { seed: 0, ...COMPOSES[i] } : dripping(i);
    // la houle se creuse à mesure que l'on s'enfonce dans le voyage
    const k = 1 + Math.min(i, 14) * 0.028;
    t.waves = t.waves.map((a) => a * k);
    t.index = i;
    cache.set(i, t);
  }
  return t;
}

export const tableauIndex = (x) => Math.floor(Math.max(0, x) / TABLEAU_LEN);

export function romain(n) {
  const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
  return s;
}
