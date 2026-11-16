// partition.js — La musique du voyage : un air, et douze façons de le rêver.
//
// L'air tient en huit mesures (partie A) : trois notes qui montent, une note longue, un petit
// tour, et la même figure reprise plus bas, puis plus haut. Une seconde partie de huit mesures
// (B) lui répond. Il est écrit en degrés de la gamme (1 à 7) : chaque tableau dit quelle gamme
// est la sienne, si bien que le même air devient majeur chez Monet, mineur dans la nuit de
// Van Gogh, japonais chez Hokusai. Le rythme, lui, ne change jamais : c'est lui qu'on retient.
//
// Le plan des tonalités raconte le voyage : on part de ré majeur, on s'éloigne, et l'on revient en
// ré majeur pour Pollock.

/* -------------------------------------------------------------------------- */
/*  L'air                                                                      */
/* -------------------------------------------------------------------------- */

// Grille de croches : huit pas par mesure. Une note : [pas, durée, degré] ; 8 et 9 sont les
// degrés 1 et 2 de l'octave au-dessus.
const AIR = {
  A: [
    [[0, 3, 6], [3, 1, 5], [4, 2, 3], [6, 2, 5]],                 // la — sol mi — sol
    [[0, 5, 2], [5, 1, 2], [6, 1, 3], [7, 1, 4]],                 // ré ——          ré mi fa
    [[0, 3, 5], [3, 1, 3], [4, 2, 2], [6, 2, 3]],                 // sol — mi ré — mi
    [[0, 5, 1], [5, 1, 3], [6, 1, 4], [7, 1, 5]],                 // do ——          mi fa sol
    [[0, 3, 6], [3, 1, 5], [4, 2, 3], [6, 2, 5]],                 // la — sol mi — sol
    [[0, 3, 7], [3, 1, 6], [4, 2, 5], [6, 2, 9]],                 // si — la sol — ré'
    [[0, 4, 8], [4, 2, 5], [6, 2, 3]],                            // do' —— sol — mi
    [[0, 5, 1]],                                                  // do ——
  ],
  B: [
    [[0, 4, 8], [4, 2, 7], [6, 2, 6]],                            // do' —— si la
    [[0, 6, 5], [6, 2, 3]],                                       // sol ——— mi
    [[0, 4, 6], [4, 2, 5], [6, 2, 4]],                            // la —— sol fa
    [[0, 5, 3], [5, 1, 5], [6, 1, 6], [7, 1, 7]],                 // mi ——          sol la si
    [[0, 4, 8], [4, 2, 7], [6, 2, 6]],                            // do' —— si la
    [[0, 6, 5], [6, 2, 7]],                                       // sol ——— si
    [[0, 6, 6], [6, 2, 8]],                                       // la ——— do'
    [[0, 5, 9]],                                                  // ré' ——
  ],
  // la levée : trois croches à la fin de la mesure qui précède la partie
  levee: { A: [[5, 1, 3], [6, 1, 4], [7, 1, 5]], B: [[5, 1, 5], [6, 1, 6], [7, 1, 7]] },
};

// Nuances de la phrase, mesure par mesure : elle enfle vers la sixième, puis se pose
export const NUANCES = [0.9, 0.86, 0.92, 0.86, 0.94, 1.02, 1.0, 0.86];

/* -------------------------------------------------------------------------- */
/*  Accords                                                                    */
/* -------------------------------------------------------------------------- */

const NOTES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NOMS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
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
  'm7': [3, 10, 7, 0], 'm9': [3, 10, 2, 7], 'm6': [3, 9, 7, 0], 'madd9': [3, 2, 7, 0], 'm7b5': [3, 6, 10, 0],
  '7': [4, 10, 7, 0], '9': [4, 10, 2, 7], '7sus4': [5, 10, 7, 0], '9sus4': [5, 10, 2, 7],
  'in': [1, 5, 6, 0],        // gamme « in » : la, si bémol, ré, mi bémol au-dessus de la
  'hira': [1, 5, 7, 0],      // hirajoshi : mi, fa, la, si
};
const SYMBOLE = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/;

function lireAccord(sym) {
  const m = SYMBOLE.exec(sym), q = QUALITES[m[2]];
  if (!q) throw new Error(`accord inconnu : ${sym}`);
  const fond = classe(m[1]);
  return { sym, fond, basse: m[3] ? classe(m[3]) : fond, classes: q.map((i) => (fond + i) % 12), tierce: q[0] };
}

// Transpose une suite d'accords écrite en do (ou en la mineur) dans un autre ton
function transposer(syms, ton) {
  const d = classe(ton);
  return syms.map((sym) => {
    const m = SYMBOLE.exec(sym);
    return NOMS[(classe(m[1]) + d) % 12] + m[2] + (m[3] ? '/' + NOMS[(classe(m[3]) + d) % 12] : '');
  });
}

// Dispose les accords : la basse dans sa fenêtre, quatre voix dans la leur, chacune au plus près
// de l'accord précédent (les voix bougent peu, comme sous les doigts d'un pianiste)
function disposer(syms, fenBasse, fenVoix) {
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
    prec = { sym, b, v, tierce: a.tierce };
    out.push(prec);
  }
  return out;
}

// Les deux harmonisations de base, écrites en do majeur et en la mineur.
// Majeur : la « route royale » (IV, V, iii, vi), qui avance sans jamais se poser avant la fin.
const MAJEUR = {
  A: ['Fmaj9', 'G', 'Em7', 'Am7', 'Fmaj9', 'G', 'C6/9', 'C6/9'],
  B: ['Am7', 'Em7', 'F6/9', 'Cmaj7', 'Am7', 'Em7', 'Fmaj9', 'G'],
};
const MINEUR = {
  A: ['Dm7', 'Em7', 'C6/9', 'F6/9', 'Dm7', 'Em7', 'Am7', 'Amadd9'],
  B: ['F6/9', 'C', 'Dm7', 'Am7', 'F6/9', 'C', 'Dm7', 'Em7'],
};
const majeur = (ton) => ({ A: transposer(MAJEUR.A, ton), B: transposer(MAJEUR.B, ton) });
const mineur = (ton) => ({ A: transposer(MINEUR.A, NOMS[(classe(ton) + 3) % 12]), B: transposer(MINEUR.B, NOMS[(classe(ton) + 3) % 12]) });

/* -------------------------------------------------------------------------- */
/*  Les douze tableaux                                                         */
/* -------------------------------------------------------------------------- */

// Champs d'un tableau :
//   ton, gamme      tonique et gamme : les sept degrés de l'air, en demi-tons au-dessus de la tonique
//   bpm, ternaire   tempo de la noire ; ternaire : les croches sont balancées (trois pas par temps)
//   accords         { A, B } : huit mesures chacune
//   chant           qui joue l'air : instrument, note du degré 1, doublure éventuelle
//   voix            l'accompagnement : chaque voix entre quand la toile est peinte à `de`
//                   motif : [pas, source, force, durée] ; sources : B basse, Q sa quinte, T sa tierce,
//                   P note d'approche de la mesure suivante, 0-3 voix de l'accord (grave → aigu),
//                   R012 accord égrené
//   perc            percussions : [pas, nom, force]
//   nappe           la nappe tenue : entrée, niveau, trémolo éventuel
//   niveau          correction de volume du tableau
//   salle           part de réverbération courte et longue
//   ambiance        le lieu
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 10];

// Main gauche du piano : d'abord la basse et une note ; puis un balancement en noires ; puis des croches
const MAIN_GAUCHE = [
  { de: 0, m: [[0, 'B', 0.5, 8], [4, '1', 0.3, 4]] },
  { de: 0.45, m: [[0, 'B', 0.52, 8], [2, '1', 0.3, 3], [4, '2', 0.34, 3], [6, '1', 0.28, 2]] },
  { de: 0.75, m: [[0, 'B', 0.54, 8], [1, '0', 0.24, 3], [2, '1', 0.3, 3], [3, '2', 0.32, 3], [4, '3', 0.34, 4], [5, '2', 0.28, 3], [6, '1', 0.3, 2], [7, '2', 0.26, 1]] },
];

export const TABLEAUX = [
  /* I — Monet, « Jardin d'eau ». L'air naît : un piano seul. */
  {
    nom: 'Monet', ton: 'D', gamme: MAJ, bpm: 76, accords: majeur('D'), fenetres: [[38, 49], [50, 64]],
    chant: { inst: 'piano', base: 62, double: { inst: 'piano', de: 0.75, octave: 12, gain: 0.3 } },
    voix: [{ inst: 'piano', de: 0.2, gain: 0.7, motifs: MAIN_GAUCHE }],
    nappe: { de: 0.35, gain: 0.5 },
    gouttes: { de: 0.1, chance: 0.1 },
    salle: [0.2, 0.6], ambiance: 'eau',
  },
  /* II — Klimt, « Sous-bois d'or ». Le même air, plus chaud : une guitare accompagne le piano. */
  {
    nom: 'Klimt', ton: 'G', gamme: MAJ, bpm: 80, accords: majeur('G'), fenetres: [[38, 49], [50, 64]],
    chant: { inst: 'piano', base: 67 },
    voix: [{ inst: 'guitare', de: 0.2, gain: 0.7, motifs: [
      { de: 0, m: [[0, 'B', 0.6, 6], [4, 'R12', 0.36, 3]] },
      { de: 0.45, m: [[0, 'B', 0.62, 4], [2, 'R12', 0.36, 2], [4, '0', 0.4, 3], [6, 'R12', 0.34, 2]] },
    ] }],
    nappe: { de: 0.35, gain: 0.5 },
    salle: [0.25, 0.5], ambiance: 'feuilles',
  },
  /* III — Van Gogh, « Nuit tourbillonnante ». L'air passe en mineur ; un violoncelle le double dans le grave. */
  {
    nom: 'Van Gogh', ton: 'E', gamme: MIN, bpm: 66, accords: mineur('E'), fenetres: [[38, 49], [50, 64]],
    chant: { inst: 'piano', base: 64, double: { inst: 'violoncelle', de: 0.6, octave: -12, gain: 0.7 } },
    voix: [{ inst: 'piano', de: 0.2, gain: 0.7, motifs: MAIN_GAUCHE }],
    nappe: { de: 0.35, gain: 0.55 },
    salle: [0.15, 0.7], ambiance: 'nuit',
  },
  /* IV — Seurat, « Dimanche en pointillés ». Des points : l'air passe note à note du marimba aux pizzicati. */
  {
    nom: 'Seurat', niveau: 1.4, ton: 'A', gamme: MAJ, bpm: 92, accords: majeur('A'), fenetres: [[40, 51], [52, 66]],
    chant: { inst: ['marimba', 'pizz'], base: 69 },
    voix: [
      { inst: 'pizz', de: 0.2, gain: 0.7, pan: 0.4, motifs: [
        { de: 0, m: [[1, '1', 0.5, 1], [5, '2', 0.5, 1]] },
        { de: 0.45, m: [[1, '1', 0.5, 1], [3, '3', 0.45, 1], [5, '2', 0.5, 1], [7, '3', 0.4, 1]] },
      ] },
      { inst: 'contrebasse', de: 0.3, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.8, 3], [4, 'Q', 0.6, 3]] }] },
    ],
    perc: { de: 0.45, elan: 0.6, m: [[2, 'bois', 0.3], [6, 'bois', 0.36], [7, 'bois', 0.18]] },
    nappe: { de: 0.7, gain: 0.4 },
    salle: [0.35, 0.3], ambiance: 'eau',
  },
  /* V — Hokusai, « La grande vague ». Le Japon : l'air au koto, sur la gamme « in », devant la mer. */
  {
    nom: 'Hokusai', ton: 'D', gamme: [0, 1, 5, 5, 7, 8, 12], bpm: 66, fenetres: [[38, 49], [55, 69]],
    accords: { A: ['Gm', 'Eb', 'Eb', 'Dsus4', 'Gm', 'Eb', 'Dsus4', 'D5'], B: ['Gm', 'Dsus4', 'Gm', 'Eb', 'Gm', 'Dsus4', 'Gm', 'Ain'] },
    chant: { inst: 'koto', base: 62, double: { inst: 'shakuhachi', de: 0.55, octave: 0, gain: 0.5 } },
    voix: [{ inst: 'koto', de: 0.2, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.75, 8]] }, { de: 0.5, m: [[0, 'B', 0.8, 8], [4, 'Q', 0.5, 4]] }] }],
    cascade: { inst: 'koto', de: 0.5, tous: 4 },
    perc: { de: 0.5, m: [[0, 'tambour', 0.5]], tous: 4 },
    salle: [0.15, 0.7], ambiance: 'mer',
  },
  /* VI — Munch, « Ciel de feu ». La même tonique s'assombrit : mode phrygien, nappe qui tremble. */
  {
    nom: 'Munch', niveau: 0.85, ton: 'D', gamme: [0, 1, 3, 5, 7, 8, 10], bpm: 60, fenetres: [[38, 49], [50, 64]],
    accords: { A: ['Gm7', 'Am7b5', 'F7', 'Bbmaj7', 'Gm7', 'Am7b5', 'Dm', 'D5'], B: ['Bb6/9', 'Dm', 'Gm7', 'Dm', 'Bb6/9', 'Dm7', 'Gm7', 'Eb'] },
    chant: { inst: 'piano', base: 62, double: { inst: 'violoncelle', de: 0.45, octave: -12, gain: 0.8 } },
    voix: [
      { inst: 'piano', de: 0.2, gain: 0.65, motifs: [{ de: 0, m: [[0, 'B', 0.5, 8], [4, '1', 0.28, 4]] }] },
      { inst: 'contrebasse', de: 0.4, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.8, 8]] }] },
    ],
    perc: { de: 0.4, m: [[0, 'coeur', 0.5], [0.6, 'coeur', 0.34], [4, 'coeur', 0.42], [4.6, 'coeur', 0.28]] },
    nappe: { de: 0.3, gain: 0.55, tremolo: 0.5 },
    salle: [0.15, 0.7], ambiance: 'vent',
  },
  /* VII — Kandinsky, « Composition sonore ». La couleur revient : mode lydien, vibraphone, piano électrique. */
  {
    nom: 'Kandinsky', niveau: 1.25, ton: 'Bb', gamme: [0, 2, 4, 6, 7, 9, 11], bpm: 96, fenetres: [[38, 49], [53, 67]],
    accords: { A: ['Gm7', 'C/Bb', 'Dm7', 'Gm7', 'Bb6/9', 'C9sus4', 'Bb6/9', 'Bb6/9'], B: ['Gm7', 'Dm7', 'C/Bb', 'Bb6/9', 'Gm7', 'Dm7', 'Gm7', 'C9sus4'] },
    chant: { inst: 'vibraphone', base: 70 },
    voix: [
      { inst: 'rhodes', de: 0.2, gain: 0.7, motifs: [
        { de: 0, m: [[0, 'R012', 0.55, 3]] },
        { de: 0.45, m: [[0, 'R012', 0.58, 3], [3, 'R123', 0.48, 2]] },
        { de: 0.7, m: [[0, 'R012', 0.58, 3], [3, 'R123', 0.48, 2], [6, 'R012', 0.4, 2]] },
      ] },
      { inst: 'contrebasse', de: 0.3, gain: 0.75, motifs: [{ de: 0, m: [[0, 'B', 0.8, 3], [5, 'Q', 0.6, 3]] }] },
    ],
    perc: { de: 0.45, elan: 0.5, m: [[2, 'bois', 0.3], [6, 'bois', 0.32], [1, 'tape', 0.16], [3, 'tape', 0.2], [5, 'tape', 0.16], [7, 'tape', 0.22]] },
    formes: { inst: 'marimba', de: 0.5, chance: 0.3 },
    salle: [0.35, 0.25], ambiance: null,
  },
  /* VIII — Turner, « Lumière et tempête ». L'orage en ré mineur ; à mi-toile, la lumière perce en fa majeur. */
  {
    nom: 'Turner', niveau: 0.85, ton: 'D', gamme: MIN, bpm: 63, accords: mineur('D'), fenetres: [[38, 49], [50, 64]],
    chant: { inst: 'piano', base: 62, double: { inst: 'violoncelle', de: 0.3, octave: -12, gain: 0.8 } },
    voix: [
      { inst: 'piano', de: 0.2, gain: 0.65, motifs: [{ de: 0, m: [[0, 'B', 0.55, 8], [4, 'B', 0.36, 4]] }] },
      { inst: 'contrebasse', de: 0.2, gain: 0.8, motifs: [{ de: 0, m: [[0, 'B', 0.8, 8]] }] },
    ],
    perc: { de: 0.25, m: [[0, 'tambour', 0.42]], tous: 2 },
    nappe: { de: 0.1, gain: 0.5, tremolo: 0.45 },
    salle: [0.1, 0.8], ambiance: 'pluie',
    suite: {
      de: 0.55, ton: 'F', gamme: MAJ, accords: majeur('F'), fenetres: [[36, 47], [53, 67]],
      chant: { inst: 'piano', base: 65, double: { inst: 'flute', de: 0, octave: 0, gain: 0.5 } },
      voix: [{ inst: 'piano', de: 0, gain: 0.7, motifs: [MAIN_GAUCHE[2]] }],
      perc: null,
      nappe: { de: 0, gain: 0.6 },
      ambiance: 'eclaircie',
    },
  },
  /* IX — Matisse, « Papiers découpés ». La danse : l'air balancé, au handpan, avec guitare et tambours. */
  {
    nom: 'Matisse', niveau: 1.1, ton: 'C', gamme: MAJ, bpm: 100, ternaire: true, accords: majeur('C'), fenetres: [[36, 47], [52, 66]],
    chant: { inst: 'handpan', base: 60 },
    voix: [
      { inst: 'guitare', de: 0.2, gain: 0.75, motifs: [
        { de: 0, m: [[0, 'B', 0.8, 5], [6, 'R12', 0.45, 3]] },
        { de: 0.45, m: [[0, 'B', 0.85, 4], [2, 'R12', 0.45, 2], [4, '3', 0.42, 2], [6, 'Q', 0.62, 4], [8, 'R12', 0.45, 2], [10, '3', 0.42, 2]] },
      ] },
      { inst: 'contrebasse', de: 0.35, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.8, 5], [6, 'Q', 0.6, 5]] }] },
    ],
    perc: { de: 0.4, m: [[0, 'tambour', 0.5], [6, 'tambour', 0.36], [3, 'tambourin', 0.3], [9, 'tambourin', 0.36], [10, 'tambourin', 0.2],
      [2, 'graines', 0.16], [5, 'graines', 0.2], [8, 'graines', 0.16], [11, 'graines', 0.2]] },
    nappe: { de: 0.7, gain: 0.45 },
    salle: [0.35, 0.3], ambiance: null,
  },
  /* X — Klee, « Cité de carreaux ». Une boîte à musique : l'air à la kalimba, en mode dorien. */
  {
    nom: 'Klee', niveau: 1.4, ton: 'A', gamme: [0, 2, 3, 5, 7, 9, 10], bpm: 88, fenetres: [[45, 56], [57, 71]],
    accords: { A: ['D9', 'Em7', 'C6/9', 'Fmaj7', 'D9', 'Em7', 'Am7', 'Amadd9'], B: ['Am7', 'C6/9', 'D9', 'Am7', 'Am7', 'C6/9', 'D9', 'Em7'] },
    chant: { inst: 'kalimba', base: 69 },
    voix: [
      { inst: 'celesta', de: 0.2, gain: 0.45, motifs: [
        { de: 0, m: [[0, '0', 0.5, 2], [2, '2', 0.42, 2], [4, '1', 0.42, 2], [6, '2', 0.4, 2]] },
        { de: 0.5, m: [[0, '0', 0.5, 2], [1, '2', 0.38, 2], [2, '1', 0.44, 2], [3, '3', 0.38, 2], [4, '0', 0.46, 2], [5, '2', 0.38, 2], [6, '1', 0.42, 2], [7, '3', 0.38, 2]] },
      ] },
      { inst: 'pizz', de: 0.3, gain: 0.65, motifs: [{ de: 0, m: [[0, 'B', 0.7, 4]] }] },
    ],
    perc: { de: 0.35, m: [[0, 'bois', 0.14], [2, 'bois', 0.1], [4, 'bois', 0.1], [6, 'bois', 0.1]] },
    nappe: { de: 0.7, gain: 0.4 },
    salle: [0.4, 0.3], ambiance: null,
  },
  /* XI — Kōrin, « Paravent d'or ». Le calme avant la fin : l'air au koto seul, sur la gamme hirajoshi. */
  {
    nom: 'Kōrin', niveau: 1.6, ton: 'A', gamme: [0, 2, 3, 7, 7, 8, 12], bpm: 58, fenetres: [[40, 51], [52, 66]],
    accords: { A: ['F', 'Ehira', 'Am', 'Am', 'F', 'F', 'Am', 'A5'], B: ['F', 'Am', 'F', 'Am', 'F', 'Am', 'F', 'Ehira'] },
    chant: { inst: 'koto', base: 57 },
    voix: [{ inst: 'koto', de: 0.2, gain: 0.7, motifs: [{ de: 0, m: [[0, 'B', 0.75, 8]] }, { de: 0.5, m: [[0, 'B', 0.78, 8], [4, 'Q', 0.42, 4]] }] }],
    cascade: { inst: 'koto', de: 0.6, tous: 8 },
    salle: [0.15, 0.7], ambiance: 'ruisseau',
  },
  /* XII — Pollock, « Dripping ». Le retour en ré majeur : l'air balancé comme un jazz, et tous les instruments du voyage. */
  {
    nom: 'Pollock', ton: 'D', gamme: MAJ, bpm: 104, ternaire: true, accords: majeur('D'), fenetres: [[38, 49], [52, 66]],
    chant: { inst: 'piano', base: 62, double: { inst: 'vibraphone', de: 0.5, octave: 0, gain: 0.6 } },
    voix: [
      { inst: 'contrebasse', de: 0.2, gain: 0.8, motifs: [
        { de: 0, m: [[0, 'B', 0.8, 5], [6, 'Q', 0.6, 5]] },
        { de: 0.45, m: [[0, 'B', 0.8, 3], [3, 'T', 0.6, 3], [6, 'Q', 0.66, 3], [9, 'P', 0.6, 3]] },
      ] },
      { inst: 'rhodes', de: 0.3, gain: 0.6, motifs: [
        { de: 0, m: [[0, 'R012', 0.5, 4]] },
        { de: 0.55, m: [[0, 'R012', 0.5, 4], [5, 'R123', 0.44, 3], [9, 'R012', 0.36, 2]] },
      ] },
    ],
    perc: { de: 0.3, m: [[3, 'balai', 0.24], [9, 'balai', 0.27], [0, 'tape', 0.2], [3, 'tape', 0.16], [5, 'tape', 0.12], [6, 'tape', 0.2], [9, 'tape', 0.16], [11, 'tape', 0.12]] },
    nappe: { de: 0.7, gain: 0.45 },
    drips: { de: 0.3, insts: ['koto', 'kalimba', 'marimba', 'pizz', 'handpan', 'guitare'] },
    salle: [0.35, 0.35], ambiance: null,
  },
];

// Épilogue : l'air une dernière fois, au piano seul. En majeur devant l'exposition complète, en
// mineur et laissé en suspens quand la toile s'est effacée.
const EPILOGUE = {
  nom: 'Épilogue', ton: 'D', gamme: MAJ, bpm: 66, accords: majeur('D'), fenetres: [[38, 49], [50, 64]],
  chant: { inst: 'piano', base: 62 },
  voix: [{ inst: 'piano', de: 0, gain: 0.7, motifs: [MAIN_GAUCHE[0]] }],
  salle: [0.2, 0.7], ambiance: null,
};
const EPILOGUE_MINEUR = { ...EPILOGUE, nom: 'Épilogue mineur', gamme: MIN, bpm: 60, accords: mineur('D') };

/* -------------------------------------------------------------------------- */
/*  Mise en forme pour le moteur                                               */
/* -------------------------------------------------------------------------- */

// Croches balancées : sur une grille de trois pas par temps, la seconde croche tombe au troisième pas
const balance = (pas) => Math.floor(pas / 2) * 3 + (pas % 2 ? 2 : 0);

// Hauteur d'un degré : 1 est la tonique, 8 son octave, 0 la note juste en dessous, -1 celle d'avant...
// Un demi (6.5) hausse le degré d'un demi-ton : c'est ainsi que s'écrivent les notes étrangères à la gamme.
const hauteur = (t, degre, base = t.chant.base) => {
  const d = Math.floor(degre) - 1;
  return base + t.gamme[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7) + (degre % 1 ? 1 : 0);
};

// L'air dans un tableau. Chaque note : { pas, duree, midi, rang, lie }.
// rang 0 : l'accroche (la levée, une mesure, et la note longue qui suit), telle qu'elle revient aux
// mesures 1 et 5 : c'est tout ce qu'on entend sur une toile à peine peinte ; rang 1 : le reste.
function chanter(t, air = AIR) {
  const note = ([pas, duree, degre], rang) => {
    const p0 = t.ternaire ? balance(pas) : pas, p1 = t.ternaire ? balance(pas + duree) : pas + duree;
    return { pas: p0, duree: p1 - p0, midi: hauteur(t, degre), rang };
  };
  const lier = (notes) => notes.forEach((n, k) => { n.lie = k < notes.length - 1 && n.pas + n.duree >= notes[k + 1].pas; });
  const partie = (nom) => (air[nom] || air.A).map((mes, m) => {
    // l'accroche : pour l'air du voyage, la figure des mesures 1 et 5 ; pour un air à l'essai, ses deux premières mesures
    const accroche = (k, pas) => nom === 'A' && (air === AIR
      ? m === 0 || m === 4 || ((m === 1 || m === 5) && k === 0) || (m === 3 && pas >= 5)
      : m < 2);
    const notes = mes.map((n, k) => note(n, accroche(k, n[0]) ? 0 : 1));
    lier(notes);
    return notes;
  });
  const levee = (nom) => { const notes = ((air.levee || {})[nom] || []).map((n) => note(n, nom === 'A' ? 0 : 1)); lier(notes); return notes; };
  return { A: partie('A'), B: partie('B'), levee: { A: levee('A'), B: levee('B') } };
}

function preparer(t, air) {
  const [fb, fv] = t.fenetres;
  const h = disposer([...t.accords.A, ...t.accords.B], fb, fv);
  return {
    ...t,
    pasParMesure: t.ternaire ? 12 : 8,
    dureePas: 60 / t.bpm / (t.ternaire ? 3 : 2),
    harmonie: { A: h.slice(0, 8), B: h.slice(8) },
    air: chanter(t, air),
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

/* -------------------------------------------------------------------------- */
/*  Airs à l'essai (essai.html)                                                */
/* -------------------------------------------------------------------------- */

// D'autres mélodies, pour choisir à l'oreille. Chacune a ses accords (écrits en do majeur), son
// tempo et sa main gauche ; elles se jouent dans le ton du premier tableau.
const croches = (degres) => degres.map((d, k) => [k, 1, d]);
const BALANCEMENT = [{ de: 0, m: [[0, 'B', 0.52, 8], [2, '1', 0.3, 3], [4, '2', 0.34, 3], [6, '1', 0.28, 2]] }];

export const AIRS = {
  berceuse: {
    nom: 'La berceuse', detail: 'l’air actuel : trois notes qui montent, une note longue, un petit tour',
    air: AIR, bpm: 76, accords: MAJEUR, fenetres: [[38, 49], [50, 64]], main: MAIN_GAUCHE,
  },
  // Une main gauche qui avance sans cesse (trois, trois, deux) sous un chant de notes longues
  elan: {
    nom: 'L’élan', detail: 'une main gauche qui roule sans s’arrêter, un chant large par-dessus',
    bpm: 88, fenetres: [[38, 49], [47, 59]],
    air: {
      A: [
        [[0, 6, 3], [6, 2, 2]], [[0, 6, 1], [6, 2, 2]], [[0, 4, 3], [4, 4, 5]], [[0, 8, 2]],
        [[0, 6, 3], [6, 2, 2]], [[0, 6, 1], [6, 2, -1]], [[0, 4, -2], [4, 4, 1]], [[0, 6, 2]],
      ],
      B: [
        [[0, 6, 6], [6, 2, 5]], [[0, 6, 3], [6, 2, 5]], [[0, 4, 6], [4, 4, 8]], [[0, 8, 7]],
        [[0, 6, 6], [6, 2, 5]], [[0, 6, 3], [6, 2, 2]], [[0, 4, 2], [4, 4, 5]], [[0, 8, 1]],
      ],
    },
    accords: { A: ['Am7', 'Fmaj9', 'C', 'G', 'Am7', 'Fmaj9', 'C', 'G'], B: ['Fmaj9', 'C', 'Am7', 'G', 'Fmaj9', 'C', 'G', 'C'] },
    main: [{ de: 0, m: [[0, 'B', 0.52, 3], [1, '1', 0.3, 2], [2, '2', 0.32, 2], [3, '0', 0.38, 3], [4, '1', 0.3, 2], [5, '2', 0.32, 2], [6, '0', 0.38, 2], [7, '1', 0.3, 1]] }],
  },
  // Une note brève puis une longue, lancée par un grand saut : un appel, repris de plus en plus haut
  appel: {
    nom: 'L’appel', detail: 'une note brève, un grand saut, une note longue : un appel repris de plus en plus haut',
    bpm: 72, fenetres: [[38, 49], [50, 64]],
    air: {
      A: [
        [[0, 2, 3], [2, 6, 8]], [[0, 2, 7], [2, 6, 5]], [[0, 2, 6], [2, 6, 10]], [[0, 2, 9], [2, 2, 8], [4, 4, 6]],
        [[0, 2, 3], [2, 6, 8]], [[0, 2, 7], [2, 6, 9]], [[0, 4, 10], [4, 2, 9], [6, 2, 8]], [[0, 8, 8]],
      ],
      B: [
        [[0, 2, 8], [2, 6, 6]], [[0, 2, 6], [2, 6, 4]], [[0, 2, 5], [2, 6, 3]], [[0, 8, 2]],
        [[0, 2, 8], [2, 6, 6]], [[0, 2, 6], [2, 6, 8]], [[0, 4, 7], [4, 4, 9]], [[0, 6, 9]],
      ],
    },
    accords: { A: ['C', 'G', 'Am7', 'Fmaj7', 'C', 'G', 'Fmaj9', 'C'], B: ['Am7', 'F6/9', 'C', 'G', 'Am7', 'F6/9', 'G', 'G'] },
    main: BALANCEMENT,
  },
  // Deux croches qui montent, un sommet tenu, trois notes qui redescendent : la figure tourne et grimpe
  ritournelle: {
    nom: 'La ritournelle', detail: 'vive, en mineur : une figure qui tourne et grimpe, comme un manège',
    bpm: 100, fenetres: [[38, 49], [45, 59]],
    air: {
      A: [
        [[0, 1, -1], [1, 1, 1], [2, 2, 3], [4, 1, 2], [5, 1, 1], [6, 2, 0]],
        [[0, 1, 1], [1, 1, 3], [2, 2, 5], [4, 1, 3], [5, 1, 2], [6, 2, 1]],
        [[0, 1, 0], [1, 1, 2], [2, 2, 5], [4, 1, 4], [5, 1, 3], [6, 2, 2]],
        [[0, 1, -1], [1, 1, 2], [2, 2, 4], [4, 2, 3], [6, 2, 2]],
        [[0, 1, -1], [1, 1, 1], [2, 2, 3], [4, 1, 2], [5, 1, 1], [6, 2, 0]],
        [[0, 1, 1], [1, 1, 3], [2, 2, 5], [4, 1, 3], [5, 1, 2], [6, 2, 1]],
        [[0, 1, 0], [1, 1, 2], [2, 2, 5], [4, 1, 4], [5, 1, 3], [6, 2, 2]],
        [[0, 2, 3], [2, 2, 2], [4, 4, 0]],
      ],
      B: [
        [[0, 3, 6], [3, 1, 5], [4, 4, 4]], [[0, 3, 5], [3, 1, 3], [4, 4, 1]], [[0, 3, 2], [3, 1, 3], [4, 4, 5]], [[0, 8, 3]],
        [[0, 3, 6], [3, 1, 5], [4, 4, 4]], [[0, 3, 5], [3, 1, 3], [4, 4, 1]], [[0, 3, 2], [3, 1, 1], [4, 4, 0]], [[0, 8, -1]],
      ],
    },
    accords: { A: ['Am', 'C', 'G', 'Dm7', 'Am', 'C', 'G', 'Em7'], B: ['F', 'C', 'G', 'Am', 'F', 'C', 'G', 'Am'] },
    main: [{ de: 0, m: [[0, 'B', 0.52, 2], [1, '1', 0.26, 1], [2, '2', 0.3, 1], [3, '1', 0.26, 1], [4, '0', 0.38, 2], [5, '1', 0.26, 1], [6, '2', 0.3, 1], [7, '1', 0.26, 1]] }],
  },
  // Une note qui ne bouge pas, et sous elle une ligne qui descend marche à marche : hypnotique
  vertige: {
    nom: 'Le vertige', detail: 'hypnotique : une note immobile, et sous elle une ligne qui descend sans fin',
    bpm: 66, fenetres: [[38, 49], [50, 64]],
    air: {
      A: [
        croches([3, 6, 2, 6, 1, 6, 0, 6]), croches([2, 5, 1, 5, 0, 5, -1, 5]), croches([1, 3, 0, 3, -1, 3, -2, 3]), croches([0, 2, -1, 2, -2, 2, -1, 2]),
        croches([3, 6, 2, 6, 1, 6, 0, 6]), croches([2, 5, 1, 5, 0, 5, -1, 5]), croches([1, 3, 0, 3, -1, 3, -2, 3]), croches([0, 2, -1, 2, -2, 2, -1, 2]),
      ],
      B: [
        croches([1, 6, 2, 6, 3, 6, 4, 6]), croches([0, 5, 1, 5, 2, 5, 3, 5]), croches([1, 6, 2, 6, 3, 6, 5, 6]), croches([0, 2, -1, 2, -2, 2, -1, 2]),
        croches([1, 6, 2, 6, 3, 6, 4, 6]), croches([0, 5, 1, 5, 2, 5, 3, 5]), croches([1, 6, 2, 6, 3, 6, 5, 6]), croches([0, 2, -1, 2, -2, 2, -1, 2]),
      ],
    },
    accords: { A: ['Fmaj7', 'C', 'Am', 'G', 'Fmaj7', 'C', 'Am', 'G'], B: ['Fmaj7', 'G', 'Am', 'G', 'Fmaj7', 'G', 'Am', 'G'] },
    main: [{ de: 0, m: [[0, 'B', 0.52, 8], [4, 'Q', 0.3, 4]] }],
  },
};

/* -------------------------------------------------------------------------- */
/*  « Le songe » : un morceau long, à la manière de C418                       */
/* -------------------------------------------------------------------------- */

// Ce n'est plus une boucle de huit mesures mais un morceau de trois minutes qui se déploie : une
// main gauche en arche qui tourne seule, puis l'air par-dessus ; il revient plus étoffé ; un pont
// où la main gauche se tait et pose des accords ; un sommet à l'octave ; un retour dépouillé ; une
// fin qui se défait, et du silence avant de recommencer.
//
// Ce qui fait la couleur : l'air redit les trois mêmes notes (mi, ré, do) sur le premier accord
// puis sur le quatrième, où elles ne veulent plus dire la même chose ; les accords gardent leur
// neuvième ; rien ne se résout avant le sommet.
//
// Tout est écrit en degrés de la gamme. Main gauche et accords : 1 est la tonique deux octaves
// sous celle de l'air.
const JEUX = {
  // accord : la basse, l'arche de huit croches de la main gauche, les quatre voix de la nappe
  I: { b: 1, arche: [1, 5, 9, 10, 12, 10, 9, 5], v: [12, 15, 16, 17] },
  IV: { b: 4, arche: [4, 8, 12, 13, 15, 13, 12, 8], v: [12, 13, 15, 17] },
  vi: { b: 6, arche: [6, 10, 12, 13, 15, 13, 12, 10], v: [12, 13, 15, 17] },
  V: { b: 5, arche: [5, 9, 11, 12, 15, 12, 11, 9], v: [11, 12, 15, 16] },
  iii: { b: 3, arche: [3, 7, 9, 10, 12, 10, 9, 7], v: [12, 14, 16, 17] },
  I3: { b: 3, arche: [3, 5, 8, 12, 15, 12, 8, 5], v: [12, 15, 16, 17] },
  // accords empruntés au mode mineur : ils assombrissent (iv) ou éclairent d'un coup (bVI, bVII)
  iv: { b: 4, arche: [4, 8, 9, 12.5, 15, 12.5, 9, 8], v: [11, 12.5, 15, 16] },
  bVI: { b: 5.5, arche: [5.5, 9.5, 12.5, 15, 16.5, 15, 12.5, 9.5], v: [9.5, 12.5, 15, 16.5] },
  bVII: { b: 6.5, arche: [6.5, 11, 13.5, 16, 13.5, 11, 13.5, 11], v: [11, 13.5, 16, 18] },
};
const TROIS = [[0, 3, 3], [3, 1, 2], [4, 4, 1]];                  // mi — ré do —— : la cellule de l'air
const SONGE = {
  bpm: 66,
  // une mesure : [accord, jeu de la main gauche, notes de l'air]
  parties: {
    intro: [['I', 'arche', []], ['I', 'arche', []], ['IV', 'arche', []], ['IV', 'arche', []]],
    A: [
      ['I', 'arche', TROIS], ['I', 'arche', [[0, 6, 5]]],
      ['IV', 'arche', TROIS], ['IV', 'arche', [[0, 6, 6]]],
      ['vi', 'arche', [[0, 3, 5], [3, 1, 4], [4, 4, 3]]], ['IV', 'arche', [[0, 6, 2]]],
      ['I', 'arche', [[0, 2, 1], [2, 2, 2], [4, 4, 3]]], ['V', 'arche', [[0, 6, 2]]],
    ],
    A2: [
      ['I', 'arche', TROIS], ['I', 'arche', [[0, 4, 5], [4, 4, 8]]],
      ['IV', 'arche', TROIS], ['IV', 'arche', [[0, 4, 6], [4, 4, 8]]],
      ['vi', 'arche', [[0, 3, 5], [3, 1, 4], [4, 4, 3]]], ['IV', 'arche', [[0, 4, 2], [4, 4, 6]]],
      ['IV', 'arche', [[0, 2, 1], [2, 2, 2], [4, 4, 3]]], ['I', 'arche', [[0, 8, 5]]],
    ],
    B: [
      ['vi', 'pose', [[0, 4, 8], [4, 2, 7], [6, 2, 6]]], ['iii', 'pose', [[0, 6, 5]]],
      ['IV', 'pose', [[0, 4, 6], [4, 2, 5], [6, 2, 4]]], ['I3', 'pose', [[0, 6, 3]]],
      ['vi', 'pose', [[0, 4, 8], [4, 2, 7], [6, 2, 6]]], ['iii', 'pose', [[0, 4, 5], [4, 4, 7]]],
      ['IV', 'pose', [[0, 4, 6], [4, 4, 8]]], ['V', 'pose', [[0, 6, 9]]],
    ],
    C: [
      ['IV', 'arche', [[0, 3, 10], [3, 1, 9], [4, 4, 8]]], ['V', 'arche', [[0, 4, 9], [4, 4, 12]]],
      ['vi', 'arche', [[0, 3, 10], [3, 1, 9], [4, 4, 8]]], ['I3', 'arche', [[0, 6, 12]]],
      ['IV', 'arche', [[0, 3, 13], [3, 1, 12], [4, 4, 10]]], ['V', 'arche', [[0, 6, 9]]],
      ['I', 'arche', [[0, 2, 8], [2, 2, 9], [4, 4, 10]]], ['I', 'arche', [[0, 8, 8]]],
    ],
    A3: [
      ['I', 'basse', TROIS], ['I', 'eparse', [[0, 6, 5]]],
      ['IV', 'basse', TROIS], ['IV', 'eparse', [[0, 6, 6]]],
      ['vi', 'basse', [[0, 3, 5], [3, 1, 4], [4, 4, 3]]], ['IV', 'eparse', [[0, 6, 2]]],
      ['IV', 'basse', [[0, 2, 1], [2, 2, 2], [4, 4, 3]]], ['I', 'pose', [[0, 8, 1]]],
    ],
    coda: [['IV', 'rien', [[0, 3, 10], [3, 1, 9], [4, 4, 8]]], ['IV', 'pose', [[0, 6, 6]]], ['I', 'pose', [[0, 8, 5]]], ['I', 'rien', []]],
    silence: [['I', 'rien', []], ['I', 'rien', []], ['I', 'rien', []], ['I', 'rien', []]],
  },
  forme: ['intro', 'A', 'A2', 'B', 'C', 'A3', 'coda', 'silence'],
  reprise: 1,                                                    // après le silence, on repart de A, sans l'introduction
  nappes: { intro: 0, A: 0, A2: 0.4, B: 0.6, C: 0.8, A3: 0.3, coda: 0.3, silence: 0 },
  lent: { A3: 1.05, coda: 1.12 },
};

// « L'aube » : une berceuse à trois temps, à la manière des pages tendres de Lena Raine. L'air monte
// par un arpège vers une note tenue ; le quatrième accord passe en mineur (la couleur douce-amère) ;
// au pont, deux accords venus d'ailleurs montent vers la tonique, comme un lever de jour.
const MONTEE = [[0, 3, -2], [3, 3, 1], [6, 6, 3]];               // la, — ré — fa♯ ———
const AUBE_A = [
  ['I', 'arche', MONTEE], ['iii', 'arche', [[0, 6, 5], [6, 3, 3], [9, 3, 2]]],
  ['IV', 'arche', [[0, 3, -1], [3, 3, 1], [6, 6, 3]]], ['iv', 'arche', [[0, 6, 2], [6, 6, 1]]],
  ['I', 'arche', MONTEE], ['vi', 'arche', [[0, 6, 5], [6, 3, 6], [9, 3, 5]]],
  ['IV', 'arche', [[0, 3, 4], [3, 3, 3], [6, 6, 2]]],
];
const AUBE = {
  bpm: 54, ternaire: true,
  parties: {
    intro: [['I', 'arche', []], ['IV', 'arche', []]],
    A: [...AUBE_A, ['I', 'arche', [[0, 9, 1]]]],
    A2: [...AUBE_A, ['V', 'arche', [[0, 9, 2]]]],
    B: [['bVI', 'pose', [[0, 6, 1], [6, 6, 2.5]]], ['bVII', 'pose', [[0, 6, 2], [6, 6, 4]]], ['I', 'arche', [[0, 9, 3]]], ['I', 'arche', [[0, 6, 5], [6, 6, 3]]]],
    C: [...AUBE_A, ['I', 'arche', [[0, 9, 1]]]],
    coda: [['IV', 'eparse', [[0, 3, -1], [3, 3, 1], [6, 6, 3]]], ['iv', 'pose', [[0, 6, 2], [6, 6, 1]]], ['I', 'pose', MONTEE], ['I', 'rien', []]],
    silence: [['I', 'rien', []], ['I', 'rien', []], ['I', 'rien', []]],
  },
  forme: ['intro', 'A', 'A2', 'B', 'C', 'coda', 'silence'], reprise: 1,
  nappes: { A2: 0.4, B: 0.6, C: 0.8, coda: 0.3 },
  lent: { coda: 1.1 },
};

// « Premiers pas » : plus allant, à la manière des thèmes d'élan de Lena Raine. La basse descend
// marche à marche sous une cellule qui monte en trois, trois, deux ; la même cellule revient sur un
// autre accord ; au pont, un accord emprunté ouvre la fenêtre juste avant le retour.
const PAS_JEUX = {
  I: { b: 8, arche: [8, 10, 12, 10, 8, 10, 12, 10], v: [12, 15, 16, 17] },
  V3: { b: 7, arche: [7, 9, 12, 9, 7, 9, 12, 9], v: [9, 12, 14, 16] },
  vi: { b: 6, arche: [6, 8, 10, 8, 6, 8, 10, 8], v: [12, 13, 15, 17] },
  IV: { b: 4, arche: [4, 8, 13, 8, 11, 8, 13, 8], v: [12, 13, 15, 17] },
  V: { b: 5, arche: [5, 9, 12, 9, 11, 9, 12, 9], v: [11, 12, 15, 16] },
  bVII: { b: 6.5, arche: [6.5, 11, 13.5, 11, 9, 11, 13.5, 11], v: [11, 13.5, 16, 18] },
};
const PAS_A = (jeu) => [
  ['I', jeu, [[0, 3, -2], [3, 3, 1], [6, 2, 3]]], ['V3', jeu, [[0, 4, 2], [4, 2, 1], [6, 2, 0]]],
  ['vi', jeu, [[0, 3, -1], [3, 3, 1], [6, 2, 3]]], ['IV', jeu, [[0, 6, 2], [6, 2, 1]]],
  ['I', jeu, [[0, 3, 1], [3, 3, 3], [6, 2, 5]]], ['V3', jeu, [[0, 4, 6], [4, 2, 5], [6, 2, 2]]],
  ['IV', jeu, [[0, 3, 3], [3, 3, 2], [6, 2, 1]]],
];
const PAS = {
  bpm: 92, jeux: PAS_JEUX,
  parties: {
    intro: [['I', 'arche', []], ['V3', 'arche', []], ['vi', 'arche', []], ['IV', 'arche', []]],
    A: [...PAS_A('arche'), ['V', 'arche', [[0, 6, 2]]]],
    A2: [...PAS_A('arche'), ['I', 'arche', [[0, 8, 1]]]],
    B: [
      ['IV', 'arche', [[0, 6, 3], [6, 2, 2]]], ['V', 'arche', [[0, 6, 2], [6, 2, 3]]], ['vi', 'arche', [[0, 8, 5]]], ['vi', 'arche', [[0, 3, 3], [3, 3, 2], [6, 2, 1]]],
      ['IV', 'arche', [[0, 6, 3], [6, 2, 5]]], ['V', 'arche', [[0, 6, 6], [6, 2, 5]]], ['bVII', 'arche', [[0, 4, 4], [4, 4, 2]]], ['V', 'arche', [[0, 6, 2]]],
    ],
    C: [...PAS_A('arche'), ['I', 'arche', [[0, 8, 1]]]],
    A3: [...PAS_A('eparse'), ['I', 'pose', [[0, 8, 1]]]],
    coda: [['IV', 'eparse', [[0, 3, 3], [3, 3, 2], [6, 2, 1]]], ['I', 'pose', [[0, 8, 1]]], ['I', 'rien', []], ['I', 'rien', []]],
    silence: [['I', 'rien', []], ['I', 'rien', []]],
  },
  forme: ['intro', 'A', 'A2', 'B', 'C', 'A3', 'coda', 'silence'], reprise: 1,
  nappes: { A2: 0.4, B: 0.6, C: 0.8, A3: 0.3, coda: 0.3 },
  lent: { A3: 1.06, coda: 1.12 },
};

// « La dérive » : le plus dépouillé, au plus près de C418. Des accords posés, et par-dessus deux
// notes seulement, lancées après un silence, auxquelles répond une note longue. Presque rien, et
// beaucoup d'air entre les choses.
const DERIVE_A = (jeu) => [
  ['I', jeu, [[2, 2, 3], [4, 4, 5]]], ['IV', jeu, [[0, 6, 3]]], ['I', jeu, [[2, 2, 3], [4, 4, 6]]], ['IV', jeu, [[0, 6, 5]]],
  ['vi', jeu, [[2, 2, 1], [4, 4, 3]]], ['IV', jeu, [[0, 6, 2]]], ['iv', jeu, [[2, 2, 1], [4, 4, 2]]], ['I', jeu, [[0, 8, 1]]],
];
const DERIVE = {
  bpm: 60,
  parties: {
    intro: [['I', 'pose', []], ['IV', 'pose', []]],
    A: DERIVE_A('pose'),
    A2: DERIVE_A('eparse'),
    B: [
      ['bVII', 'pose', [[0, 4, 4], [4, 4, 2]]], ['IV', 'pose', [[0, 6, 1]]], ['I', 'eparse', TROIS], ['I', 'rien', []],
      ['bVII', 'pose', [[0, 4, 4], [4, 4, 5]]], ['IV', 'pose', [[0, 6, 6]]], ['V', 'eparse', [[0, 3, 5], [3, 1, 4], [4, 4, 2]]], ['V', 'basse', []],
    ],
    C: DERIVE_A('arche'),
    coda: [['IV', 'pose', [[2, 2, 3], [4, 4, 6]]], ['iv', 'pose', [[0, 6, 5.5]]], ['I', 'pose', [[0, 8, 5]]], ['I', 'rien', []]],
    silence: [['I', 'rien', []], ['I', 'rien', []], ['I', 'rien', []]],
  },
  forme: ['intro', 'A', 'A2', 'B', 'C', 'coda', 'silence'], reprise: 1,
  nappes: { A2: 0.4, B: 0.6, C: 0.8, coda: 0.4 },
  lent: { coda: 1.1 },
};

// « Cœur mécanique » : du lo-fi. Pas de voix de dessus : des accords de piano électrique feutré qui
// descendent marche à marche, une basse ronde, une batterie douce et balancée, le craquement d'un
// vinyle ; et, à la place d'un chant, un petit motif mécanique dans le médium (trois notes qui
// tombent, une qui répond), qui tourne comme un mouvement d'horlogerie et suit les accords.
const LOFI_JEUX = {
  IV: { b: 4, v: [13, 15, 17, 19] },         // sol majeur 9
  iii: { b: 3, v: [12, 14, 16, 17] },        // fa♯ mineur 7
  ii: { b: 2, v: [11, 13, 15, 17] },         // mi mineur 9
  V: { b: 5, v: [11, 13, 15, 17] },          // la 13 suspendu
  I: { b: 1, v: [10, 12, 14, 16] },          // ré majeur 9
  vi: { b: 6, v: [12, 14, 15, 17] },         // si mineur 9
  II: { b: 2, v: [11.5, 13, 15, 17] },       // mi 9 : un accord emprunté, qui serre le cœur
  iv: { b: 4, v: [12.5, 15, 16, 18] },       // sol mineur 6 : idem
};
// l'accord égrené du piano électrique, et une redite plus douce de ses deux voix du haut
const cle = (j) => [
  ...j.v.map((d, k) => [0.08 * k, 7, d, 0.36 + 0.02 * k, 'rhodesDoux']),
  [5.05, 3, j.v[2], 0.22, 'rhodesDoux'], [5.13, 3, j.v[3], 0.26, 'rhodesDoux'],
];
const LOFI_MAINS = {
  cle,
  cleBasse: (j) => [...cle(j), [0, 3, j.b, 0.62, 'basseDouce'], [5, 2.5, j.b, 0.42, 'basseDouce']],
  cleBasse2: (j) => [...cle(j), [0, 3, j.b, 0.62, 'basseDouce'], [3.62, 1, j.b + 7, 0.3, 'basseDouce'], [5, 2.5, j.b, 0.44, 'basseDouce']],
  basse: (j) => [[0, 6, j.b, 0.5, 'basseDouce']],
};
// le motif mécanique, pour chaque accord
const TIC = {
  IV: [[1, 1, 5], [2, 1, 3], [3, 1, 1], [5, 2, 3]],
  iii: [[1, 1, 5], [2, 1, 3], [3, 1, 0], [5, 2, 2]],
  ii: [[1, 1, 3], [2, 1, 1], [3, 1, -1], [5, 2, 1]],
  V: [[1, 1, 3], [2, 1, 1], [3, 1, -1], [5, 2, 2]],
  I: [[1, 1, 5], [2, 1, 3], [3, 1, 2], [5, 2, 3]],
};
const tour = (jeu, fin = 'V') => ['IV', 'iii', 'ii', fin].map((acc) => [acc, jeu, TIC[acc]]);
const KICK = [0, 'kick', 0.9], CAISSES = [[2.06, 'caisse', 0.5], [6.06, 'caisse', 0.55]];
const CHARLEYS = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [k, 'charley', k % 2 ? 0.3 : 0.2]);
const BATTERIE = [
  [KICK, [5, 'kick', 0.6], ...CAISSES, ...CHARLEYS, [3.62, 'charley', 0.14]],
  [KICK, [3, 'kick', 0.5], [5, 'kick', 0.6], ...CAISSES, [7.62, 'caisse', 0.18], ...CHARLEYS],
];
const LOFI = {
  bpm: 76, jeux: LOFI_JEUX, mains: LOFI_MAINS, chant: 'kalimba', forceAir: 0.7,
  plafond: 5200, pleurage: 1.6, ambiance: 'vinyle', salle: [0.3, 0.3],
  parties: {
    intro: [['IV', 'cle', []], ['iii', 'cle', []], ['ii', 'cle', TIC.ii], ['V', 'cle', TIC.V]],
    A: [...tour('cleBasse'), ...tour('cleBasse2')],
    A2: [...tour('cleBasse'), ...tour('cleBasse2', 'I')],
    // le pont : le motif se tait ; deux notes longues par mesure, et les deux accords empruntés
    B: [
      ['vi', 'cleBasse', [[0, 4, 5], [4, 4, 3]]], ['II', 'cleBasse', [[0, 6, 4.5], [6, 2, 3]]],
      ['IV', 'cleBasse', [[0, 3, 3], [3, 1, 2], [4, 4, 1]]], ['iv', 'cleBasse', [[0, 6, 2], [6, 2, 1]]],
      ['vi', 'cleBasse', [[0, 4, 5], [4, 4, 3]]], ['II', 'cleBasse', [[0, 6, 4.5], [6, 2, 3]]],
      ['IV', 'cleBasse', [[0, 3, 3], [3, 1, 2], [4, 4, 1]]], ['iv', 'cleBasse', [[0, 8, 1]]],
    ],
    C: [...tour('cleBasse2'), ...tour('cleBasse2')],
    outro: [['IV', 'cle', TIC.IV], ['iii', 'cle', TIC.iii], ['ii', 'cle', []], ['I', 'cle', []]],
    silence: [['I', 'rien', []], ['I', 'rien', []]],
  },
  forme: ['intro', 'A', 'A2', 'B', 'C', 'A2', 'outro', 'silence'], reprise: 1,
  nappes: { B: 0.5, C: 0.4 },
  lent: { outro: 1.06 },
  batterie: { A: BATTERIE, A2: BATTERIE, C: BATTERIE, B: [[...CAISSES.map(([q, n, f]) => [q, n, f * 0.7]), ...CHARLEYS.filter((c) => c[0] % 2)]] },
};

// « L'automate » : un arrangement par paliers, d'après ce que mesure l'écoute d'un morceau que
// l'utilisateur aime (« Another Lofi Day », Jaimie Pangan) : l'harmonie y bouge à peine, tout vient
// des couches qui entrent l'une après l'autre.
//   1. le lit : trois notes tenues dans le grave-médium (c'est la bande la plus forte du début à la
//      fin), et de loin en loin une note seule ou une étincelle répétée, très douce ;
//   2. la mécanique : une cellule « trois croches, un silence » qui tourne sur la quinte, une basse ;
//   3. le chant : il entre le dernier, lent (deux notes par mesure au plus), dans le médium ;
//   4. l'élan : tout enfle ; puis la retombée.
// Dans le jeu, ces paliers suivront la peinture de la toile.
const AUTO_JEUX = {
  // le lit (notes tenues), la cellule mécanique, et les voix de l'accord, sur une pédale de tonique
  I: { b: 1, lit: [8, 10, 12], meca: [12, 15, 16], v: [8, 10, 12, 16] },        // ré fa♯ la · la ré mi
  IV: { b: 1, lit: [8, 11, 13], meca: [13, 15, 16], v: [8, 11, 13, 15] },       // ré sol si · si ré mi
  vi: { b: 6, lit: [8, 10, 13], meca: [13, 15, 17], v: [8, 10, 13, 15] },       // ré fa♯ si · si ré fa♯
};
const meca = (j) => [[0, 1, j.meca[0], 0.34, 'marimba'], [1, 1, j.meca[1], 0.3, 'marimba'], [2, 1, j.meca[2], 0.36, 'marimba'],
  [4, 1, j.meca[0], 0.32, 'marimba'], [5, 1, j.meca[2], 0.3, 'marimba'], [6, 1, j.meca[1], 0.34, 'marimba']];
// au palier du chant, la cellule ne s'arrête plus et se double à l'octave, plus doucement
const mecaPlein = (j) => [0, 1, 2, 1, 0, 2, 1].flatMap((k, q) => [[q, 1, j.meca[k], q % 4 === 0 ? 0.4 : 0.34, 'marimba'], [q, 1, j.meca[k] + 7, 0.2, 'marimba']]);
const basseLongue = (j) => [0, 14, j.b, 0.5, 'basseDouce'];
const etincelle = (degres, pas0 = 2) => degres.map((d, k) => [pas0 + k, k === degres.length - 1 ? 2 : 1, d, 0.2 - 0.03 * k, 'celesta']);
const seule = (d, pas0 = 0, duree = 8) => [[pas0, duree, d, 0.3]];             // une note seule, par l'instrument choisi
const AUTO_MAINS = {
  rien: () => [],
  meca, mecaPlein,
  mecaBasse: (j) => [...meca(j), basseLongue(j)],
  pleinBasse: (j) => [...mecaPlein(j), [0, 7, j.b, 0.5, 'basseDouce']],
};
// le chant du troisième palier : [degré, durée], et une étincelle deux octaves plus haut une mesure sur deux
const AUTO_CHANT = [[[3, 8]], [[5, 8]], [[6, 4], [5, 4]], [[3, 8]], [[2, 8]], [[5, 8]], [[6, 4], [5, 4]], [[3, 8]], [[2, 4], [3, 4]], [[5, 8]], [[6, 4], [8, 4]], [[5, 8]]];
const AUTO_ACCORDS = ['I', 'I', 'IV', 'I', 'vi', 'vi', 'IV', 'I', 'IV', 'IV', 'I', 'I'];
const AUTOMATE = {
  bpm: 90, jeux: AUTO_JEUX, mains: AUTO_MAINS, chant: 'verre', forceAir: 1.2,
  plafond: 7000, pleurage: 1.3, ambiance: 'vinyle', salle: [0.2, 0.6], nappeGrave: true,
  parties: {
    lit: [
      ['I', () => [], []], ['I', () => seule(15), []], ['I', () => etincelle([24, 24, 24]), []], ['I', () => seule(17), []],
      ['IV', () => [...etincelle([25, 25], 1), ...seule(18, 4, 4)], []], ['IV', () => seule(20), []], ['I', () => etincelle([26, 26, 26]), []], ['I', () => seule(19), []],
      ['IV', () => [...seule(18, 0, 4), ...seule(20, 4, 4)], []], ['IV', () => etincelle([25, 27], 1), []], ['I', () => seule(17), []], ['I', () => etincelle([24, 24, 24], 4), []],
    ],
    meca: [
      ['I', 'mecaBasse', []], ['I', 'meca', []], ['IV', 'mecaBasse', [[0, 8, 3]]], ['IV', 'meca', []],
      ['I', 'mecaBasse', []], ['I', 'meca', []], ['IV', 'mecaBasse', [[0, 8, 5]]], ['I', 'meca', []],
    ],
    chant: AUTO_CHANT.map((notes, i) => {
      let q = 0;
      const air = notes.map(([d, duree]) => { const n = [q, duree, d]; q += duree; return n; });
      const etoile = i % 2 === 0 ? [[0, 2, notes[0][0] + 21, 0.17, 'celesta']] : [];
      return [AUTO_ACCORDS[i], (j) => [...AUTO_MAINS.pleinBasse(j), ...etoile], air];
    }),
    elan: [
      ['IV', 'pleinBasse', [[0, 8, 6]]], ['IV', 'pleinBasse', [[0, 8, 8]]],
      ['I', (j) => [...AUTO_MAINS.pleinBasse(j), ...etincelle([24, 26], 4)], [[0, 8, 5]]],
      ['I', (j) => [...AUTO_MAINS.pleinBasse(j), ...etincelle([27, 29, 31], 2)], [[0, 8, 5]]],
    ],
    retombee: [['I', (j) => [...meca(j).slice(0, 3), ...seule(15, 4, 4)], [[0, 8, 1]]], ['I', () => seule(8), []], ['I', 'rien', []], ['I', 'rien', []]],
    silence: [['I', 'rien', []], ['I', 'rien', []]],
  },
  forme: ['lit', 'meca', 'chant', 'elan', 'retombee', 'silence'], reprise: 0,
  // le lit : sa force à chaque palier (il est là du début à la fin, et il enfle)
  lits: { lit: 0.35, meca: 0.5, chant: 0.62, elan: 0.9, retombee: 0.3 },
  litsHauts: { chant: 0.3, elan: 0.65 },                         // aux derniers paliers, le lit se double à l'octave : la musique s'ouvre
  elans: { elan: true },
  lent: { retombee: 1.1 },
};

// Les jeux de la main gauche, pour un accord donné : [pas, durée, degré, force]
const MAINS = {
  arche: (j) => j.arche.map((d, k) => [k, k === 0 ? 8 : 4, d, k === 0 ? 0.5 : [0.26, 0.3, 0.34, 0.38, 0.34, 0.3, 0.26][k - 1]]),
  eparse: (j) => [0, 2, 4, 6].map((k) => [k, k === 0 ? 8 : 5, j.arche[k], k === 0 ? 0.46 : 0.3]),
  // accord posé : la basse, puis trois voix égrenées juste après, et la basse redite à mi-mesure
  pose: (j) => [[0, 8, j.b, 0.48], ...j.v.slice(0, 3).map((d, k) => [0.12 * (k + 1), 8, d, 0.3 + 0.02 * k]), [4, 4, j.b + 7, 0.24]],
  basse: (j) => [[0, 8, j.b, 0.46]],
  rien: () => [],
};

function preparerMorceau(t, m) {
  const grave = t.chant.base - 24, jeux = m.jeux || JEUX;
  // en mesure ternaire, l'air est écrit sur douze pas ; la main gauche, écrite en croches, y est balancée
  const pas = (x) => (!m.ternaire ? x : Number.isInteger(x) ? balance(x) : x * 1.5);
  const out = {
    ...t, bpm: m.bpm, voix: [], nappe: null, perc: null, gouttes: null, chant: { inst: m.chant || 'piano', base: t.chant.base },
    ambiance: m.ambiance ?? t.ambiance, salle: m.salle || t.salle,
    plafond: m.plafond, pleurage: m.pleurage, forceAir: m.forceAir, batterie: m.batterie,
    nappeGrave: m.nappeGrave, elans: m.elans, lits: m.lits ? {} : null,
    pasParMesure: m.ternaire ? 12 : 8, dureePas: 60 / m.bpm / (m.ternaire ? 3 : 2), tonique: classe(t.ton),
    forme: m.forme, reprise: m.reprise, nappes: m.nappes, lent: m.lent,
    harmonie: {}, air: {}, accomp: {},
  };
  for (const [nom, mesures] of Object.entries(m.parties)) {
    out.harmonie[nom] = mesures.map(([acc]) => ({ sym: acc, b: hauteur(t, jeux[acc].b, grave), v: jeux[acc].v.map((d) => hauteur(t, d, grave)), tierce: 4 }));
    out.air[nom] = mesures.map(([, , notes]) => {
      const l = notes.map(([pas, duree, degre]) => ({ pas, duree, midi: hauteur(t, degre), rang: 0 }));
      l.forEach((n, k) => { n.lie = k < l.length - 1 && n.pas + n.duree >= l[k + 1].pas; });
      return l;
    });
    // le lit d'une partie : les notes tenues de son premier accord, pour toute sa durée
    if (m.lits && m.lits[nom]) out.lits[nom] = { notes: jeux[mesures[0][0]].lit.map((d) => hauteur(t, d, grave)), niveau: m.lits[nom], haut: (m.litsHauts && m.litsHauts[nom]) || 0 };
    out.accomp[nom] = mesures.map(([acc, jeu]) => (typeof jeu === 'function' ? jeu : (m.mains && m.mains[jeu]) || MAINS[jeu])(jeux[acc]).map(([p0, duree, degre, force, inst]) => ({ pas: pas(p0), duree: m.ternaire ? duree * 1.5 : duree, midi: hauteur(t, degre, grave), force, inst })));
  }
  return out;
}

AIRS.songe = {
  nom: 'Le songe', detail: 'un morceau long (trois minutes), à la manière de C418 : il se déploie, respire, et ne tourne pas en boucle',
  morceau: SONGE,
};
AIRS.coeur = {
  nom: 'Cœur mécanique', detail: 'lo-fi : accords feutrés, basse ronde, batterie douce, vinyle ; pas de voix de dessus, un petit motif mécanique qui tourne',
  morceau: LOFI, instrument: 'kalimba',
};
AIRS.automate = {
  nom: 'L’automate', detail: 'par paliers, d’après le morceau de Jaimie Pangan : un lit de notes tenues, puis une petite mécanique, puis un chant lent, puis l’élan',
  morceau: AUTOMATE, instrument: 'verre',
};
AIRS.aube = {
  nom: 'L’aube', detail: 'morceau long : une berceuse à trois temps, tendre ; un accord qui passe en mineur, un pont qui s’éclaire',
  morceau: AUBE,
};
AIRS.pas = {
  nom: 'Premiers pas', detail: 'morceau long, plus allant : la basse descend marche à marche sous une cellule qui monte',
  morceau: PAS,
};
AIRS.derive = {
  nom: 'La dérive', detail: 'morceau long, le plus dépouillé : des accords posés, deux notes, une réponse, beaucoup de silence',
  morceau: DERIVE,
};

const essais = new Map();
// Le premier tableau, avec un autre air
export function partitionEssai(nom) {
  let p = essais.get(nom);
  if (!p) {
    const a = AIRS[nom], t = TABLEAUX[0];
    p = a.morceau ? preparerMorceau(t, a.morceau) : preparer({
      ...t, bpm: a.bpm, fenetres: a.fenetres, chant: { inst: 'piano', base: t.chant.base },
      accords: { A: transposer(a.accords.A, t.ton), B: transposer(a.accords.B, t.ton) },
      voix: [{ inst: 'piano', de: 0.2, gain: 0.7, motifs: a.main }],
    }, a.air);
    p.aSuite = null;
    essais.set(nom, p);
  }
  return p;
}

