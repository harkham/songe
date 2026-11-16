// audio.js — La direction sonore : un air, et douze façons de le rêver.
//
// Un seul air de huit mesures traverse le voyage (partition.js), joué au premier plan par un piano
// feutré, avec très peu de choses autour : une main gauche, une nappe douce, le lieu (eau, mer,
// pluie, ruisseau). Chaque tableau le reprend dans sa gamme et avec sa couleur. Tout est
// synthétisé (lutherie.js) : aucun fichier son.
//
// La musique raconte ce que fait le joueur :
//   - la toile vierge est presque muette ; on n'y entend que l'accroche de l'air, seule, de loin en
//     loin ; puis l'air entier, puis la main gauche et la nappe, à mesure que la toile se peint ;
//   - une toile achevée se conclut par la fin de l'air ; chaque cadre franchi s'ouvre sur son
//     accroche, dans la gamme et la voix du nouveau peintre ;
//   - le Blanc qui approche éteint la musique comme il efface la peinture.
// Les gestes du joueur ne jouent jamais de notes par-dessus l'air : ils le brouilleraient.

import { rendre, rendrePercussion, rendreGoutte, salle, bruit, alea, mtof, INSTRUMENTS } from './lutherie.js';
import { partition, partitionEssai, NUANCES } from './partition.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hasard = (a, b) => a + Math.random() * (b - a);

const AVANCE = 0.15;          // secondes de partition programmées à l'avance
// Niveau de chaque instrument dans le mélange, et part de salle qu'il reçoit
const NIVEAU = {
  piano: 0.6, pianoA: 0.6, pianoReel: 0.6, clavier: 0.5, verre: 0.45, rhodesDoux: 0.42, harpe: 0.5, guitare: 0.5, koto: 0.54, pizz: 0.55, contrebasse: 0.75, kalimba: 0.46, marimba: 0.5,
  vibraphone: 0.42, celesta: 0.3, handpan: 0.5, rhodes: 0.4, goutte: 0.22, basseDouce: 0.8,
};
const SALLE = { contrebasse: 0.25, basseDouce: 0.1, pizz: 0.7, marimba: 0.7, rhodes: 0.7 };
const SOLISTES = ['violoncelle', 'flute', 'shakuhachi'];
const FORME = ['A', 'A', 'B', 'A'];        // une fois la toile assez peinte, la seconde partie vient en troisième

/* -------------------------------------------------------------------------- */
/*  Le luthier : calcule les notes et les garde                                */
/* -------------------------------------------------------------------------- */

class Luthier {
  constructor(ctx) {
    this.ctx = ctx;
    this.notes = new Map();
    this.file = [];
    this.occupe = false;
  }

  _tampon({ data, sr }) {
    const b = this.ctx.createBuffer(1, data.length, sr);
    b.copyToChannel(data, 0);
    return b;
  }

  note(inst, midi) {
    const k = inst + ':' + midi;
    let b = this.notes.get(k);
    if (!b) {
      b = this._tampon(inst === 'goutte' ? rendreGoutte(midi, this.ctx.sampleRate) : rendre(inst, midi, this.ctx.sampleRate));
      this.notes.set(k, b);
    }
    return b;
  }

  percussion(nom) {
    const k = 'perc:' + nom;
    let b = this.notes.get(k);
    if (!b) { b = this._tampon(rendrePercussion(nom, this.ctx.sampleRate)); this.notes.set(k, b); }
    return b;
  }

  // Prépare des notes pendant les temps morts, quelques millisecondes à la fois, pour qu'aucune
  // image du jeu n'attende un calcul
  chauffer(liste) {
    for (const [inst, midi] of liste) if (!this.notes.has(inst + ':' + midi)) this.file.push([inst, midi]);
    this._suite();
  }

  _suite() {
    if (this.occupe || !this.file.length) return;
    this.occupe = true;
    const plusTard = globalThis.requestIdleCallback || ((f) => setTimeout(f, 40));
    plusTard(() => {
      const t0 = performance.now();
      while (this.file.length && performance.now() - t0 < 5) { const [i, m] = this.file.shift(); this.note(i, m); }
      this.occupe = false;
      this._suite();
    });
  }

  // Ne garde que les instruments encore utiles (la mémoire d'un téléphone est comptée)
  oublier(garder) {
    for (const k of this.notes.keys()) {
      const inst = k.slice(0, k.indexOf(':'));
      if (inst !== 'perc' && !garder.has(inst)) this.notes.delete(k);
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Les solistes : violoncelle, flûte, shakuhachi                              */
/* -------------------------------------------------------------------------- */

// Une voix seule et tenue : un oscillateur au timbre de l'instrument, un vibrato qui ne vient
// qu'une fois la note installée, un souffle pour les flûtes. Deux notes liées s'enchaînent par un
// glissement, sans reprise d'archet ni de souffle.
class Soliste {
  constructor(ctx, sortie, o, souffleBuf) {
    this.ctx = ctx;
    this.o = o;
    this.osc = ctx.createOscillator();
    this.osc.setPeriodicWave(o.onde);
    this.vca = ctx.createGain();
    this.vca.gain.value = 0;
    let n = this.osc;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = o.coupe; lp.Q.value = 0.6;
    n = n.connect(lp);
    for (const [f, q, db] of o.corps || []) {
      const pk = ctx.createBiquadFilter();
      pk.type = 'peaking'; pk.frequency.value = f; pk.Q.value = q; pk.gain.value = db;
      n = n.connect(pk);
    }
    n.connect(this.vca).connect(sortie);
    this.vib = ctx.createGain();
    this.vib.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = o.vibHz;
    lfo.connect(this.vib).connect(this.osc.detune);
    lfo.start();
    if (o.souffle) {
      const src = ctx.createBufferSource();
      src.buffer = souffleBuf; src.loop = true;
      this.bp = ctx.createBiquadFilter();
      this.bp.type = 'bandpass'; this.bp.Q.value = 1.4;
      this.air = ctx.createGain();
      this.air.gain.value = 0;
      src.connect(this.bp).connect(this.air).connect(this.vca);
      src.start();
    }
    this.osc.start();
    this.finLiee = -1;
  }

  note(midi, t, duree, vel, lie) {
    const o = this.o, f = mtof(midi), cible = vel * o.gain;
    if (this.finLiee >= t - 0.03) {
      this.osc.frequency.setTargetAtTime(f, t, o.glisse);
      this.vca.gain.setTargetAtTime(cible, t, 0.07);
    } else {
      this.osc.frequency.setValueAtTime(f, t);
      if (o.appui) { this.osc.detune.setValueAtTime(-o.appui, t); this.osc.detune.setTargetAtTime(0, t, 0.04); }
      this.vca.gain.setTargetAtTime(cible, t, o.attaque / 3);
      this.vib.gain.setValueAtTime(0, t);
      this.vib.gain.setTargetAtTime(o.vibrato, t + o.vibRetard, 0.3);
    }
    if (this.air) {
      this.bp.frequency.setTargetAtTime(Math.min(f * o.souffleRap, 6000), t, 0.02);
      this.air.gain.setValueAtTime(o.souffle * 2.4, t);
      this.air.gain.setTargetAtTime(o.souffle, t + 0.04, 0.09);
    }
    if (lie) this.finLiee = t + duree;
    else {
      this.vca.gain.setTargetAtTime(0, t + Math.max(0.05, duree - o.relache * 0.4), o.relache / 3);
      this.finLiee = -1;
    }
  }

  taire(t) {
    this.vca.gain.cancelScheduledValues(t);
    this.vca.gain.setTargetAtTime(0, t, 0.12);
    this.finLiee = -1;
  }
}

/* -------------------------------------------------------------------------- */
/*  Le moteur                                                                  */
/* -------------------------------------------------------------------------- */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.bands = [0, 0, 0];      // énergie grave / médium / aigu (pour les shaders)
    this.pulse = 0;              // impulsion visuelle des notes du chant
    this.pulseQueue = [];
    this.tab = 0;
    this.part = null;            // la variation en cours
    this.suite = false;          // sa seconde partie (la lumière de Turner)
    this.joue = false;           // le séquenceur tourne
    this.partie = 'A';           // partie de l'air en cours (A ou B), huit mesures chacune
    this.suivante = 'A';         // celle qui suivra : sa levée se joue à la fin de la huitième mesure
    this.forme = 0;              // où l'on en est de la forme A A B A
    this.formeSuivante = 0;
    this.mesEpilogue = 0;
    this.mes = 0;                // mesure dans la partie (0 à 7)
    this.pas = 0;                // pas dans la mesure
    this.amorce = false;         // mesure d'entrée : on n'y joue que la levée
    this.prochain = 0;           // heure du prochain pas
    this.b = 0;                  // construction de la musique (0 à 1) : suit la peinture de la toile
    this.progress = 0;
    this.annonce = 0;            // mesures d'annonce restantes après un cadre : l'accroche s'y présente
    this.coda = null;            // après l'achèvement : 'attente', 'cadence', puis 'tenue' jusqu'au cadre
    this.epilogue = 0;           // mesures d'épilogue à jouer (0 : pas d'épilogue)
    this.danger = false;
    this.elan = 0;
    this.mort = false;
    this.choc = 0;               // voile passager après une blessure
    this.veille = false;         // à l'accueil : silence, les événements du pilote automatique sont ignorés
    this.fini = false;           // la partie est finie (mort ou fin du voyage) : plus de bruits de geste
    this.alterne = 0;            // Seurat : l'air passe d'un instrument à l'autre, note à note
    this.horsLigne = false;
    this.essai = null;           // page d'écoute (essai.html) : { air, chant, main, octave, sansNappe, sansMain } remplace l'air et ses instruments
  }

  /* ------------------------------ démarrage ------------------------------ */

  // Au premier geste du joueur. `ctx` n'est fourni que par les bancs d'essai (rendu hors ligne).
  start(tab = 0, ctx = null) {
    if (!this.ctx) {
      this.horsLigne = !!ctx;
      this.ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      this._construire();
    }
    const t = this.ctx.currentTime;
    if (!this.horsLigne) this.ctx.resume();
    this.mort = false;
    this.veille = false;
    this.fini = false;
    this.epilogue = 0;
    this.coda = null;
    this.b = 0;
    this.sortie.gain.cancelScheduledValues(t);
    this.sortie.gain.setTargetAtTime(1, t, 0.5);
    this.musiqueGain.gain.cancelScheduledValues(t);
    this.musiqueGain.gain.setTargetAtTime(1, t, 0.3);
    this._taire(t);
    this._installer(tab, false, t + 0.6, 0);
  }

  _construire() {
    const ctx = this.ctx, sr = ctx.sampleRate;
    this.luthier = new Luthier(ctx);

    // sortie : somme -> passe-haut -> compresseur doux -> écrêtage rond -> passe-bas -> volume
    this.somme = ctx.createGain();
    const ph = ctx.createBiquadFilter();
    ph.type = 'highpass'; ph.frequency.value = 30; ph.Q.value = 0.7;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.knee.value = 22; comp.ratio.value = 3;
    comp.attack.value = 0.012; comp.release.value = 0.28;
    const rond = ctx.createWaveShaper();
    const courbe = new Float32Array(1025);
    for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; courbe[i] = Math.tanh(1.5 * x) / Math.tanh(1.5); }
    rond.curve = courbe;
    const pb = ctx.createBiquadFilter();
    pb.type = 'lowpass'; pb.frequency.value = 13000; pb.Q.value = 0.5;
    this.sortie = ctx.createGain();
    this.sortie.gain.value = 0;
    this.somme.connect(ph).connect(comp).connect(rond).connect(pb).connect(this.sortie).connect(ctx.destination);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.6;
    this.analyser.minDecibels = -72;
    this.analyser.maxDecibels = -14;
    this.spectrum = new Uint8Array(this.analyser.frequencyBinCount);
    pb.connect(this.analyser);

    // la musique passe par un voile (passe-bas) que ferment le Blanc, les blessures et la mort
    this.musique = ctx.createGain();
    this.musique.gain.value = 0.5;
    const grave = ctx.createBiquadFilter();        // le grave est allégé : il porte, il ne bourdonne pas
    grave.type = 'lowshelf'; grave.frequency.value = 120; grave.gain.value = -5;
    this.voile = ctx.createBiquadFilter();
    this.voile.type = 'lowpass'; this.voile.frequency.value = 18000; this.voile.Q.value = 0.5;
    this.musiqueGain = ctx.createGain();
    this.pompe = ctx.createGain();                 // lo-fi : la musique s'efface un instant sous chaque coup de grosse caisse
    this.musique.connect(grave).connect(this.voile).connect(this.pompe).connect(this.musiqueGain).connect(this.somme);

    // deux salles : l'atelier (courte, proche) et la grande salle (longue, sombre)
    this.retours = [];
    const convolver = ([g, d], gain) => {
      const entree = ctx.createBiquadFilter();     // le grave n'entre pas dans la salle : il y ferait de la boue
      entree.type = 'highpass'; entree.frequency.value = 170; entree.Q.value = 0.6;
      const c = ctx.createConvolver();
      const buf = ctx.createBuffer(2, g.length, sr);
      buf.copyToChannel(g, 0); buf.copyToChannel(d, 1);
      c.buffer = buf;
      const out = ctx.createGain();
      out.gain.value = gain;
      entree.connect(c).connect(out).connect(this.musique);
      this.retours.push(out);
      return entree;
    };
    this.revCourt = convolver(salle(sr, { long: 1.3, t60: [0.7, 0.9, 0.45], pre: 0.006, montee: 0.012, brillance: 0.6 }, 3), 0.9);
    this.revLong = convolver(salle(sr, { long: 3.8, t60: [2.0, 2.8, 1.0], pre: 0.022, montee: 0.05, brillance: 0.4 }, 7), 0.9);
    // plus on monte, plus la musique résonne loin
    this.ciel = ctx.createGain();
    this.ciel.gain.value = 0;
    this.musique.connect(this.ciel).connect(this.revLong);

    // bruits : blanc et brun, en boucle
    const tampon = (data) => { const b = ctx.createBuffer(1, data.length, sr); b.copyToChannel(data, 0); return b; };
    this.blancBuf = tampon(bruit(sr * 3, 'blanc', alea(11)));
    this.brunBuf = tampon(bruit(sr * 5, 'brun', alea(23)));
    // craquements d'un vinyle : du silence, et de loin en loin une poussière sous le diamant
    const craque = new Float32Array(sr * 4), hasardC = alea(37);
    for (let i = 0; i < craque.length; i++) if (hasardC() < 0.0006) craque[i] = (hasardC() * 2 - 1) * Math.pow(hasardC(), 2);
    this.craqueBuf = tampon(craque);

    this._construireCordes();
    this._construireSolistes();
    this._construireGestes();

    // l'ambiance du lieu
    this.lieux = ctx.createGain();
    this.lieux.gain.value = 0.2;
    const lph = ctx.createBiquadFilter();          // un lieu est un souffle, pas un grondement
    lph.type = 'highpass'; lph.frequency.value = 190; lph.Q.value = 0.6;
    this.lieux.connect(lph).connect(this.somme);
    const lieuxSalle = ctx.createGain();
    lieuxSalle.gain.value = 0.15;
    this.lieux.connect(lieuxSalle).connect(this.revLong);
    this.lieu = null;
    this.bus = new Map();
    // les cordes et les solistes tiennent leurs notes d'un tableau à l'autre : leurs bus sont permanents
    this.fixes = new Map();
    const fixe = (nom, source) => {
      const entree = ctx.createGain(), ec = ctx.createGain(), el = ctx.createGain();
      ec.gain.value = 0.2; el.gain.value = 0.5;
      source.connect(entree);
      entree.connect(this.musique);
      entree.connect(ec).connect(this.revCourt);
      entree.connect(el).connect(this.revLong);
      this.fixes.set(nom, { entree, ec, el });
    };
    fixe('cordes', this.cordesOut);
    for (const nom of SOLISTES) fixe(nom, this.solisteOut[nom]);
  }

  // La nappe : chaque note est deux oscillateurs au timbre très doux (presque pas d'harmoniques),
  // à peine désaccordés ; un chœur de trois retards modulés lui donne de l'épaisseur
  _construireCordes() {
    const ctx = this.ctx;
    const n = 10, re = new Float32Array(n + 1), im = new Float32Array(n + 1);
    for (let k = 1; k <= n; k++) im[k] = 1 / Math.pow(k, 2.2);
    this.archet = ctx.createPeriodicWave(re, im);
    this.cordesIn = ctx.createGain();
    this.cordesTrem = ctx.createGain();
    const out = ctx.createGain();
    out.gain.value = 1;
    const sec = ctx.createGain();
    sec.gain.value = 0.55;
    this.cordesIn.connect(sec).connect(this.cordesTrem);
    [[0.011, 0.31, -0.7], [0.017, 0.47, 0], [0.024, 0.59, 0.7]].forEach(([d, hz, pan]) => {
      const dl = ctx.createDelay(0.05);
      dl.delayTime.value = d;
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = hz; lg.gain.value = 0.0022;
      lfo.connect(lg).connect(dl.delayTime); lfo.start();
      const p = ctx.createStereoPanner(), g = ctx.createGain();
      p.pan.value = pan; g.gain.value = 0.36;
      this.cordesIn.connect(dl).connect(g).connect(p).connect(this.cordesTrem);
    });
    // tremblement de la nappe (Munch, l'orage de Turner) : profondeur réglée par tableau
    this.tremLfo = ctx.createOscillator();
    this.tremLfo.frequency.value = 10.5;
    this.tremProf = ctx.createGain();
    this.tremProf.gain.value = 0;
    this.tremLfo.connect(this.tremProf).connect(this.cordesTrem.gain);
    this.tremLfo.start();
    const cph = ctx.createBiquadFilter();          // la nappe est un halo au-dessus, pas un tapis en dessous
    cph.type = 'highpass'; cph.frequency.value = 200; cph.Q.value = 0.6;
    this.cordesTrem.connect(cph).connect(out);
    this.nappeHaut = cph;
    this.cordesOut = out;
    // vibrato commun, léger
    this.vibrato = ctx.createOscillator();
    this.vibrato.frequency.value = 5.1;
    this.vibratoProf = ctx.createGain();
    this.vibratoProf.gain.value = 5;
    this.vibrato.connect(this.vibratoProf);
    this.vibrato.start();
    // pleurage : la hauteur de toutes les notes flotte d'un rien, comme une bande qui tourne mal ;
    // c'est ce flottement qui donne au piano sa couleur de souvenir
    this.pleurage = ctx.createGain();
    for (const [hz, cents] of [[0.27, 4], [0.071, 3], [5.3, 0.6]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = hz; g.gain.value = cents;
      o.connect(g).connect(this.pleurage); o.start();
    }
  }

  _construireSolistes() {
    const ctx = this.ctx;
    const onde = (amps) => {
      const re = new Float32Array(amps.length + 1), im = new Float32Array(amps.length + 1);
      amps.forEach((a, k) => { im[k + 1] = a; });
      return ctx.createPeriodicWave(re, im);
    };
    const archet = [];
    for (let k = 1; k <= 24; k++) archet.push((k % 2 ? 1 : 0.7) / Math.pow(k, 1.1));
    const flute = onde([1, 0.36, 0.12, 0.05, 0.02]);
    this.solisteOut = {};
    const sortie = (nom) => { const g = ctx.createGain(); this.solisteOut[nom] = g; return g; };
    this.solistes = {
      violoncelle: new Soliste(ctx, sortie('violoncelle'), {
        onde: onde(archet), coupe: 2100, corps: [[240, 1.2, 5], [560, 2, 4], [1500, 1.5, 2.5]],
        gain: 0.16, attaque: 0.16, relache: 0.3, glisse: 0.045, vibHz: 5.4, vibrato: 16, vibRetard: 0.3,
      }),
      flute: new Soliste(ctx, sortie('flute'), {
        onde: flute, coupe: 3600, gain: 0.22, attaque: 0.1, relache: 0.22, glisse: 0.03, appui: 18,
        vibHz: 4.8, vibrato: 9, vibRetard: 0.4, souffle: 0.1, souffleRap: 2.2,
      }, this.blancBuf),
      shakuhachi: new Soliste(ctx, sortie('shakuhachi'), {
        onde: flute, coupe: 3000, gain: 0.2, attaque: 0.14, relache: 0.35, glisse: 0.06, appui: 70,
        vibHz: 4.2, vibrato: 14, vibRetard: 0.6, souffle: 0.2, souffleRap: 2.6,
      }, this.blancBuf),
    };
  }

  // Les bruits du geste : l'air qui file, le pinceau sur la toile, le Blanc
  _construireGestes() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.blancBuf; src.loop = true;
    this.gestes = ctx.createGain();
    this.gestes.connect(this.somme);
    // vent
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 400; this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windPan = ctx.createStereoPanner();
    src.connect(this.windFilter).connect(this.windGain).connect(this.windPan).connect(this.gestes);
    // pinceau : un frottement doux, médium, qui suit la vitesse
    this.brushFilter = ctx.createBiquadFilter();
    this.brushFilter.type = 'bandpass'; this.brushFilter.frequency.value = 1500; this.brushFilter.Q.value = 0.9;
    this.brushGain = ctx.createGain(); this.brushGain.gain.value = 0;
    const grain = ctx.createOscillator(), gg = ctx.createGain();   // la trame de la toile fait frémir le frottement
    grain.frequency.value = 23; gg.gain.value = 0;
    this.brushGrain = gg;
    grain.connect(gg).connect(this.brushGain.gain); grain.start();
    src.connect(this.brushFilter).connect(this.brushGain).connect(this.gestes);
    // le Blanc : grondement sourd et souffle de papier
    const brun = ctx.createBufferSource();
    brun.buffer = this.brunBuf; brun.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 170; lp.Q.value = 1.1;
    this.blancGain = ctx.createGain(); this.blancGain.gain.value = 0;
    brun.connect(lp).connect(this.blancGain).connect(this.gestes);
    const hb = ctx.createBiquadFilter(); hb.type = 'bandpass'; hb.frequency.value = 1700; hb.Q.value = 0.6;
    this.blancHiss = ctx.createGain(); this.blancHiss.gain.value = 0;
    src.connect(hb).connect(this.blancHiss).connect(this.gestes);
    src.start(); brun.start();
    // percussions et notes du geste : un peu d'atelier autour, jamais d'écho
    this.touche = ctx.createGain();
    this.touche.gain.value = 0.3;
    this.touche.connect(this.somme);
    const ts = ctx.createGain();
    ts.gain.value = 0.22;
    this.touche.connect(ts).connect(this.revCourt);
  }

  /* --------------------------- lieux (ambiances) -------------------------- */

  // Chaque lieu est fait de bruit filtré que de lents oscillateurs font vivre. Renvoie son volume.
  _lieu(nom) {
    const ctx = this.ctx, out = ctx.createGain();
    out.gain.value = 0;
    out.connect(nom === 'vinyle' ? this.musique : this.lieux);      // le vinyle fait partie de la musique, pas du décor
    const source = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 2); return s; };
    const filtre = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const lfo = (hz, prof, param, retard = 0) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = hz; g.gain.value = prof;
      o.connect(g).connect(param); o.start(ctx.currentTime + retard);
    };
    const couche = (buf, filtres, niveau, mods = []) => {
      let n = source(buf);
      for (const f of filtres) n = n.connect(f);
      const g = ctx.createGain();
      g.gain.value = niveau;
      for (const [hz, prof, retard] of mods) lfo(hz, prof, g.gain, retard);
      n.connect(g).connect(out);
      return g;
    };
    const blanc = this.blancBuf, brun = this.brunBuf;
    if (nom === 'eau') {            // un bassin : l'eau clapote à peine
      couche(brun, [filtre('bandpass', 480, 0.6)], 0.2, [[0.13, 0.07], [0.31, 0.05]]);
      couche(blanc, [filtre('bandpass', 1150, 0.9)], 0.05, [[0.37, 0.033], [0.23, 0.012]]);
      couche(blanc, [filtre('bandpass', 2600, 1.2)], 0.02, [[0.53, 0.015]]);
    } else if (nom === 'feuilles') {   // un sous-bois : le vent dans les feuilles
      couche(blanc, [filtre('bandpass', 2400, 0.7)], 0.075, [[0.17, 0.05], [0.061, 0.02]]);
      couche(brun, [filtre('bandpass', 420, 0.7)], 0.2, [[0.09, 0.08]]);
    } else if (nom === 'nuit') {       // la nuit : un air large et lent
      couche(brun, [filtre('bandpass', 400, 0.6)], 0.34, [[0.07, 0.13], [0.19, 0.06]]);
    } else if (nom === 'mer') {        // la mer : la houle enfle, se brise, se retire
      const lp = filtre('lowpass', 720);
      lfo(0.105, 440, lp.frequency);
      couche(brun, [lp], 0.5, [[0.105, 0.32]]);
      couche(blanc, [filtre('highpass', 1200), filtre('lowpass', 4500)], 0.05, [[0.105, 0.045, 2.2]]);
    } else if (nom === 'pluie' || nom === 'eclaircie') {   // l'orage, puis ce qu'il en reste
      const fort = nom === 'pluie' ? 1 : 0.25;
      couche(blanc, [filtre('highpass', 1700), filtre('lowpass', 6500)], 0.075 * fort, [[0.07, 0.02 * fort]]);
      couche(brun, [filtre('lowpass', 420)], 0.3 * fort, [[0.09, 0.1 * fort], [0.23, 0.05 * fort]]);
    } else if (nom === 'vent') {       // un vent qui gémit
      const bp = filtre('bandpass', 430, 5);
      lfo(0.083, 150, bp.frequency); lfo(0.19, 55, bp.frequency);
      couche(blanc, [bp], 0.4, [[0.11, 0.2]]);
      couche(brun, [filtre('bandpass', 300, 1)], 0.2, [[0.05, 0.08]]);
    } else if (nom === 'vinyle') {     // un disque qui tourne : le souffle de la bande, les craquements
      couche(blanc, [filtre('bandpass', 4200, 0.5)], 0.004);
      couche(this.craqueBuf, [filtre('bandpass', 2600, 0.7)], 0.3);
    } else if (nom === 'ruisseau') {   // un ruisseau : trois filets d'eau qui babillent
      [[900, 5.3], [1700, 7.1], [2900, 9.7]].forEach(([f, hz], i) => {
        couche(blanc, [filtre('bandpass', f, 4)], 0.16, [[hz, 0.11], [0.13 + 0.07 * i, 0.04]]);
      });
      couche(brun, [filtre('bandpass', 600, 0.7)], 0.3, [[0.11, 0.1]]);
    }
    return out;
  }

  _changerLieu(nom, t) {
    if (this.lieu && this.lieu.nom === nom) return;
    if (this.lieu) {
      const vieux = this.lieu.out;
      vieux.gain.setTargetAtTime(0, t, 1.5);
      if (!this.horsLigne) setTimeout(() => vieux.disconnect(), 9000);
    }
    this.lieu = nom ? { nom, out: this._lieu(nom) } : null;
    if (this.lieu) this.lieu.out.gain.setTargetAtTime(0.55, t, 2.5);
    this.tonnerre = t + hasard(6, 14);
  }

  // Le tonnerre de Turner : un roulement grave, lointain, de moins en moins fréquent
  _tonner(t, force) {
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = this.brunBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 130; lp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1.1 * force, t + 0.35);
    g.gain.setTargetAtTime(0.5 * force, t + 0.5, 0.4);
    g.gain.linearRampToValueAtTime(0.8 * force, t + 1.4);
    g.gain.setTargetAtTime(0, t + 1.6, 1.1);
    const niveau = ctx.createGain();
    niveau.gain.value = 0.1;
    src.connect(lp).connect(g).connect(niveau).connect(this.somme);
    src.start(t, Math.random() * 2); src.stop(t + 6);
  }

  /* ------------------------- entrée dans un tableau ----------------------- */

  _installer(tab, suite, t, annonce) {
    const p = this.essai && this.essai.air ? partitionEssai(this.essai.air) : partition(tab, suite);
    this.tab = tab;
    this.suite = suite;
    this.part = p;
    this.bus = new Map();
    for (const f of this.fixes.values()) {
      f.entree.gain.setTargetAtTime(p.niveau ?? 1, t, 0.6);
      f.ec.gain.setTargetAtTime(p.salle[0], t, 0.6);
      f.el.gain.setTargetAtTime(p.salle[1] * 0.75, t, 0.6);
    }
    // un air en boucle entre par une mesure d'amorce, qui n'en joue que la levée ; un morceau long
    // (il a sa propre forme) commence à sa première mesure
    this.forme = 0;
    this.partie = p.forme ? p.forme[0] : 'A';
    this.suivante = this.partie;
    this.mes = p.forme ? 0 : 7;
    this.pas = 0;
    this.amorce = !p.forme;
    this.alterne = 0;
    this.annonce = annonce;
    this.coda = null;
    this.joue = true;
    this.prochain = t;
    this.plan = null;
    this._changerLieu(p.ambiance, t);
    this.pleurage.gain.setTargetAtTime(this.essai && this.essai.sansPleurage ? 0 : (p.pleurage ?? 1), t, 0.3);
    this.nappeHaut.frequency.setTargetAtTime(p.nappeGrave ? 95 : 200, t, 0.3);      // certains morceaux reposent sur un lit grave
    this.tremProf.gain.setTargetAtTime(p.nappe && p.nappe.tremolo ? p.nappe.tremolo * 0.5 : 0, t, 0.8);
    this.cordesTrem.gain.setTargetAtTime(p.nappe && p.nappe.tremolo ? 1 - p.nappe.tremolo * 0.5 : 1, t, 0.8);
    const utiles = this._utiles(p);
    this.luthier.oublier(new Set(['piano', ...utiles.map(([inst]) => inst)]));
    this.luthier.chauffer(utiles);
  }

  // Les notes dont un tableau aura besoin : le luthier les calcule d'avance, pendant les temps morts
  _utiles(p) {
    const utiles = [];
    const ajoute = (inst, midi) => { if (INSTRUMENTS[inst]) utiles.push([inst, midi]); };
    const parties = Object.keys(p.harmonie);
    for (const v of p.voix) for (const k of parties) for (const h of p.harmonie[k]) {
      for (const m of [h.b, h.b + 7, h.b + h.tierce, ...h.v]) ajoute(v.inst, m);
    }
    const air = parties.flatMap((k) => p.air[k].flat());
    if (p.air.levee) air.push(...p.air.levee.A, ...p.air.levee.B);
    for (const inst of [].concat(p.chant.inst)) for (const n of air) ajoute(inst, n.midi);
    if (p.chant.double) for (const n of air) ajoute(p.chant.double.inst, n.midi + p.chant.double.octave);
    if (p.accomp) for (const k of parties) for (const n of p.accomp[k].flat()) ajoute('piano', n.midi);
    return utiles;
  }

  // Un bus par instrument : son niveau direct et sa part des deux salles
  _bus(inst) {
    let b = this.fixes.get(inst) || this.bus.get(inst);
    if (!b) {
      const ctx = this.ctx, [court, long] = this.part.salle, k = SALLE[inst] ?? (inst === 'perc' && this.part.batterie ? 0.35 : 1);
      const entree = ctx.createGain();
      entree.gain.value = this.part.niveau ?? 1;
      entree.connect(this.musique);
      const ec = ctx.createGain(), el = ctx.createGain();
      ec.gain.value = court * k; el.gain.value = long * k * 0.75;
      entree.connect(ec).connect(this.revCourt);
      entree.connect(el).connect(this.revLong);
      b = { entree };
      this.bus.set(inst, b);
    }
    return b;
  }

  /* -------------------------------- voix --------------------------------- */

  // Une note d'instrument pincé ou frappé : le tampon calculé par le luthier, assombri si elle est
  // jouée doucement (comme un doigt qui pince moins fort), posée dans l'espace
  _note(inst, midi, t, vel, o = {}) {
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = this.luthier.note(inst, midi);
    src.detune.value = (Math.random() - 0.5) * 5;
    this.pleurage.connect(src.detune);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.value = Math.min(10000, 3 * mtof(midi) + 1200 + 9000 * Math.pow(vel, 1.5));
    const g = ctx.createGain();
    g.gain.value = vel * (NIVEAU[inst] ?? 0.5) * (o.gain ?? 1);
    if (o.duree) g.gain.setTargetAtTime(0, t + o.duree, o.etouffe ?? 0.09);
    const pan = ctx.createStereoPanner();
    pan.pan.value = clamp((o.pan ?? 0) + (Math.random() - 0.5) * 0.2, -1, 1);
    src.connect(lp).connect(g).connect(pan).connect(o.vers || this._bus(inst).entree);
    src.start(t);
  }

  _percussion(nom, t, vel, vers) {
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = this.luthier.percussion(nom);
    src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.05;
    const g = ctx.createGain();
    g.gain.value = vel;
    const pan = ctx.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 0.3;
    src.connect(g).connect(pan).connect(vers || this.touche);
    src.start(t);
    if (nom === 'kick') {
      this.pompe.gain.setValueAtTime(1, t + 0.02);
      this.pompe.gain.linearRampToValueAtTime(0.74, t + 0.06);
      this.pompe.gain.setTargetAtTime(1, t + 0.08, 0.11);
    }
  }

  // Une note de cordes tenue
  _corde(midi, t, duree, vel, attaque = 0.45, relache = 0.9, glisse = 0) {
    const ctx = this.ctx, f = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.value = 400 + 1.2 * f + 1500 * vel;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.11, t + attaque);
    g.gain.setTargetAtTime(0, t + duree, relache / 3);
    lp.connect(g).connect(this.cordesIn);
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.archet);
      o.frequency.setValueAtTime(f, t);
      if (glisse) o.frequency.exponentialRampToValueAtTime(f * Math.pow(2, glisse / 12), t + duree);
      o.detune.value = det + (Math.random() - 0.5) * 4;
      this.vibratoProf.connect(o.detune);
      o.connect(lp);
      o.start(t); o.stop(t + duree + relache * 2);
    }
  }

  _souffle(t, duree, f0, f1, vel, vers, q = 0.8) {
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = this.blancBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + duree);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + duree * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
    src.connect(bp).connect(g).connect(vers || this.touche);
    src.start(t, Math.random() * 2); src.stop(t + duree + 0.05);
  }

  _taire(t) {
    if (!this.solistes) return;
    for (const s of Object.values(this.solistes)) s.taire(t);
  }

  /* ------------------------------ séquenceur ----------------------------- */

  _pas(t) {
    const p = this.part;
    if (this.pas === 0) this._debutMesure(t);
    const pl = this.plan, h = pl.h, s = this.pas;

    // --- l'air : les notes de la mesure, et à la fin de la huitième la levée de la partie suivante
    if (pl.rang >= 0) {
      // (la dernière mesure d'un épilogue ne garde que sa note longue : l'air reste en suspens)
      if (!this.amorce) for (const n of p.air[this.partie][this.mes]) if (n.pas === s && n.rang <= pl.rang && !(pl.derniere && n.pas > 0)) this._airNote(n, t, pl);
      if (pl.levee) for (const n of pl.levee) if (n.pas === s && n.rang <= pl.rang) this._airNote(n, t, pl);
    }

    // --- l'accompagnement
    for (const v of pl.voix) {
      for (const [pas, src, vel, duree] of v.motif) {
        if (pas < s || pas >= s + 1) continue;
        const quand = t + (pas - s) * pl.dureePas + hasard(0, 0.012);
        const f = vel * v.force * NUANCES[this.mes % NUANCES.length];
        const o = { gain: v.gain, pan: v.pan, duree: duree * pl.dureePas + 0.3, etouffe: 0.22 };
        if (src[0] === 'R') {
          // accord égrené, du grave vers l'aigu
          for (let k = 1; k < src.length; k++) this._note(v.inst, h.v[+src[k]], quand + (k - 1) * 0.03, f * (0.9 + 0.06 * k), o);
        } else {
          const midi = src === 'B' ? h.b : src === 'Q' ? h.b + 7 : src === 'T' ? h.b + h.tierce : src === 'P' ? pl.approche : h.v[+src];
          this._note(v.inst, midi, quand, f, o);
        }
      }
    }

    // --- la main gauche d'un morceau long, écrite note à note ; tout reste sous la pédale
    if (pl.accomp) {
      const main = this.essai ? this.essai.main : 'piano';
      for (const n of pl.accomp) {
        if (n.pas < s || n.pas >= s + 1) continue;
        this._note(n.inst || main, n.midi, t + (n.pas - s) * pl.dureePas + hasard(0, 0.016), n.force * pl.force * NUANCES[this.mes % NUANCES.length], { gain: 0.7, duree: n.duree * pl.dureePas + 0.6, etouffe: 0.4 });
      }
    }

    // --- les percussions
    if (pl.perc) {
      for (const [pas, nom, vel] of pl.perc.m) {
        if (pas < s || pas >= s + 1) continue;
        this._percussion(nom, t + (pas - s) * pl.dureePas, vel * pl.perc.force, this._bus('perc').entree);
      }
    }
    // dernière vie : un cœur bat sous la musique, deux fois par mesure
    if (this.danger && s % (p.pasParMesure / 2) === 0) {
      this._percussion('coeur', t, 0.36);
      this._percussion('coeur', t + 0.24, 0.22);
    }

    // --- les ornements
    if (pl.ornements) for (const o of pl.ornements) if (o.pas === s) o.joue(t);

    this.pas++;
    if (this.pas >= p.pasParMesure) { this.pas = 0; this._finMesure(); }
  }

  // Une note de l'air, au premier plan ; sa doublure éventuelle, très en retrait
  _airNote(n, t, pl) {
    const c = this.part.chant;
    const vel = 0.66 * pl.force * NUANCES[this.mes % NUANCES.length] * (this.part.forceAir ?? 1);
    const duree = n.duree * pl.dureePas;
    const alterne = Array.isArray(c.inst);
    const inst = this.essai ? this.essai.chant : alterne ? c.inst[this.alterne++ % c.inst.length] : c.inst;
    const midi = n.midi + (this.essai ? this.essai.octave : 0);
    this._chanter(inst, midi, t, duree, vel, n.lie, alterne ? (this.alterne % 2 ? -0.45 : 0.45) : 0);
    if (c.double && pl.b >= c.double.de && !this.essai) this._chanter(c.double.inst, n.midi + c.double.octave, t, duree, vel * (c.double.gain ?? 0.5), n.lie, 0);
    this.pulseQueue.push(t);
  }

  _chanter(inst, midi, t, duree, vel, lie, pan) {
    if (SOLISTES.includes(inst)) this.solistes[inst].note(midi, t, duree, vel, lie);
    // les notes de l'air restent un peu sous la pédale, puis l'étouffoir retombe doucement
    else this._note(inst, midi, t, vel, { pan, gain: 1.15, duree: duree + 1.1, etouffe: 0.35 });
  }

  // Au début de chaque mesure : où en est la toile, qui joue, quoi
  _debutMesure(t) {
    let p = this.part;
    if (this.coda === 'attente') {
      // la toile vient d'être achevée : on saute à la conclusion (les deux dernières mesures de l'air,
      // ou la fin d'un morceau long)
      this.coda = 'cadence';
      this.partie = p.forme ? 'coda' : 'A';
      this.mes = p.forme ? 0 : 6;
      this.amorce = false;
      this._arpege(t, p.harmonie.A[6], 0.42);
      this.pulseQueue.push(t);
    }
    // la lumière de Turner : la seconde partie du tableau commence quand la toile est assez peinte
    if (p.aSuite != null && !this.suite && !this.coda && !this.epilogue && this.progress >= p.aSuite) {
      this._taire(t);
      this._installer(this.tab, true, t, 3);
      p = this.part;
      this._arpege(t, p.harmonie.A[6], 0.4);
    }
    const cadence = this.coda === 'cadence', tenue = this.coda === 'tenue';
    const b = cadence || this.epilogue ? 1 : tenue ? 0.4 : this.b;
    // la partie qui suivra, décidée à la dernière mesure pour en jouer la levée
    const fin = p.air[this.partie].length - 1;
    if (this.mes === fin) {
      if (p.forme) {
        // un morceau long suit sa forme ; arrivé au bout, il reprend là où elle le dit
        this.formeSuivante = this.forme + 1 < p.forme.length ? this.forme + 1 : p.reprise;
        this.suivante = p.forme[this.formeSuivante];
      } else {
        const forme = !this.coda && !this.epilogue && b >= 0.45 ? (this.amorce ? 0 : (this.forme + 1) % FORME.length) : 0;
        this.formeSuivante = forme;
        this.suivante = FORME[forme];
      }
    }
    const H = p.harmonie[this.partie], h = H[this.mes];
    const hs = this.mes === fin ? p.harmonie[this.suivante][0] : H[this.mes + 1];
    // on retient un peu la fin des phrases ; un morceau long respire en plus d'une mesure à l'autre
    let lent = this.mes === fin ? 1.05 : this.mes === 3 ? 1.02 : 1;
    if (p.forme) lent *= ((p.lent && p.lent[this.partie]) || 1) * (1 + 0.02 * Math.sin((this.forme * 8 + this.mes) * 0.9));
    const pl = {
      h, b, dureePas: p.dureePas * lent, approche: hs.b - 1,
      force: 0.6 + 0.4 * b,                    // tout joue plus doucement sur une toile à peine peinte
      rang: -1, levee: null, derniere: false, voix: [], accomp: null, attente: false, perc: null, ornements: null,
    };

    // l'air : d'abord son accroche seule, de loin en loin ; puis tout entier
    if (this.annonce > 0) { pl.rang = Math.max(0, b >= 0.2 ? 1 : 0); pl.force = Math.max(pl.force, 0.9); this.annonce--; }
    else if (cadence || this.epilogue) pl.rang = 1;
    else if (tenue) pl.rang = -1;
    else if (b >= 0.2 || (p.forme && b >= 0.04)) pl.rang = 1;
    else if (b >= 0.04) pl.rang = 0;
    // un morceau long attend, sur sa première mesure, que la toile commence à se peindre
    pl.attente = !!p.forme && pl.rang < 0 && !this.coda;
    pl.derniere = !!this.epilogue && !this.amorce && this.mesEpilogue + 1 >= this.epilogue;
    if (this.mes === fin && !this.coda && !pl.derniere && p.air.levee) pl.levee = p.air.levee[this.suivante];
    this.plan = pl;
    if (this.amorce || pl.attente) return;
    if (p.accomp && !tenue && !(this.essai && this.essai.sansMain)) pl.accomp = p.accomp[this.partie][this.mes];

    // l'accompagnement : chaque voix entre à son heure, avec le motif qui convient à l'avancée
    for (const v of p.voix) {
      if (b < v.de || (this.essai && this.essai.sansMain)) continue;
      let motif = v.motifs[0].m;
      if (!tenue) for (const mo of v.motifs) if (b >= mo.de) motif = mo.m;
      pl.voix.push({ inst: this.essai && v.inst === 'piano' ? this.essai.main : v.inst, gain: v.gain, pan: v.pan, motif, force: (0.6 + 0.4 * clamp((b - v.de) / 0.15, 0, 1)) * pl.force });
    }

    // les percussions : certaines n'entrent qu'avec l'élan du joueur
    const pc = p.perc;
    if (pc && b >= pc.de && !tenue && !this.epilogue && (!pc.tous || this.mes % pc.tous === 0)) {
      pl.perc = { m: pc.m, force: (pc.elan ? 1 - pc.elan + pc.elan * this.elan : 1) * clamp((b - pc.de) / 0.15, 0.3, 1) };
    }

    // la nappe : les trois voix du haut de l'accord, et la plus aiguë doublée à l'octave
    // (dans un morceau long, c'est la partition qui dit quand elle entre et à quelle force)
    const np = p.nappes ? (p.nappes[this.partie] ? { de: 0, gain: p.nappes[this.partie] * 0.7 } : null) : p.nappe;
    if (((np && b >= np.de && !this.epilogue) || (!p.nappes && (cadence || tenue))) && !(this.essai && this.essai.sansNappe)) {
      const duree = p.pasParMesure * pl.dureePas;
      const niveau = (np ? np.gain : 0.35) * (p.nappes ? 1 : cadence ? 1 : tenue ? 0.7 : clamp((b - np.de) / 0.2, 0.35, 1));
      for (const m of [h.v[1], h.v[2], h.v[3], h.v[3] + 12]) this._corde(m, t, duree + 0.4, niveau * NUANCES[this.mes % NUANCES.length] * (m > h.v[3] ? 0.5 : 0.9), 0.9, 1.5);
    }

    // le lit d'un arrangement par paliers : des notes tenues pour toute la partie, sans reprise d'une
    // mesure à l'autre (elles ne doivent ni enfler ni retomber) ; et, au palier de l'élan, un souffle qui monte
    if (this.mes === 0 && p.lits && !this.coda && !(this.essai && this.essai.sansNappe)) {
      const lit = p.lits[this.partie], duree = (fin + 1) * p.pasParMesure * p.dureePas;
      if (lit) for (const m of lit.notes) {
        this._corde(m, t, duree + 1.5, lit.niveau, 2.5, 4.5);
        if (lit.haut) this._corde(m + 12, t, duree + 1.5, lit.haut, 2.5, 4.5);
      }
      if (p.elans && p.elans[this.partie]) this._souffle(t + 0.35 * duree, 0.65 * duree, 700, 4200, 0.6);
    }

    // la batterie d'un morceau long : un motif par partie, qui alterne d'une mesure à l'autre
    const bat = p.batterie && p.batterie[this.partie];
    if (bat && !tenue) pl.perc = { m: bat[this.mes % bat.length], force: 1 };

    pl.ornements = this._ornements(p, pl);

    // le tonnerre, tant que dure l'orage
    if (p.ambiance === 'pluie' && t >= this.tonnerre) {
      this._tonner(t + hasard(0, 1.5), hasard(0.5, 1) * (1 - 0.6 * this.progress));
      this.tonnerre = t + hasard(11, 24);
    }
  }

  // Les ornements propres à certains peintres, tirés au début de la mesure. Tous prennent leurs
  // notes dans l'accord en cours : ils colorent, ils ne chantent pas.
  _ornements(p, pl) {
    const out = [], b = pl.b, n = p.pasParMesure, h = pl.h;
    const accord = [...h.v, h.v[1] + 12, h.v[2] + 12];
    if (p.gouttes && b >= p.gouttes.de && Math.random() < p.gouttes.chance + 0.15 * b) {
      // Monet : une goutte tombe dans le bassin
      out.push({ pas: (Math.random() * n) | 0, joue: (q) => this._note('goutte', accord[(Math.random() * accord.length) | 0], q + hasard(0, 0.2), hasard(0.25, 0.45), { pan: hasard(-0.7, 0.7) }) });
    }
    if (p.cascade && b >= p.cascade.de && this.mes % p.cascade.tous === p.cascade.tous - 1) {
      // Hokusai, Kōrin : le koto dévale quelques cordes vers le premier temps suivant
      const gamme = [...new Set(p.gamme.map((d) => d % 12))];
      const notes = [48, 60, 72].flatMap((o) => gamme.map((d) => p.tonique + d + o)).sort((x, y) => y - x).filter((m) => m <= p.chant.base + 14 && m >= p.chant.base - 8);
      const d0 = (Math.random() * Math.max(1, notes.length - 4)) | 0;
      out.push({ pas: n - 1, joue: (q) => { for (let k = 0; k < 5 && notes[d0 + k]; k++) this._note(p.cascade.inst, notes[d0 + k], q + k * 0.085, 0.26 + 0.04 * k, { pan: -0.5 + 0.25 * k }); } });
    }
    if (p.formes && b >= p.formes.de && Math.random() < p.formes.chance + 0.25 * b) {
      // Kandinsky : un point, une ligne — une note isolée, à contretemps
      out.push({ pas: 1 + 2 * ((Math.random() * n / 2) | 0), joue: (q) => this._note(p.formes.inst, accord[(Math.random() * accord.length) | 0], q, hasard(0.3, 0.45), { pan: hasard(-0.8, 0.8) }) });
    }
    if (p.drips && b >= p.drips.de) {
      // Pollock : des gouttes de tous les instruments du voyage, jetées sur la toile
      const combien = Math.random() < 0.3 + 0.5 * b ? 1 + ((Math.random() * (1 + 2 * b)) | 0) : 0;
      for (let k = 0; k < combien; k++) {
        const inst = p.drips.insts[(Math.random() * p.drips.insts.length) | 0];
        const midi = accord[(Math.random() * accord.length) | 0];
        out.push({ pas: (Math.random() * n) | 0, joue: (q) => this._note(inst, midi, q, hasard(0.26, 0.45), { pan: hasard(-0.85, 0.85), gain: 0.8 }) });
      }
    }
    return out.length ? out : null;
  }

  _finMesure() {
    const fin = this.part.air[this.partie].length - 1;
    if (this.plan.attente) return;
    if (this.coda === 'cadence') {
      if (this.mes >= fin) this.coda = 'tenue'; else this.mes++;
      return;
    }
    if (this.coda === 'tenue') return;
    if (this.epilogue && !this.amorce) {
      this.mesEpilogue++;
      if (this.mesEpilogue >= this.epilogue) {
        // l'air s'arrête ; devant l'exposition complète, un dernier accord, égrené
        if (this.epilogue === 8) this._arpege(this.prochain + this.plan.dureePas + 0.5, this.part.harmonie.A[7], 0.4);
        this.joue = false;
        this.epilogue = 0;
        return;
      }
    }
    if (this.mes < fin) { this.mes++; return; }
    this.partie = this.suivante;
    this.forme = this.formeSuivante;
    this.mes = 0;
    this.amorce = false;
  }

  // Un accord égrené du grave à l'aigu, par l'instrument de l'air (ou le piano, s'il ne se pince pas)
  _arpege(t, h, vel) {
    const c = [].concat(this.part.chant.inst)[0], inst = INSTRUMENTS[c] ? c : 'piano';
    [h.b + 12, ...h.v, h.v[1] + 12, h.v[2] + 12, h.v[3] + 12].forEach((m, k) => this._note(inst, m, t + k * 0.075, vel * (0.7 + 0.05 * k), { pan: -0.5 + 0.14 * k }));
  }

  /* ---------------------------- événements de jeu ------------------------ */

  get muet() { return !this.ctx || !this.part || this.veille || this.fini; }

  // Une note du geste, pour les rares moments qui la méritent : prise dans l'accord en cours, jouée
  // par l'instrument de l'air (ou le piano), sèche
  _toucher(rang, t, vel) {
    const h = this.plan && this.plan.h;
    if (!h) return;
    const c = [].concat(this.part.chant.inst)[0];
    this._note(INSTRUMENTS[c] ? c : 'piano', h.v[rang] + 12, t, vel, { vers: this.touche, gain: 1.8 });
  }

  // Envol : un souffle qui monte
  takeoff(power = 12) {
    if (this.muet) return;
    this._souffle(this.ctx.currentTime, 0.5, 380, 1100, 0.2 + 0.15 * clamp(power / 30, 0, 1));
  }

  // Lumière ramassée : aucun son, seule l'impulsion visuelle (une note à chaque lumière brouillait la musique)
  collect() {
    if (this.muet) return;
    this.pulseQueue.push(this.ctx.currentTime);
  }

  // Plongeon parfait : un coup sourd et un souffle, sans note
  perfect() {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    this._percussion('tambour', t, 0.4);
    this._souffle(t, 0.35, 1400, 420, 0.1);
    this.pulseQueue.push(t);
  }

  // Atterrissage simple : choc feutré, éclaboussure
  land(impact = 10) {
    if (this.muet) return;
    const t = this.ctx.currentTime, v = clamp(impact / 40, 0.08, 1);
    this._percussion('coeur', t, 0.8 * v);
    this._souffle(t, 0.28, 1300, 500, 0.14 * v);
  }

  // Blessure : un coup dans le cadre, et la musique se voile un instant
  hurt() {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    this._percussion('cadre', t, 0.8);
    this._percussion('tambour', t, 0.7);
    this._souffle(t, 0.3, 1200, 200, 0.3);
    this.choc = 1;
  }

  // Vie regagnée : deux notes de l'accord, qui montent
  life() {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    this._toucher(1, t, 0.4);
    this._toucher(2, t + 0.14, 0.46);
  }

  // Coup d'aile : deux battements d'air et une note de l'accord
  flap() {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    this._souffle(t, 0.16, 500, 1500, 0.3, null, 0.7);
    this._souffle(t + 0.1, 0.2, 600, 1700, 0.22, null, 0.7);
    this._toucher(3, t + 0.02, 0.34);
    this.pulseQueue.push(t);
  }

  // Un cadre franchi : le bois du cadre, un souffle, et le nouveau tableau qui présente l'accroche de l'air
  gate(index) {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    this._percussion('cadre', t, 0.6);
    this._souffle(t, 1.1, 1500, 500, 0.1);
    this._taire(t);
    this._installer(index, false, t + 0.45, 3);
    this.b = Math.min(this.b, 0.25);
  }

  // Toile achevée : à la prochaine mesure, la conclusion de l'air, puis l'accord tenu jusqu'au cadre
  acheve() {
    if (this.muet || !this.joue) return;
    this.coda = 'attente';
    if (typeof this.tab === 'number') this.luthier.chauffer(this._utiles(partition(this.tab + 1)));   // le tableau suivant se prépare
  }

  // La toile s'efface : la musique se voile et s'éteint ; reste, plus tard, le début de l'air en
  // mineur, laissé en suspens
  death() {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    this.mort = true;
    this.fini = true;
    this.joue = false;
    this._taire(t);
    this._souffle(t, 2.2, 700, 2400, 0.3);          // le Blanc recouvre tout
    this.musiqueGain.gain.setTargetAtTime(0.5, t, 0.8);
    this._epilogue('epilogue-mineur', 4, t + 3.4);
  }

  // Le voyage s'achève : un dernier accord, puis l'air au piano seul devant l'exposition
  finale() {
    if (this.muet) return;
    const t = this.ctx.currentTime, h = this.part.harmonie.A[7];
    this.fini = true;
    this._taire(t);
    this.joue = false;
    this._arpege(t, h, 0.55);
    for (const m of h.v) this._corde(m, t, 3.2, 0.8, 0.3, 2.5);
    this._note('contrebasse', h.b, t, 0.8);
    this._souffle(t + 0.3, 2.6, 600, 2600, 0.25);     // le Blanc traverse l'écran
    this._epilogue('epilogue', 8, t + 4.6);
  }

  _epilogue(nom, mesures, t) {
    this._installer(nom, false, t, 0);
    this.epilogue = mesures;
    this.mesEpilogue = 0;
    this.b = 1;
  }

  // Reprise après la mort (version de dev) : la musique revient là où elle en était
  reprendre(tab) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.mort = false;
    this.fini = false;
    this.epilogue = 0;
    this._taire(t);
    this.musiqueGain.gain.setTargetAtTime(1, t, 0.5);
    this._installer(tab, false, t + 0.5, 0);
  }

  // Retour à l'accueil : silence
  silence() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.veille = true;
    this.joue = false;
    this.epilogue = 0;
    this._taire(t);
    this._changerLieu(null, t);
    this.sortie.gain.setTargetAtTime(0, t, 0.6);
  }

  /* ------------------------------ mise à jour ---------------------------- */

  // s : { tab, progress, voyage, altitude, speed, vy, ground, hold, elan, danger, blanc }
  update(dt, s) {
    this.pulse *= Math.exp(-dt * 5);
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    this.progress = s.progress;
    this.danger = s.danger && !this.mort;
    this.elan = s.elan || 0;

    // la musique se construit avec la peinture ; plus loin dans le voyage, elle repart d'un peu plus haut
    const plancher = 0.22 * (s.voyage || 0);
    const cible = plancher + (1 - plancher) * s.progress;
    this.b += (cible - this.b) * (1 - Math.exp(-dt / (cible > this.b ? 1.2 : 3)));

    // le séquenceur
    if (this.prochain < now - 0.3) this.prochain = now + 0.05;      // après un accroc, on reprend sans rattraper
    while (this.joue && this.prochain < now + AVANCE) {
      this._pas(Math.max(this.prochain, now + 0.01));
      this.prochain += this.plan.dureePas;
    }

    // le voile sur la musique : le Blanc l'éteint, une blessure la trouble, la mort la ferme
    this.choc *= Math.exp(-dt * 1.6);
    const blanc = s.blanc || 0;
    const plafond = (this.part && this.part.plafond) || 18000;      // un morceau lo-fi garde l'aigu fermé
    const coupe = this.mort ? 1500 : plafond * Math.pow(0.03, Math.max(blanc * blanc, this.choc * 0.75));
    this.voile.frequency.setTargetAtTime(coupe, now, 0.12);
    if (!this.mort) this.musiqueGain.gain.setTargetAtTime(1 - 0.4 * blanc, now, 0.2);
    this.blancGain.gain.setTargetAtTime(0.13 * blanc * blanc, now, 0.2);
    this.blancHiss.gain.setTargetAtTime(0.012 * blanc, now, 0.2);

    // l'altitude ouvre l'espace
    this.ciel.gain.setTargetAtTime(0.3 * clamp((s.altitude - 20) / 60, 0, 1), now, 0.6);

    // vent : hauteur et volume suivent la vitesse ; le plongeon l'assombrit et le gonfle
    const sp = clamp(s.speed / 60, 0, 1);
    const plonge = s.hold && !s.ground ? 1 : 0;
    this.windFilter.frequency.setTargetAtTime((240 + 800 * sp) * (plonge ? 0.6 : 1), now, 0.12);
    this.windGain.gain.setTargetAtTime(this.fini ? 0 : 0.004 + 0.028 * Math.pow(sp, 1.5) + 0.012 * plonge, now, 0.12);
    this.windPan.pan.setTargetAtTime(clamp(s.vy / 60, -0.5, 0.5), now, 0.3);

    // pinceau sur la toile quand on glisse
    const frotte = s.ground && !this.fini ? 0.005 + 0.014 * sp : 0;
    this.brushGain.gain.setTargetAtTime(frotte, now, 0.06);
    this.brushGrain.gain.setTargetAtTime(frotte * 0.35, now, 0.06);
    this.brushFilter.frequency.setTargetAtTime(800 + 500 * sp, now, 0.1);

    // impulsions visuelles calées sur les notes du chant
    while (this.pulseQueue.length && this.pulseQueue[0] <= now) {
      this.pulseQueue.shift();
      this.pulse = 1;
    }

    // bandes d'énergie pour la synesthésie
    this.analyser.getByteFrequencyData(this.spectrum);
    const band = (a, b) => { let e = 0; for (let i = a; i < b; i++) e += this.spectrum[i]; return e / ((b - a) * 255); };
    const k = 1 - Math.exp(-dt * 10);
    this.bands[0] += (clamp((band(0, 3) - 0.55) * 2.4, 0, 1) - this.bands[0]) * k;
    this.bands[1] += (clamp(band(3, 17) * 2.0, 0, 1) - this.bands[1]) * k;
    this.bands[2] += (clamp(band(17, 60) * 4.0, 0, 1) - this.bands[2]) * k;
  }

  suspend() { if (this.ctx) this.ctx.suspend(); }
  resume() { if (this.ctx) this.ctx.resume(); }
}
