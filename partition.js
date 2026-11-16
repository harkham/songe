// partition.js — La musique du voyage, écrite comme des « Tableaux d'une exposition » : un seul
// thème, une berceuse qui monte et redescend comme les collines de la toile, et douze variations,
// une par peintre. Le plan des tonalités raconte le voyage : on part de ré majeur (Monet), on
// s'éloigne (la nuit de Van Gogh, le Japon d'Hokusai, l'angoisse de Munch, la tempête de Turner
// qui s'ouvre sur la lumière), et l'on revient en ré majeur pour Pollock, avec tous les
// instruments rencontrés en chemin.
//
// Le thème n'emploie que cinq degrés (1, 2, 3, 5, 6) : chaque tableau dit à quelles notes ils
// correspondent chez lui, si bien que la même mélodie devient majeure, mineure ou japonaise.

/* -------------------------------------------------------------------------- */
/*  Le thème : seize mesures                                                   */
/* -------------------------------------------------------------------------- */

// Une cellule par mesure. LC : une longue puis une courte ; P : une note pleine ; T : trois notes.
// Degrés : 1, 2, 3, 5, 6, et 8 pour le 1 de l'octave au-dessus.
export const THEME = [
  ['LC', 5, 6], ['P', 3], ['LC', 2, 3], ['P', 5], ['LC', 5, 6], ['P', 8], ['T', 6, 5, 3], ['P', 2],
  ['LC', 5, 6], ['P', 3], ['LC', 2, 3], ['P', 5], ['LC', 6, 8], ['LC', 5, 3], ['P', 2], ['P', 1],
];
const DEGRE = { 1: [0, 0], 2: [1, 0], 3: [2, 0], 5: [3, 0], 6: [4, 0], 8: [0, 12] };   // rang dans la gamme, octave

// Nuances de la phrase : elle enfle vers la treizième mesure, puis se pose
export const NUANCES = [0.82, 0.86, 0.9, 0.94, 0.98, 1.0, 0.95, 0.86, 0.86, 0.9, 0.95, 1.0, 1.05, 1.0, 0.9, 0.82];

/* -------------------------------------------------------------------------- */
/*  Accords                                                                    */
/* -------------------------------------------------------------------------- */

const NOTES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function classe(nom) {
  let v = NOTES[nom[0]];
  for (const c of nom.slice(1)) v += c === '#' ? 1 : -1;
  return (v + 12) % 12;
}
// Intervalles au-dessus de la fondamentale, du plus caractéristique au moins : ce sont les quatre
// voix de l'accompagnement (la fondamentale est à la basse)
const QUALITES = {
  '': [4, 7, 0, 7], 'm': [3, 7, 0, 7], '5': [7, 0, 7, 0], 'sus4': [5, 7, 0, 7],
  'maj7': [4, 11, 7, 7], 'maj9': [4, 11, 2, 7], 'maj7#11': [4, 6, 11, 2], '6/9': [4, 9, 2, 7], 'add9': [4, 2, 7, 0],
  'm7': [3, 10, 7, 0], 'm9': [3, 10, 2, 7], 'm6': [3, 9, 7, 0], 'madd9': [3, 2, 7, 0],
  '7': [4, 10, 7, 0], '9': [4, 10, 2, 7], '7sus4': [5, 10, 7, 0], '9sus4': [5, 10, 2, 7], '13sus': [5, 10, 9, 2],
  'in': [1, 5, 6, 0],        // gamme « in » : la, si bémol, ré, mi bémol au-dessus de la
  'hira': [1, 5, 7, 0],      // hirajoshi : mi, fa, la, si
};

export function lireAccord(sym) {
  const m = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(sym);
  const q = QUALITES[m[2]];
  if (!q) throw new Error(`accord inconnu : ${sym}`);
  const fond = classe(m[1]);
  return { sym, fond, basse: m[3] ? classe(m[3]) : fond, classes: q.map((i) => (fond + i) % 12), tierce: q[0] };
}

// Dispose les accords : la basse dans sa fenêtre, quatre voix dans la leur, chacune au plus près
// de l'accord précédent (les voix bougent peu, comme sous les doigts d'un harpiste)
export function disposer(syms, fenBasse, fenVoix) {
  const out = [];
  let prec = null;
  for (const sym of syms) {
    const a = lireAccord(sym);
    const dans = (c, [lo, hi]) => { const r = []; for (let n = lo; n <= hi; n++) if (n % 12 === c) r.push(n); return r; };
    const b = dans(a.basse, fenBasse)[0];
    const centre = prec ? prec.v.reduce((s, n) => s + n, 0) / 4 : (fenVoix[0] + fenVoix[1]) / 2;
    const v = [];
    for (const c of a.classes) {
      const cands = dans(c, fenVoix).filter((n) => !v.includes(n));
      const libres = cands.length ? cands : dans(c, [fenVoix[0] - 12, fenVoix[1] + 12]).filter((n) => !v.includes(n));
      libres.sort((x, y) => Math.abs(x - centre) - Math.abs(y - centre));
      v.push(libres[0]);
    }
    v.sort((x, y) => x - y);
    // pas de seconde serrée dans le grave, où elle bourdonne : la voix du bas passe au-dessus
    if (v[1] - v[0] < 3 && v[0] < 57) { v[0] += 12; v.sort((x, y) => x - y); }
    prec = { sym, b, v, tierce: a.tierce, fond: a.fond };
    out.push(prec);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Les douze variations                                                       */
/* -------------------------------------------------------------------------- */

// Champs d'un tableau :
//   ton, penta      tonique (classe de note) et les cinq notes du thème, en demi-tons au-dessus
//   bpm, temps, div tempo de la pulsation, pulsations par mesure, pas par pulsation
//   cellules        rythme des cellules du thème dans cette mesure : [pas d'attaque, durée en pas]
//   accords         les seize mesures
//   chant           qui chante le thème : instrument, note du degré 1, et éventuelle doublure
//   voix            l'accompagnement : chaque voix entre quand la toile est peinte à `de`
//                   motif : [pas, source, force, durée] ; sources : B basse, Q sa quinte, T sa tierce,
//                   P note d'approche de la mesure suivante, 0-3 voix de l'accord (grave → aigu),
//                   R012 accord égrené, ^ une octave plus haut
//   perc            percussions : [pas, nom, force]
//   nappe           cordes tenues : entrée, niveau, trémolo éventuel
//   niveau          correction de volume du tableau (mesurée sur des rendus : tous sonnent à la même force)
//   salle           part de réverbération courte et longue
//   ambiance        le lieu
const MAJEUR = [0, 2, 4, 7, 9];

export const TABLEAUX = [
  /* I — Monet, « Jardin d'eau ». Le thème naît : une harpe seule, à la manière d'une gymnopédie. */
  {
    nom: 'Monet', ton: 'D', penta: MAJEUR, bpm: 63, temps: 3, div: 2,
    cellules: { LC: [[0, 4], [4, 2]], P: [[0, 6]], T: [[0, 2], [2, 2], [4, 2]] },
    accords: ['Dmaj7', 'Gmaj7', 'Dmaj9', 'Gmaj7', 'Bm7', 'Gmaj9', 'Em7', 'A7sus4', 'Dmaj7', 'Gmaj7', 'Dmaj9', 'F#m7', 'Gmaj9', 'Bm7', 'A7sus4', 'D6/9'],
    fenetres: [[36, 47], [50, 64]],
    chant: { inst: 'harpe', base: 62, double: { inst: 'flute', de: 0.78, octave: 0, gain: 0.5 } },
    voix: [
      { inst: 'harpe', de: 0.08, gain: 0.8, motifs: [
        { de: 0, m: [[0, 'B', 0.6, 6], [2, 'R12', 0.45, 4]] },
        { de: 0.42, m: [[0, 'B', 0.62, 6], [1, '0', 0.4, 5], [2, '1', 0.45, 4], [3, '2', 0.5, 3], [4, '3', 0.45, 2], [5, '2', 0.38, 1]] },
      ] },
    ],
    nappe: { de: 0.6, gain: 0.55 },
    gouttes: { inst: 'goutte', de: 0.1, chance: 0.12 },
    salle: [0.25, 0.55], ambiance: 'eau',
  },
  /* II — Klimt, « Sous-bois d'or ». Une valse lente : pizzicati, harpe, poussière d'or du célesta. */
  {
    nom: 'Klimt', ton: 'G', penta: MAJEUR, bpm: 72, temps: 3, div: 2,
    cellules: { LC: [[0, 4], [4, 2]], P: [[0, 6]], T: [[0, 2], [2, 2], [4, 2]] },
    accords: ['Gmaj7', 'Cmaj7', 'Gmaj9', 'Cmaj7', 'Em7', 'Cmaj9', 'Am7', 'D7sus4', 'Gmaj7', 'Cmaj7', 'Gmaj9', 'Bm7', 'Cmaj9', 'G/B', 'Cm6', 'G6/9'],
    fenetres: [[36, 47], [52, 66]],
    chant: { inst: 'harpe', base: 67, double: { inst: 'celesta', de: 0.62, octave: 0, gain: 0.45 } },
    voix: [
      { inst: 'pizz', de: 0.08, gain: 0.8, motifs: [
        { de: 0, m: [[0, 'B', 0.8, 2], [2, 'R12', 0.45, 2]] },
        { de: 0.3, m: [[0, 'B', 0.85, 2], [2, 'R012', 0.5, 2], [4, 'R123', 0.42, 2]] },
      ] },
      { inst: 'harpe', de: 0.48, gain: 0.6, motifs: [{ de: 0, m: [[1, '1', 0.4, 3], [3, '2', 0.45, 3], [5, '3', 0.4, 3]] }] },
    ],
    nappe: { de: 0.52, gain: 0.6 },
    salle: [0.3, 0.5], ambiance: 'feuilles',
  },
  /* III — Van Gogh, « Nuit tourbillonnante ». Nocturne : un violoncelle chante sur les remous de la harpe. */
  {
    nom: 'Van Gogh', niveau: 0.82, ton: 'E', penta: [0, 2, 3, 7, 8], bpm: 50, temps: 4, div: 3,
    cellules: { LC: [[0, 8], [8, 4]], P: [[0, 11]], T: [[0, 4], [4, 4], [8, 4]] },
    accords: ['Em9', 'Cmaj7', 'Em9', 'Cmaj7', 'Am7', 'Cmaj7', 'Am7', 'B7sus4', 'Em9', 'Cmaj7', 'Em9', 'Gmaj7', 'Cmaj7', 'Em/B', 'B7', 'Emadd9'],
    fenetres: [[38, 49], [57, 71]],
    chant: { inst: 'violoncelle', base: 52 },
    voix: [
      { inst: 'harpe', de: 0.08, gain: 0.7, houle: 0.35, motifs: [
        { de: 0, m: [[0, 'B', 0.7, 12], [3, '1', 0.4, 6], [6, '3', 0.45, 6], [9, '2', 0.4, 3]] },
        { de: 0.35, m: [[0, 'B', 0.75, 12], [1, '0', 0.38, 4], [2, '1', 0.42, 4], [3, '2', 0.46, 4], [4, '3', 0.5, 4], [5, '2', 0.44, 4],
          [6, '1', 0.4, 4], [7, '0', 0.38, 4], [8, '1', 0.42, 4], [9, '2', 0.46, 4], [10, '3', 0.5, 2], [11, '2', 0.42, 1]] },
      ] },
      { inst: 'contrebasse', de: 0.45, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.8, 10]] }] },
    ],
    nappe: { de: 0.6, gain: 0.6 },
    salle: [0.2, 0.7], ambiance: 'nuit',
  },
  /* IV — Seurat, « Dimanche en pointillés ». Des points : le thème passe note à note du marimba aux pizzicati. */
  {
    nom: 'Seurat', niveau: 1.55, ton: 'A', penta: MAJEUR, bpm: 84, temps: 4, div: 4,
    cellules: { LC: [[0, 3], [8, 3]], P: [[0, 3]], T: [[0, 3], [4, 3], [8, 3]] },
    accords: ['Amaj7', 'Dmaj7', 'Amaj9', 'Dmaj7', 'F#m7', 'Dmaj9', 'Bm7', 'E7sus4', 'Amaj7', 'Dmaj7', 'Amaj9', 'C#m7', 'Dmaj9', 'F#m7', 'E7sus4', 'A6/9'],
    fenetres: [[40, 51], [52, 66]],
    chant: { inst: ['marimba', 'pizz'], base: 69, echo: { de: 0.5, pas: 8, octave: 12, gain: 0.5 } },
    voix: [
      { inst: 'pizz', de: 0.08, gain: 0.7, pan: 0.4, motifs: [
        { de: 0, m: [[2, '1', 0.5, 2], [10, '2', 0.5, 2]] },
        { de: 0.3, m: [[2, '1', 0.5, 2], [6, '3', 0.45, 2], [10, '2', 0.5, 2], [14, '3', 0.4, 2]] },
      ] },
      { inst: 'marimba', de: 0.45, gain: 0.6, pan: -0.4, motifs: [{ de: 0, m: [[4, '0', 0.42, 2], [12, '2', 0.42, 2]] }] },
      { inst: 'contrebasse', de: 0.25, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.8, 6], [8, 'Q', 0.6, 6]] }] },
    ],
    perc: { de: 0.4, elan: 0.6, m: [[4, 'bois', 0.3], [12, 'bois', 0.36], [14, 'bois', 0.18]] },
    nappe: { de: 0.75, gain: 0.4 },
    salle: [0.35, 0.3], ambiance: 'eau',
  },
  /* V — Hokusai, « La grande vague ». Le Japon : shakuhachi et koto devant la mer. */
  {
    nom: 'Hokusai', ton: 'D', penta: [0, 1, 5, 7, 8], bpm: 58, temps: 4, div: 2,
    cellules: { LC: [[0, 5], [5, 3]], P: [[0, 7]], T: [[0, 2], [2, 2], [4, 4]] },
    accords: ['Dsus4', 'Gm', 'Eb', 'Dsus4', 'Gm', 'Ebmaj7', 'Gm', 'Ain', 'Dsus4', 'Gm', 'Eb', 'Dsus4', 'Ebmaj7', 'Dsus4', 'Ain', 'D5'],
    fenetres: [[38, 49], [55, 69]],
    chant: { inst: 'shakuhachi', base: 62 },
    voix: [
      { inst: 'koto', de: 0.08, gain: 0.8, motifs: [
        { de: 0, m: [[0, 'B', 0.8, 8], [4, '2', 0.5, 4]] },
        { de: 0.35, m: [[0, 'B', 0.85, 8], [0, 'R02', 0.5, 6], [4, '3', 0.5, 4], [6, '1', 0.42, 2]] },
      ] },
    ],
    cascade: { inst: 'koto', de: 0.45, tous: 4 },
    perc: { de: 0.5, m: [[0, 'tambour', 0.5]], tous: 8 },
    salle: [0.15, 0.75], ambiance: 'mer',
  },
  /* VI — Munch, « Ciel de feu ». La même tonique s'assombrit : lamento du violoncelle, cordes qui tremblent. */
  {
    nom: 'Munch', niveau: 0.82, ton: 'D', penta: [0, 1, 3, 7, 8], bpm: 52, temps: 4, div: 2,
    cellules: { LC: [[0, 5], [5, 3]], P: [[0, 7]], T: [[0, 2], [2, 2], [4, 4]] },
    accords: ['Dm', 'Ebmaj7', 'Dm', 'Ebmaj7#11', 'Gm7', 'Bbmaj7', 'Gm7', 'Ebmaj7', 'Dm', 'Ebmaj7', 'Dm', 'Bbmaj7', 'Gm7', 'Dm/A', 'Ebmaj7', 'D5'],
    fenetres: [[38, 49], [55, 69]],
    chant: { inst: 'violoncelle', base: 50 },
    voix: [
      { inst: 'guitare', de: 0.08, gain: 0.6, motifs: [
        { de: 0, m: [[2, '1', 0.45, 4], [5, '0', 0.4, 3]] },
        { de: 0.4, m: [[2, '1', 0.48, 4], [3, '2', 0.4, 3], [5, '0', 0.42, 3], [6, '3', 0.36, 2]] },
      ] },
      { inst: 'contrebasse', de: 0.3, gain: 0.75, motifs: [{ de: 0, m: [[0, 'B', 0.8, 8]] }] },
    ],
    perc: { de: 0.35, m: [[0, 'coeur', 0.5], [0.8, 'coeur', 0.34], [4, 'coeur', 0.42], [4.8, 'coeur', 0.28]] },
    nappe: { de: 0.3, gain: 0.6, tremolo: 0.55 },
    cri: { de: 0.7 },
    salle: [0.15, 0.7], ambiance: 'vent',
  },
  /* VII — Kandinsky, « Composition sonore ». La couleur revient : vibraphone, piano électrique, syncopes. */
  {
    nom: 'Kandinsky', niveau: 1.3, ton: 'Bb', penta: MAJEUR, bpm: 92, temps: 4, div: 4,
    cellules: { LC: [[0, 10], [10, 6]], P: [[0, 12]], T: [[0, 3], [3, 3], [6, 8]] },
    accords: ['Bbmaj9', 'C/Bb', 'Bbmaj7#11', 'Dm7', 'Gm9', 'C9sus4', 'Dm7', 'F6/9/C', 'Bbmaj9', 'C/Bb', 'Bbmaj7#11', 'Dm7', 'Gm7', 'Bb/D', 'C9sus4', 'Bb6/9'],
    fenetres: [[38, 49], [53, 67]],
    chant: { inst: 'vibraphone', base: 70 },
    voix: [
      { inst: 'rhodes', de: 0.08, gain: 0.7, motifs: [
        { de: 0, m: [[0, 'R012', 0.55, 5]] },
        { de: 0.3, m: [[0, 'R012', 0.58, 5], [6, 'R123', 0.48, 4]] },
        { de: 0.6, m: [[0, 'R012', 0.58, 5], [6, 'R123', 0.48, 4], [12, 'R012', 0.4, 3]] },
      ] },
      { inst: 'contrebasse', de: 0.25, gain: 0.75, motifs: [{ de: 0, m: [[0, 'B', 0.8, 6], [10, 'Q', 0.6, 4]] }] },
    ],
    perc: { de: 0.35, elan: 0.5, m: [[4, 'bois', 0.3], [12, 'bois', 0.32], [2, 'tape', 0.16], [6, 'tape', 0.2], [10, 'tape', 0.16], [14, 'tape', 0.22]] },
    formes: { inst: 'marimba', de: 0.5, chance: 0.3, gamme: [0, 2, 4, 6, 7, 9, 11] },
    salle: [0.35, 0.25], ambiance: null,
  },
  /* VIII — Turner, « Lumière et tempête ». D'abord l'orage en ré mineur ; quand la toile est à moitié peinte, la lumière perce en fa majeur. */
  {
    nom: 'Turner', niveau: 0.7, ton: 'D', penta: [0, 2, 3, 7, 8], bpm: 54, temps: 3, div: 2,
    cellules: { LC: [[0, 4], [4, 2]], P: [[0, 6]], T: [[0, 2], [2, 2], [4, 2]] },
    accords: ['Dmadd9', 'Bbmaj7', 'Dm', 'Bbmaj7', 'Gm7', 'Bbmaj7', 'Gm7', 'A7sus4', 'Dmadd9', 'Bbmaj7', 'Dm', 'Fmaj7', 'Bbmaj7', 'Dm/A', 'A7', 'Dm'],
    fenetres: [[38, 49], [55, 69]],
    chant: { inst: 'violoncelle', base: 50 },
    voix: [
      { inst: 'contrebasse', de: 0.15, gain: 0.8, motifs: [{ de: 0, m: [[0, 'B', 0.8, 6]] }] },
    ],
    perc: { de: 0.25, m: [[0, 'tambour', 0.42]], tous: 2 },
    nappe: { de: 0.1, gain: 0.5, tremolo: 0.45 },
    salle: [0.1, 0.85], ambiance: 'pluie',
    suite: {
      de: 0.55, ton: 'F', penta: MAJEUR,
      accords: ['Fmaj7', 'Bbmaj7', 'Fmaj9', 'Bbmaj7', 'Dm7', 'Bbmaj9', 'Gm7', 'C7sus4', 'Fmaj7', 'Bbmaj7', 'Fmaj9', 'Am7', 'Bbmaj9', 'Dm7', 'C7sus4', 'F6/9'],
      fenetres: [[36, 47], [53, 67]],
      chant: { inst: 'flute', base: 65, double: { inst: 'violoncelle', de: 0, octave: -12 } },
      voix: [
        { inst: 'harpe', de: 0, gain: 0.75, motifs: [{ de: 0, m: [[0, 'B', 0.8, 6], [1, '0', 0.42, 5], [2, '1', 0.46, 4], [3, '2', 0.5, 3], [4, '3', 0.46, 2], [5, '2', 0.4, 1]] }] },
        { inst: 'contrebasse', de: 0, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.75, 6]] }] },
      ],
      perc: null,
      nappe: { de: 0, gain: 0.55 },
      ambiance: 'eclaircie',
    },
  },
  /* IX — Matisse, « Papiers découpés ». La danse : guitare, handpan, tambours. */
  {
    nom: 'Matisse', niveau: 1.1, ton: 'C', penta: MAJEUR, bpm: 92, temps: 4, div: 3,
    cellules: { LC: [[0, 6], [6, 5]], P: [[0, 9]], T: [[0, 3], [3, 3], [6, 5]] },
    accords: ['Cmaj7', 'Fmaj7', 'Cmaj9', 'Fmaj7', 'Am7', 'Fmaj9', 'Dm7', 'G7sus4', 'Cmaj7', 'Fmaj7', 'Cmaj9', 'Em7', 'Fmaj9', 'Am7', 'G7sus4', 'C6/9'],
    fenetres: [[36, 47], [52, 66]],
    chant: { inst: 'handpan', base: 60, double: { inst: 'kalimba', de: 0.7, octave: 12, gain: 0.5 } },
    voix: [
      { inst: 'guitare', de: 0.08, gain: 0.75, motifs: [
        { de: 0, m: [[0, 'B', 0.8, 5], [6, 'R12', 0.45, 3]] },
        { de: 0.3, m: [[0, 'B', 0.85, 4], [2, 'R12', 0.45, 2], [4, '3', 0.42, 2], [6, 'Q', 0.62, 4], [8, 'R12', 0.45, 2], [10, '3', 0.42, 2]] },
      ] },
      { inst: 'contrebasse', de: 0.35, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.8, 5], [6, 'Q', 0.6, 5]] }] },
    ],
    perc: { de: 0.35, m: [[0, 'tambour', 0.5], [6, 'tambour', 0.36], [3, 'tambourin', 0.3], [9, 'tambourin', 0.36], [10, 'tambourin', 0.2],
      [2, 'graines', 0.16], [5, 'graines', 0.2], [8, 'graines', 0.16], [11, 'graines', 0.2]] },
    nappe: { de: 0.7, gain: 0.45 },
    salle: [0.35, 0.3], ambiance: null,
  },
  /* X — Klee, « Cité de carreaux ». Une boîte à musique : kalimba, mécanique régulière du célesta. */
  {
    nom: 'Klee', niveau: 1.45, ton: 'A', penta: [0, 2, 3, 7, 9], bpm: 84, temps: 3, div: 2,
    cellules: { LC: [[0, 4], [4, 2]], P: [[0, 6]], T: [[0, 2], [2, 2], [4, 2]] },
    accords: ['Am7', 'D9', 'Am7', 'D9', 'Em7', 'Cmaj7', 'D9', 'Em7', 'Am7', 'D9', 'Am7', 'Cmaj7', 'D9', 'Am7', 'Em7', 'Amadd9'],
    fenetres: [[45, 56], [57, 71]],
    chant: { inst: 'kalimba', base: 69 },
    voix: [
      { inst: 'celesta', de: 0.08, gain: 0.45, motifs: [
        { de: 0, m: [[0, '0', 0.5, 2], [2, '2', 0.42, 2], [4, '1', 0.42, 2]] },
        { de: 0.35, m: [[0, '0', 0.5, 2], [1, '2', 0.4, 2], [2, '1', 0.45, 2], [3, '3', 0.4, 2], [4, '1', 0.42, 2], [5, '2', 0.4, 2]] },
      ] },
      { inst: 'pizz', de: 0.3, gain: 0.65, motifs: [{ de: 0, m: [[0, 'B', 0.7, 4]] }] },
    ],
    perc: { de: 0.3, m: [[0, 'bois', 0.14], [2, 'bois', 0.1], [4, 'bois', 0.1]] },
    nappe: { de: 0.7, gain: 0.4 },
    ralenti: 0.1,
    salle: [0.4, 0.3], ambiance: null,
  },
  /* XI — Kōrin, « Paravent d'or ». Le calme avant la fin : un koto, un ruisseau, beaucoup de silence. */
  {
    nom: 'Kōrin', niveau: 1.75, ton: 'A', penta: [0, 2, 3, 7, 8], bpm: 50, temps: 4, div: 2,
    cellules: { LC: [[0, 5], [5, 3]], P: [[0, 7]], T: [[0, 2], [2, 2], [4, 4]] },
    accords: ['Amadd9', 'Fmaj7', 'Amadd9', 'Fmaj7', 'Am', 'Fmaj7', 'Am', 'Ehira', 'Amadd9', 'Fmaj7', 'Amadd9', 'Fmaj7', 'Fmaj7', 'Am', 'Ehira', 'A5'],
    fenetres: [[40, 51], [52, 66]],
    chant: { inst: 'koto', base: 57, echo: { de: 0.5, pas: 8, octave: 12, gain: 0.55, inst: 'shakuhachi', cellule: 'P' } },
    voix: [
      { inst: 'koto', de: 0.08, gain: 0.7, motifs: [
        { de: 0, m: [[0, 'B', 0.75, 8]] },
        { de: 0.35, m: [[0, 'B', 0.78, 8], [4, '2', 0.45, 4], [6, '3', 0.4, 2]] },
      ] },
    ],
    cascade: { inst: 'koto', de: 0.6, tous: 8 },
    salle: [0.15, 0.7], ambiance: 'ruisseau',
  },
  /* XII — Pollock, « Dripping ». Le retour en ré majeur : du jazz, et tous les instruments du voyage jetés sur la toile. */
  {
    nom: 'Pollock', ton: 'D', penta: MAJEUR, bpm: 96, temps: 4, div: 3,
    cellules: { LC: [[0, 8], [8, 4]], P: [[0, 9]], T: [[0, 3], [3, 3], [6, 5]] },
    accords: ['Dmaj9', 'Gmaj7', 'Dmaj9', 'Gmaj7', 'Bm9', 'E9', 'Em9', 'A13sus', 'Dmaj9', 'Gmaj7', 'F#m7', 'B7', 'Gmaj7', 'Bm7', 'Gm6', 'D6/9'],
    fenetres: [[36, 47], [52, 66]],
    chant: { inst: 'vibraphone', base: 62, double: { inst: 'harpe', de: 0.75, octave: 12, gain: 0.7 } },
    voix: [
      { inst: 'contrebasse', de: 0.08, gain: 0.8, motifs: [
        { de: 0, m: [[0, 'B', 0.8, 5], [6, 'Q', 0.6, 5]] },
        { de: 0.3, m: [[0, 'B', 0.8, 3], [3, 'T', 0.6, 3], [6, 'Q', 0.66, 3], [9, 'P', 0.6, 3]] },
      ] },
      { inst: 'rhodes', de: 0.2, gain: 0.6, motifs: [
        { de: 0, m: [[0, 'R012', 0.5, 4]] },
        { de: 0.45, m: [[0, 'R012', 0.5, 4], [5, 'R123', 0.44, 3], [9, 'R012', 0.36, 2]] },
      ] },
    ],
    perc: { de: 0.25, m: [[3, 'balai', 0.24], [9, 'balai', 0.27], [0, 'tape', 0.2], [3, 'tape', 0.16], [5, 'tape', 0.12], [6, 'tape', 0.2], [9, 'tape', 0.16], [11, 'tape', 0.12]] },
    nappe: { de: 0.7, gain: 0.5 },
    drips: { de: 0.2, insts: ['harpe', 'koto', 'kalimba', 'marimba', 'pizz', 'handpan', 'celesta'] },
    salle: [0.35, 0.35], ambiance: null,
  },
];

// Épilogue : le thème une dernière fois, à la harpe seule. En majeur devant l'exposition complète,
// en mineur et inachevé quand la toile s'est effacée.
export const EPILOGUE = {
  nom: 'Épilogue', ton: 'D', penta: MAJEUR, bpm: 56, temps: 3, div: 2,
  cellules: { LC: [[0, 4], [4, 2]], P: [[0, 6]], T: [[0, 2], [2, 2], [4, 2]] },
  accords: ['Dmaj7', 'Gmaj7', 'Dmaj9', 'Gmaj7', 'Bm7', 'Gmaj9', 'Em7', 'A7sus4', 'Dmaj7', 'Gmaj7', 'Dmaj9', 'F#m7', 'Gmaj9', 'Bm7', 'A7sus4', 'D6/9'],
  fenetres: [[36, 47], [50, 64]],
  chant: { inst: 'harpe', base: 62 },
  voix: [{ inst: 'harpe', de: 0, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.7, 6], [2, 'R12', 0.42, 4]] }] }],
  salle: [0.2, 0.7], ambiance: null,
};
export const EPILOGUE_MINEUR = {
  ...EPILOGUE, nom: 'Épilogue mineur', penta: [0, 2, 3, 7, 8], bpm: 50,
  accords: ['Dmadd9', 'Bbmaj7', 'Dm', 'Bbmaj7', 'Gm7', 'Bbmaj7', 'Gm7', 'A7sus4', 'Dmadd9', 'Bbmaj7', 'Dm', 'Fmaj7', 'Bbmaj7', 'Dm/A', 'A7sus4', 'Dm'],
};

/* -------------------------------------------------------------------------- */
/*  Mise en forme pour le moteur                                               */
/* -------------------------------------------------------------------------- */

// Le thème dans un tableau : par mesure, la liste des notes { pas, duree, midi, rang, lie }.
// rang 0 : les piliers (une note toutes les quatre mesures, et la dernière) ; rang 1 : le premier
// temps de chaque mesure ; rang 2 : tout le reste. La toile vierge n'en fait entendre que les
// piliers ; la mélodie se remplit à mesure qu'on la peint.
function chanter(t) {
  const ton = classe(t.ton);
  return THEME.map(([type, ...degres], mes) => degres.map((d, k) => {
    const [rangGamme, oct] = DEGRE[d], [pas, duree] = t.cellules[type][k];
    return {
      pas, duree,
      midi: t.chant.base + (t.penta[rangGamme] - t.penta[0]) + oct,
      rang: k > 0 ? 2 : (mes % 4 === 0 || mes === 15) ? 0 : 1,
      lie: k < degres.length - 1 && pas + duree >= t.cellules[type][k + 1][0],   // la note suivante s'enchaîne sans reprise d'archet ni de souffle
      cellule: type,
      ton,
    };
  }));
}

function preparer(t) {
  const [fb, fv] = t.fenetres;
  return {
    ...t,
    pasParMesure: t.temps * t.div,
    dureePas: 60 / t.bpm / t.div,
    harmonie: disposer(t.accords, fb, fv),
    melodie: chanter(t),
    tonique: classe(t.ton),
  };
}

const prets = new Map();
// Le tableau i, prêt à jouer ; `suite` vaut true pour sa seconde partie (la lumière de Turner)
export function partition(i, suite = false) {
  const cle = `${i}:${suite ? 1 : 0}`;
  let p = prets.get(cle);
  if (!p) {
    const src = i === 'epilogue' ? EPILOGUE : i === 'epilogue-mineur' ? EPILOGUE_MINEUR : TABLEAUX[Math.min(i, TABLEAUX.length - 1)];
    const { suite: s, ...base } = src;
    p = preparer(suite && s ? { ...base, ...s } : base);
    p.aSuite = s ? s.de : null;
    prets.set(cle, p);
  }
  return p;
}
