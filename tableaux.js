// tableaux.js — Le voyage : une suite d'hommages à des peintres, peints l'un après l'autre sans
// jamais revenir sur une toile achevée. Chaque tableau définit son décor (style de shader), sa
// houle, ses pigments et son atmosphère (sa musique est dans partition.js). Après les toiles composées à la
// main vient un dernier « dripping », engendré à partir de son numéro ; passé son cadre, le
// voyage s'achève.

export const TABLEAU_COUNT = 12;      // le voyage a une fin : onze hommages composés, puis un dripping

// Identifiants de style, partagés avec les shaders
export const STYLE = {
  MONET: 0, VAN_GOGH: 1, HOKUSAI: 2, KANDINSKY: 3,
  KLIMT: 4, SEURAT: 5, MUNCH: 6, TURNER: 7, MATISSE: 8, KLEE: 9, KORIN: 10, POLLOCK: 11,
};

const POLLEN = { rate: 5, kind: 0, colors: null, vx: [-3, -1], vy: [-0.5, 0.7], grav: -0.2, drag: 0.2, size: [0.08, 0.18], life: [2.5, 5], alpha: 0.5 };

const COMPOSES = [
  {
    titre: 'Jardin d’eau', peintre: 'Claude Monet', technique: 'huile sur toile', style: STYLE.MONET,
    waves: [2.1, 2.3, 0.9, 0.22],
    palette: [[1.0, 0.86, 0.70], [0.72, 0.86, 0.84], [0.80, 0.70, 0.92], [1.0, 0.70, 0.78]],
    shock: [1.0, 0.50, 0.66],
    ambient: POLLEN,
  },
  {
    titre: 'Sous-bois d’or', peintre: 'Gustav Klimt', technique: 'huile et feuille d’or', style: STYLE.KLIMT,
    waves: [2.3, 2.4, 1.1, 0.25],
    palette: [[0.86, 0.25, 0.10], [0.96, 0.52, 0.10], [1.0, 0.78, 0.18], [0.58, 0.20, 0.10]],
    shock: [1.0, 0.72, 0.18],
    // feuilles mortes qui tombent en tournoyant
    ambient: { rate: 10, kind: 0, colors: null, vx: [-4, -0.5], vy: [-3.5, -1.2], grav: 1.2, drag: 0.5, size: [0.16, 0.32], life: [3, 5.5], alpha: 0.9 },
  },
  {
    titre: 'Nuit tourbillonnante', peintre: 'Vincent van Gogh', technique: 'huile en empâtements', style: STYLE.VAN_GOGH,
    waves: [2.5, 2.6, 1.3, 0.28],
    palette: [[1.0, 0.80, 0.16], [0.20, 0.42, 0.80], [0.85, 0.90, 0.70], [0.10, 0.25, 0.55]],
    shock: [1.0, 0.82, 0.18],
    ambient: POLLEN,
  },
  {
    titre: 'Dimanche en pointillés', peintre: 'Georges Seurat', technique: 'pointillisme', style: STYLE.SEURAT,
    waves: [2.4, 2.0, 1.0, 0.22],
    palette: [[0.98, 0.84, 0.36], [0.46, 0.68, 0.36], [0.42, 0.36, 0.70], [0.95, 0.52, 0.30]],
    shock: [0.98, 0.62, 0.22],
    ambient: { rate: 9, kind: 0, colors: null, vx: [-2.5, -0.8], vy: [-0.4, 0.6], grav: -0.1, drag: 0.2, size: [0.10, 0.18], life: [2.5, 5], alpha: 0.8 },
  },
  {
    titre: 'La grande vague', peintre: 'Katsushika Hokusai', technique: 'estampe ukiyo-e', style: STYLE.HOKUSAI,
    catapulte: true,                  // les crêtes projettent plus haut
    waves: [5.4, 2.7, 0.8, 0.18],
    palette: [[0.96, 0.93, 0.85], [0.20, 0.34, 0.60], [0.75, 0.82, 0.84], [0.10, 0.18, 0.40]],
    shock: [0.97, 0.95, 0.88],
    ambient: POLLEN,
  },
  {
    titre: 'Ciel de feu', peintre: 'Edvard Munch', technique: 'tempera et pastel', style: STYLE.MUNCH,
    waves: [3.2, 3.0, 1.2, 0.2],
    palette: [[0.88, 0.24, 0.10], [0.97, 0.52, 0.12], [0.99, 0.78, 0.30], [0.10, 0.16, 0.34]],
    shock: [1.0, 0.40, 0.12],
    ambient: POLLEN,
  },
  {
    titre: 'Composition sonore', peintre: 'Vassily Kandinsky', technique: 'abstraction géométrique', style: STYLE.KANDINSKY,
    waves: [2.0, 3.3, 1.5, 0.20],
    palette: [[0.86, 0.18, 0.13], [0.98, 0.80, 0.12], [0.12, 0.24, 0.62], [0.07, 0.06, 0.08]],
    shock: [0.90, 0.20, 0.14],
    ambient: POLLEN,
  },
  {
    titre: 'Lumière et tempête', peintre: 'J. M. W. Turner', technique: 'huile, glacis frottés', style: STYLE.TURNER,
    waves: [3.8, 2.6, 1.3, 0.25],
    palette: [[1.0, 0.86, 0.52], [0.95, 0.60, 0.32], [0.97, 0.94, 0.86], [0.36, 0.40, 0.42]],
    shock: [1.0, 0.82, 0.42],
    // embruns et braises
    ambient: { rate: 12, kind: 1, colors: [[1.0, 0.82, 0.5], [1.0, 0.95, 0.85]], vx: [-6, -2], vy: [-1, 2.5], grav: 0.5, drag: 0.3, size: [0.10, 0.20], life: [1.5, 3.5], alpha: 0.8 },
  },
  {
    titre: 'Papiers découpés', peintre: 'Henri Matisse', technique: 'gouaches découpées', style: STYLE.MATISSE,
    waves: [2.2, 3.1, 1.5, 0.22],
    palette: [[0.96, 0.52, 0.10], [0.10, 0.56, 0.34], [0.88, 0.20, 0.46], [0.98, 0.82, 0.16]],
    shock: [0.98, 0.82, 0.16],
    // confettis de papier
    ambient: { rate: 8, kind: 0, colors: null, vx: [-2.5, -0.5], vy: [-2.2, -0.6], grav: 0.6, drag: 0.5, size: [0.16, 0.30], life: [3, 5], alpha: 1.0 },
  },
  {
    titre: 'Cité de carreaux', peintre: 'Paul Klee', technique: 'mosaïque de couleurs', style: STYLE.KLEE,
    waves: [2.6, 3.0, 1.6, 0.25],
    palette: [[0.93, 0.50, 0.16], [0.80, 0.22, 0.16], [0.90, 0.72, 0.30], [0.20, 0.36, 0.66]],
    shock: [1.0, 0.50, 0.16],
    ambient: { rate: 8, kind: 1, colors: [[1.0, 0.55, 0.25], [1.0, 0.80, 0.40]], vx: [-1.5, -0.3], vy: [0.3, 1.6], grav: -0.3, drag: 0.2, size: [0.12, 0.22], life: [2.5, 4.5], alpha: 0.8 },
  },
  {
    titre: 'Paravent d’or', peintre: 'Ogata Kōrin', technique: 'encre et or sur paravent', style: STYLE.KORIN,
    waves: [4.4, 2.6, 1.2, 0.20],
    palette: [[0.96, 0.94, 0.90], [0.84, 0.16, 0.20], [1.0, 0.78, 0.32], [0.98, 0.72, 0.76]],
    shock: [0.96, 0.94, 0.90],
    // pétales de prunier
    ambient: { rate: 11, kind: 0, colors: [[0.97, 0.95, 0.92], [0.92, 0.50, 0.56], [0.86, 0.20, 0.24]], vx: [-3, -0.5], vy: [-2.4, -0.8], grav: 0.5, drag: 0.5, size: [0.12, 0.22], life: [3, 5.5], alpha: 0.95 },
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

// Dripping n° k : palette et houle tirées du numéro — aucun ne se répète
function dripping(i) {
  const k = i - COMPOSES.length + 1;
  const r = rng32(i * 2654435761);
  const seed = 1 + r() * 97;
  r(); r();          // deux tirages gardés pour que la houle du dripping reste celle d'avant (ils servaient à sa tonalité)
  return {
    titre: `Dripping n° ${k}`, peintre: 'Jackson Pollock', technique: 'peinture projetée', style: STYLE.POLLOCK, seed,
    waves: [2 + 2.6 * r(), 2 + 1.6 * r(), 0.8 + 0.9 * r(), 0.2],
    palette: [0.1, 0.35, 0.6, 0.85].map((t) => seedPal(t, seed)),
    shock: seedPal(0.5, seed),
    ambient: POLLEN,
  };
}

const cache = new Map();
export function tableau(i) {
  let t = cache.get(i);
  if (!t) {
    t = i < COMPOSES.length ? { seed: 0, ...COMPOSES[i] } : dripping(i);
    // la houle se creuse à mesure que l'on s'enfonce dans le voyage
    const k = 1 + Math.min(i, 14) * 0.028;
    // ... et se dérègle : d'abord des collines régulières, portées par la seule grande onde, puis
    // les ondes secondaires reprennent leur place et le relief devient imprévisible
    const m = 0.15 + 1.05 * Math.pow(Math.min(1, i / (TABLEAU_COUNT - 1)), 1.4);
    const [grande, ...petites] = t.waves;
    const reste = petites.reduce((s, a) => s + a, 0);
    t.waves = [grande + 0.3 * Math.max(0, 1 - m) * reste, ...petites.map((a) => a * m)].map((a) => a * k);
    t.index = i;
    cache.set(i, t);
  }
  return t;
}

export function romain(n) {
  const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
  return s;
}
