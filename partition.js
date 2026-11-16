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

// L'air dans un tableau. Chaque note : { pas, duree, midi, rang, lie }.
// rang 0 : l'accroche (la levée, une mesure, et la note longue qui suit), telle qu'elle revient aux
// mesures 1 et 5 : c'est tout ce qu'on entend sur une toile à peine peinte ; rang 1 : le reste.
function chanter(t) {
  const note = ([pas, duree, degre], rang) => {
    const d = degre - 1;
    const p0 = t.ternaire ? balance(pas) : pas, p1 = t.ternaire ? balance(pas + duree) : pas + duree;
    return { pas: p0, duree: p1 - p0, midi: t.chant.base + t.gamme[d % 7] + 12 * Math.floor(d / 7), rang };
  };
  const lier = (notes) => notes.forEach((n, k) => { n.lie = k < notes.length - 1 && n.pas + n.duree >= notes[k + 1].pas; });
  const partie = (nom) => AIR[nom].map((mes, m) => {
    const accroche = (k, pas) => nom === 'A' && (m === 0 || m === 4 || ((m === 1 || m === 5) && k === 0) || (m === 3 && pas >= 5));
    const notes = mes.map((n, k) => note(n, accroche(k, n[0]) ? 0 : 1));
    lier(notes);
    return notes;
  });
  const levee = (nom) => { const notes = AIR.levee[nom].map((n) => note(n, nom === 'A' ? 0 : 1)); lier(notes); return notes; };
  return { A: partie('A'), B: partie('B'), levee: { A: levee('A'), B: levee('B') } };
}

function preparer(t) {
  const [fb, fv] = t.fenetres;
  const h = disposer([...t.accords.A, ...t.accords.B], fb, fv);
  return {
    ...t,
    pasParMesure: t.ternaire ? 12 : 8,
    dureePas: 60 / t.bpm / (t.ternaire ? 3 : 2),
    harmonie: { A: h.slice(0, 8), B: h.slice(8) },
    air: chanter(t),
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
