// audio.js — La direction sonore : des « Tableaux d'une exposition » rêvés.
//
// Un seul thème traverse le voyage (partition.js). Chaque tableau en joue sa variation, avec ses
// instruments (lutherie.js), son lieu (eau, mer, pluie, ruisseau) et sa salle. Tout est synthétisé :
// aucun fichier son.
//
// La musique raconte ce que fait le joueur :
//   - la toile vierge est presque muette ; le thème n'y est qu'esquissé (ses notes piliers), puis
//     il se remplit et l'accompagnement entre, couche après couche, à mesure que la toile se peint ;
//   - une toile achevée se conclut par une cadence ; chaque cadre franchi s'ouvre sur les premières
//     notes du thème, dans la tonalité et la voix du nouveau peintre ;
//   - chaque plongeon parfait joue la note suivante du thème : une série de plongeons le chante ;
//   - le Blanc qui approche éteint la musique comme il efface la peinture.

import { rendre, rendrePercussion, rendreGoutte, salle, bruit, alea, mtof, INSTRUMENTS } from './lutherie.js';
import { partition, NUANCES } from './partition.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hasard = (a, b) => a + Math.random() * (b - a);

const AVANCE = 0.15;          // secondes de partition programmées à l'avance
// Niveau de chaque instrument dans le mélange, et part de salle qu'il reçoit
const NIVEAU = {
  harpe: 0.5, guitare: 0.5, koto: 0.54, pizz: 0.55, contrebasse: 0.75, kalimba: 0.46, marimba: 0.5,
  vibraphone: 0.42, celesta: 0.3, handpan: 0.5, rhodes: 0.4, goutte: 0.22,
};
const SALLE = { contrebasse: 0.25, pizz: 0.7, marimba: 0.7, rhodes: 0.7 };
const SOLISTES = ['violoncelle', 'flute', 'shakuhachi'];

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
    this.mes = 0;                // mesure du cycle de seize
    this.pas = 0;                // pas dans la mesure
    this.prochain = 0;           // heure du prochain pas
    this.b = 0;                  // construction de la musique (0 à 1) : suit la peinture de la toile
    this.progress = 0;
    this.annonce = 0;            // mesures d'annonce restantes après un cadre : le thème s'y présente
    this.coda = null;            // après l'achèvement : 'attente', 'cadence', puis 'tenue' jusqu'au cadre
    this.epilogue = false;
    this.fil = 0;                // où en est le thème que jouent les plongeons parfaits
    this.rangCollecte = 0;
    this.derniereCollecte = 0;
    this.danger = false;
    this.elan = 0;
    this.mort = false;
    this.choc = 0;               // voile passager après une blessure
    this.veille = false;         // à l'accueil : silence, les événements du pilote automatique sont ignorés
    this.fini = false;           // la partie est finie (mort ou fin du voyage) : plus de bruits de geste
    this.alterne = 0;            // Seurat : le chant passe d'un instrument à l'autre, note à note
    this.entiers = 0;            // cycles où le thème a été chanté en entier, dans ce tableau
    this.repos = false;
    this.horsLigne = false;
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
    this.epilogue = false;
    this.coda = null;
    this.fil = 0;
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
    this.musique.connect(grave).connect(this.voile).connect(this.musiqueGain).connect(this.somme);

    // deux salles : l'atelier (courte, proche) et la grande salle (longue, sombre)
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

  // Cordes d'ensemble : chaque note est deux oscillateurs au timbre d'archet, à peine désaccordés ;
  // un chœur de trois retards modulés donne l'épaisseur d'un pupitre
  _construireCordes() {
    const ctx = this.ctx;
    const n = 28, re = new Float32Array(n + 1), im = new Float32Array(n + 1);
    for (let k = 1; k <= n; k++) im[k] = (k % 2 ? 1 : 0.8) / Math.pow(k, 1.25);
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
    // trémolo d'archet (Munch, l'orage de Turner) : profondeur réglée par tableau
    this.tremLfo = ctx.createOscillator();
    this.tremLfo.frequency.value = 10.5;
    this.tremProf = ctx.createGain();
    this.tremProf.gain.value = 0;
    this.tremLfo.connect(this.tremProf).connect(this.cordesTrem.gain);
    this.tremLfo.start();
    const cph = ctx.createBiquadFilter();          // les cordes sont un halo au-dessus, pas un tapis en dessous
    cph.type = 'highpass'; cph.frequency.value = 200; cph.Q.value = 0.6;
    this.cordesTrem.connect(cph).connect(out);
    this.cordesOut = out;
    // vibrato commun, léger
    this.vibrato = ctx.createOscillator();
    this.vibrato.frequency.value = 5.1;
    this.vibratoProf = ctx.createGain();
    this.vibratoProf.gain.value = 5;
    this.vibrato.connect(this.vibratoProf);
    this.vibrato.start();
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
    out.connect(this.lieux);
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
    const p = partition(tab, suite);
    this.tab = tab;
    this.suite = suite;
    this.part = p;
    this.bus = new Map();
    for (const f of this.fixes.values()) {
      f.entree.gain.setTargetAtTime(p.niveau ?? 1, t, 0.6);
      f.ec.gain.setTargetAtTime(p.salle[0], t, 0.6);
      f.el.gain.setTargetAtTime(p.salle[1] * 0.75, t, 0.6);
    }
    this.mes = 0;
    this.pas = 0;
    this.entiers = 0;
    this.repos = false;
    this.alterne = 0;
    this.annonce = annonce;
    this.coda = null;
    this.joue = true;
    this.prochain = t;
    this.plan = null;
    this._changerLieu(p.ambiance, t);
    this.tremProf.gain.setTargetAtTime(p.nappe && p.nappe.tremolo ? p.nappe.tremolo * 0.5 : 0, t, 0.8);
    this.cordesTrem.gain.setTargetAtTime(p.nappe && p.nappe.tremolo ? 1 - p.nappe.tremolo * 0.5 : 1, t, 0.8);
    const utiles = this._utiles(p);
    this.luthier.oublier(new Set(['harpe', ...utiles.map(([inst]) => inst)]));
    this.luthier.chauffer(utiles);
  }

  // Les notes dont un tableau aura besoin : le luthier les calcule d'avance, pendant les temps morts
  _utiles(p) {
    const utiles = [];
    const ajoute = (inst, midi) => { if (INSTRUMENTS[inst]) utiles.push([inst, midi]); };
    for (const v of p.voix) for (const h of p.harmonie) {
      for (const m of [h.b, h.b + 7, h.b + h.tierce, ...h.v]) ajoute(v.inst, m);
    }
    for (const inst of [].concat(p.chant.inst)) for (const mes of p.melodie) for (const n of mes) ajoute(inst, n.midi);
    if (p.chant.double) for (const mes of p.melodie) for (const n of mes) ajoute(p.chant.double.inst, n.midi + p.chant.double.octave);
    return utiles;
  }

  // Un bus par instrument : son niveau direct et sa part des deux salles
  _bus(inst) {
    let b = this.fixes.get(inst) || this.bus.get(inst);
    if (!b) {
      const ctx = this.ctx, [court, long] = this.part.salle, k = SALLE[inst] ?? 1;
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
    src.detune.value = (Math.random() - 0.5) * 7;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.value = Math.min(10000, 3 * mtof(midi) + 1200 + 9000 * Math.pow(vel, 1.5));
    const g = ctx.createGain();
    g.gain.value = vel * (NIVEAU[inst] ?? 0.5) * (o.gain ?? 1);
    if (o.duree) g.gain.setTargetAtTime(0, t + o.duree, 0.09);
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
  }

  // Une note de cordes tenue
  _corde(midi, t, duree, vel, attaque = 0.45, relache = 0.9, glisse = 0) {
    const ctx = this.ctx, f = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.value = 500 + 1.4 * f + 2400 * vel;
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
    const pl = this.plan, h = pl.h, s = this.pas, b = pl.b;
    const force = pl.force;

    // --- le chant
    if (pl.rang >= 0) {
      const c = p.chant;
      for (const n of p.melodie[this.mes]) {
        if (n.pas !== s || n.rang > pl.rang) continue;
        const vel = 0.62 * force * NUANCES[this.mes] * (n.rang === 0 ? 1 : 0.92);
        const duree = n.duree * pl.dureePas;
        const inst = Array.isArray(c.inst) ? c.inst[this.alterne++ % c.inst.length] : c.inst;
        const pan = Array.isArray(c.inst) ? (this.alterne % 2 ? -0.45 : 0.45) : 0;
        this._chanter(inst, n.midi, t, duree, vel, n.lie && pl.rang === 2, pan);
        if (c.double && b >= c.double.de) {
          this._chanter(c.double.inst, n.midi + c.double.octave, t, duree, vel * (c.double.gain ?? 0.6), n.lie && pl.rang === 2, 0);
        }
        if (c.echo && b >= c.echo.de && (!c.echo.cellule || n.cellule === c.echo.cellule)) {
          this._chanter(c.echo.inst || inst, n.midi + c.echo.octave, t + c.echo.pas * pl.dureePas, duree, vel * c.echo.gain, false, -pan);
        }
        this.pulseQueue.push(t);
      }
    }

    // --- l'accompagnement
    for (const v of pl.voix) {
      for (const [pas, src, vel, duree] of v.motif) {
        if (pas < s || pas >= s + 1) continue;
        const quand = t + (pas - s) * pl.dureePas + hasard(0, 0.012);
        const houle = v.houle ? 1 + v.houle * Math.sin(Math.PI * 2 * pas / p.pasParMesure - Math.PI / 2) : 1;
        const f = vel * v.force * houle * NUANCES[this.mes];
        const o = { gain: v.gain, pan: v.pan, duree: duree ? duree * pl.dureePas + 0.25 : 0 };
        if (src[0] === 'R') {
          // accord égrené, du grave vers l'aigu
          for (let k = 1; k < src.length; k++) this._note(v.inst, h.v[+src[k]], quand + (k - 1) * 0.03, f * (0.9 + 0.06 * k), o);
        } else {
          const haut = src.endsWith('^') ? 12 : 0, c = src[0];
          const midi = c === 'B' ? h.b : c === 'Q' ? h.b + 7 : c === 'T' ? h.b + h.tierce : c === 'P' ? pl.approche : h.v[+c];
          this._note(v.inst, midi + haut, quand, f, o);
        }
      }
    }

    // --- les percussions
    if (pl.perc) {
      for (const [pas, nom, vel] of pl.perc.m) {
        if (pas < s || pas >= s + 1) continue;
        this._percussion(nom, t + (pas - s) * pl.dureePas, vel * pl.perc.force, this._bus('perc').entree);
      }
    }
    // dernière vie : un cœur bat sous la musique, sur chaque temps
    if (this.danger && s % (2 * p.div) === 0) {
      this._percussion('coeur', t, 0.36);
      this._percussion('coeur', t + 0.24, 0.22);
    }

    // --- les ornements
    if (pl.ornements) for (const o of pl.ornements) if (o.pas === s) o.joue(t);

    this.pas++;
    if (this.pas >= p.pasParMesure) { this.pas = 0; this._finMesure(); }
  }

  _chanter(inst, midi, t, duree, vel, lie, pan) {
    if (SOLISTES.includes(inst)) {
      this.solistes[inst].note(midi, t, duree, vel, lie);
    } else {
      this._note(inst, midi, t, vel, { pan, gain: 1.15 });
    }
  }

  // Au début de chaque mesure : où en est la toile, qui joue, quoi
  _debutMesure(t) {
    let p = this.part;
    if (this.coda === 'attente') { this.coda = 'cadence'; this.mes = 14; this._eclore(t); }
    // la lumière de Turner : la seconde partie commence quand la toile est assez peinte
    if (p.aSuite != null && !this.suite && !this.coda && !this.epilogue && this.progress >= p.aSuite) {
      this._taire(t);
      this._installer(this.tab, true, t, 2);
      p = this.part;
      this._glissando(t, 0.5);
    }
    const cadence = this.coda === 'cadence', tenue = this.coda === 'tenue';
    const b = cadence || this.epilogue ? 1 : tenue ? 0.5 : this.b;
    if (this.mes === 0) {
      // en tête de cycle : une fois le thème entendu en entier, un cycle sur deux le fait attendre huit mesures
      this.repos = b >= 0.35 && this.entiers % 2 === 1;
      if (b >= 0.35) this.entiers++;
    }
    const h = p.harmonie[this.mes];
    const suivant = p.harmonie[(this.mes + 1) % 16];
    // respiration du tempo : on retient un peu la fin des deux phrases
    let lent = this.mes === 15 ? 1.07 : this.mes === 7 ? 1.03 : 1;
    if (p.ralenti && this.mes === 15) lent += p.ralenti;      // la boîte à musique de Klee se détend
    const pl = {
      h, b, dureePas: p.dureePas * lent, approche: suivant.b - 1,
      force: 0.6 + 0.4 * b,                    // tout joue plus doucement sur une toile à peine peinte
      rang: -1, voix: [], perc: null, ornements: null,
    };

    // le chant : esquissé (ses piliers), puis le premier temps de chaque mesure, puis entier ;
    // une fois entier, un cycle sur deux lui laisse huit mesures de silence
    if (this.annonce > 0) { pl.rang = 2; pl.force = Math.max(pl.force, 0.9); this.annonce--; }
    else if (cadence || this.epilogue) pl.rang = 2;
    else if (tenue) pl.rang = -1;
    else if (b >= 0.35) pl.rang = this.repos && this.mes < 8 ? -1 : 2;
    else if (b >= 0.15) pl.rang = 1;
    else if (b >= 0.02) pl.rang = 0;

    // l'accompagnement : chaque voix entre à son heure, avec le motif qui convient à l'avancée
    const annonce = pl.rang === 2 && b < 0.08;
    for (const v of p.voix) {
      if (b < v.de && !(annonce && v === p.voix[0])) continue;
      let motif = v.motifs[0].m;
      for (const mo of v.motifs) if (b >= mo.de) motif = mo.m;
      if (tenue) motif = v.motifs[0].m;
      pl.voix.push({ inst: v.inst, gain: v.gain, pan: v.pan, houle: v.houle, motif, force: (0.55 + 0.45 * clamp((b - v.de) / 0.15, 0, 1)) * pl.force });
    }

    // les percussions : certaines n'entrent qu'avec l'élan du joueur
    const pc = p.perc;
    if (pc && b >= pc.de && !tenue && !this.epilogue && (!pc.tous || this.mes % pc.tous === 0)) {
      pl.perc = { m: pc.m, force: (pc.elan ? 1 - pc.elan + pc.elan * this.elan : 1) * clamp((b - pc.de) / 0.15, 0.3, 1) };
    }

    // les cordes tenues
    const np = p.nappe;
    if ((np && b >= np.de && !this.epilogue) || cadence || tenue) {
      const duree = p.pasParMesure * pl.dureePas;
      const niveau = (np ? np.gain : 0.35) * (cadence ? 1 : tenue ? 0.7 : clamp((b - np.de) / 0.2, 0.35, 1));
      // les trois voix du haut, et la plus aiguë doublée à l'octave : la nappe plane au-dessus du chant
      for (const m of [h.v[1], h.v[2], h.v[3], h.v[3] + 12]) this._corde(m, t, duree + 0.25, niveau * NUANCES[this.mes] * (m > h.v[3] ? 0.55 : 0.9));
    }

    pl.ornements = this._ornements(p, pl, t);
    this.plan = pl;

    // le tonnerre, tant que dure l'orage
    if (p.ambiance === 'pluie' && t >= this.tonnerre) {
      this._tonner(t + hasard(0, 1.5), hasard(0.5, 1) * (1 - 0.6 * this.progress));
      this.tonnerre = t + hasard(11, 24);
    }
  }

  // Les ornements propres à chaque peintre, tirés au début de la mesure
  _ornements(p, pl, t) {
    const out = [], b = pl.b, n = p.pasParMesure, ton = p.tonique;
    const gamme = (oct) => p.penta.map((d) => ton + d + oct);
    if (p.gouttes && b >= p.gouttes.de && Math.random() < p.gouttes.chance + 0.2 * b) {
      // Monet : une goutte tombe dans le bassin, sur une note du thème
      const notes = gamme(60);
      out.push({ pas: (Math.random() * n) | 0, joue: (q) => this._note('goutte', this._accorder(notes[(Math.random() * 5) | 0]) + (Math.random() < 0.3 ? 12 : 0), q + hasard(0, 0.2), hasard(0.25, 0.5), { pan: hasard(-0.7, 0.7) }) });
    }
    if (p.cascade && b >= p.cascade.de && this.mes % p.cascade.tous === p.cascade.tous - 1) {
      // Hokusai, Kōrin : le koto dévale quelques cordes vers le premier temps suivant
      const notes = [...gamme(48), ...gamme(60), ...gamme(72)].sort((x, y) => y - x).filter((m) => m <= p.chant.base + 19 && m >= p.chant.base - 8);
      const d0 = (Math.random() * (notes.length - 4)) | 0;
      out.push({ pas: n - 1, joue: (q) => { for (let k = 0; k < 5; k++) this._note(p.cascade.inst, notes[d0 + k], q + k * 0.085, 0.3 + 0.05 * k, { pan: -0.5 + 0.25 * k }); } });
    }
    if (p.formes && b >= p.formes.de && Math.random() < p.formes.chance + 0.25 * b) {
      // Kandinsky : un point, une ligne — une note isolée, à contretemps, n'importe où dans la gamme lydienne
      const d = p.formes.gamme[(Math.random() * p.formes.gamme.length) | 0];
      out.push({ pas: 1 + 2 * ((Math.random() * n / 2) | 0), joue: (q) => this._note(p.formes.inst, this._accorder(ton + 48 + d + 12 * ((Math.random() * 2) | 0)), q, hasard(0.3, 0.5), { pan: hasard(-0.8, 0.8) }) });
    }
    if (p.drips && b >= p.drips.de) {
      // Pollock : des gouttes de tous les instruments du voyage, jetées sur la toile
      const combien = Math.random() < 0.3 + 0.5 * b ? 1 + ((Math.random() * (1 + 2.5 * b)) | 0) : 0;
      const notes = [...gamme(60), ...gamme(72)];
      for (let k = 0; k < combien; k++) {
        const inst = p.drips.insts[(Math.random() * p.drips.insts.length) | 0];
        const midi = notes[(Math.random() * notes.length) | 0];
        out.push({ pas: (Math.random() * n) | 0, joue: (q) => this._note(inst, this._accorder(midi), q, hasard(0.28, 0.5), { pan: hasard(-0.85, 0.85), gain: 0.8 }) });
      }
    }
    if (p.cri && b >= p.cri.de && this.mes === 11) {
      // Munch : deux voix de cordes montent en glissant, comme un cri lointain
      out.push({ pas: 0, joue: (q) => {
        const d = n * pl.dureePas * 2;
        this._corde(ton + 69, q, d, 0.5, d * 0.7, 1.2, 4);
        this._corde(ton + 70, q, d, 0.4, d * 0.7, 1.2, 5);
      } });
    }
    return out.length ? out : null;
  }

  _finMesure() {
    if (this.coda === 'cadence') {
      if (this.mes >= 15) this.coda = 'tenue'; else this.mes++;
    } else if (this.coda === 'tenue') {
      this.mes = 15;
    } else if (this.epilogue) {
      this.mes++;
      if (this.mes >= this.epilogue) {
        // le dernier accord, égrené, et le silence
        const h = this.part.harmonie[Math.min(15, this.mes)], t = this.prochain + this.plan.dureePas;
        if (this.epilogue === 16) [h.b, ...h.v, h.v[3] + 5].forEach((m, k) => this._note('harpe', m, t + 0.6 + k * 0.09, 0.42));
        this.joue = false;
        this.epilogue = false;
      }
    } else {
      this.mes = (this.mes + 1) % 16;
    }
  }

  // Glissando de harpe : la gamme du tableau, du grave à l'aigu
  _glissando(t, vel) {
    const p = this.part, notes = [];
    for (const oct of [48, 60, 72]) for (const d of p.penta) notes.push(p.tonique + d + oct);
    notes.filter((m) => m >= 50 && m <= 86).forEach((m, k) => this._note('harpe', m, t + k * 0.055, vel * (0.5 + 0.035 * k), { pan: -0.6 + 0.1 * k }));
  }

  // La toile est achevée : elle s'épanouit, la musique aussi
  _eclore(t) {
    this._glissando(t, 0.5);
    this.pulseQueue.push(t);
  }

  /* ---------------------------- événements de jeu ------------------------ */

  get muet() { return !this.ctx || !this.part || this.veille || this.fini; }

  // Une note ne doit pas frotter d'un demi-ton contre l'accord en cours : si c'est le cas, elle
  // prend la note de l'accord la plus proche
  _accorder(midi) {
    const h = this.plan && this.plan.h;
    if (!h) return midi;
    const classes = [h.b, ...h.v].map((n) => n % 12);
    if (!classes.some((c) => { const d = (midi - c + 120) % 12; return d === 1 || d === 11; })) return midi;
    for (const pas of [1, -1, 2, -2, 3, -3]) if (classes.includes((midi + pas + 120) % 12)) return midi + pas;
    return midi;
  }

  // Une note du geste : l'instrument à cordes pincées du tableau, sèche, dans un registre médium
  _toucher(midi, t, vel, echo) {
    const p = this.part;
    midi = this._accorder(midi);
    const voix = p.voix.find((v) => ['harpe', 'koto', 'guitare', 'kalimba', 'handpan', 'vibraphone'].includes(v.inst));
    const c = [].concat(p.chant.inst)[0];
    const inst = voix ? voix.inst : INSTRUMENTS[c] && c !== 'marimba' ? c : 'harpe';
    while (midi > 79) midi -= 12;
    while (midi < 60) midi += 12;
    this._note(inst, midi, t, vel, { vers: this.touche, gain: 1.8 });
    if (echo) this._note(inst, midi, t + 0.3, vel * 0.4, { vers: this.touche, gain: 1.8 });
  }

  // Envol : un souffle qui monte
  takeoff(power = 12) {
    if (this.muet) return;
    this._souffle(this.ctx.currentTime, 0.5, 380, 1100, 0.2 + 0.15 * clamp(power / 30, 0, 1));
  }

  // Lumière ramassée : une note de cordes tenue, très légère, tirée de l'accord en cours ; les
  // lumières ramassées de suite en montent les notes une à une
  collect() {
    if (this.muet || !this.plan) return;
    const t = this.ctx.currentTime;
    this.pulseQueue.push(t);
    if (t - this.derniereCollecte < 0.8) return;
    if (t - this.derniereCollecte > 4) this.rangCollecte = 0;
    this.derniereCollecte = t;
    const h = this.plan.h, notes = [...h.v, h.v[0] + 12, h.v[1] + 12];
    this._corde(notes[this.rangCollecte++ % notes.length], t, 0.9, 0.34, 0.5, 2.4);
  }

  // Plongeon parfait : un coup sourd, puis la note suivante du thème, une seule fois, et son écho.
  // Une série de plongeons parfaits chante le thème ; la série rompue, il reprend au début.
  perfect(chain = 1) {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    if (chain <= 1) this.fil = 0;
    const notes = this.part.melodie.flat();
    const n = notes[this.fil++ % notes.length];
    this._percussion('tambour', t, 0.4);
    this._souffle(t, 0.35, 1400, 420, 0.1);
    this._toucher(n.midi, t, 0.62, true);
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

  // Vie regagnée : deux notes qui montent
  life() {
    if (this.muet) return;
    const t = this.ctx.currentTime, p = this.part, base = p.chant.base;
    this._toucher(base + p.penta[2] - p.penta[0], t, 0.4, false);
    this._toucher(base + p.penta[3] - p.penta[0], t + 0.14, 0.46, false);
  }

  // Coup d'aile : deux battements d'air et la quinte du ton
  flap() {
    if (this.muet) return;
    const t = this.ctx.currentTime, p = this.part;
    this._souffle(t, 0.16, 500, 1500, 0.3, null, 0.7);
    this._souffle(t + 0.1, 0.2, 600, 1700, 0.22, null, 0.7);
    this._toucher(p.chant.base + p.penta[3] - p.penta[0], t + 0.02, 0.36, false);
    this.pulseQueue.push(t);
  }

  // Un cadre franchi : le bois du cadre, un souffle, et le nouveau tableau qui présente le thème
  gate(index) {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    this._percussion('cadre', t, 0.6);
    this._souffle(t, 1.1, 1500, 500, 0.1);
    this._taire(t);
    this._installer(index, false, t + 0.45, 2);
    this.b = Math.min(this.b, 0.25);
  }

  // Toile achevée : à la prochaine mesure, la cadence (dominante, tonique), puis l'accord tenu
  // jusqu'au cadre suivant
  acheve() {
    if (this.muet || !this.joue) return;
    this.coda = 'attente';
    if (typeof this.tab === 'number') this.luthier.chauffer(this._utiles(partition(this.tab + 1)));   // le tableau suivant se prépare
  }

  // La toile s'efface : la musique se voile et s'éteint ; reste, plus tard, le thème en mineur,
  // inachevé
  death() {
    if (this.muet) return;
    const t = this.ctx.currentTime;
    this.mort = true;
    this.fini = true;
    this.joue = false;
    this._taire(t);
    this._souffle(t, 2.2, 700, 2400, 0.3);          // le Blanc recouvre tout
    this.musiqueGain.gain.setTargetAtTime(0.5, t, 0.8);
    this._epilogue('epilogue-mineur', 8, t + 3.4);
  }

  // Le voyage s'achève : un dernier accord, tous ensemble, puis le thème à la harpe seule devant
  // l'exposition
  finale() {
    if (this.muet) return;
    const t = this.ctx.currentTime, h = this.part.harmonie[15];
    this.fini = true;
    this._taire(t);
    this.joue = false;
    this._glissando(t, 0.6);
    for (const m of h.v) this._corde(m, t, 3.2, 0.8, 0.3, 2.5);
    this._corde(h.b + 12, t, 3.2, 0.7, 0.3, 2.5);
    this._note('contrebasse', h.b, t, 0.8);
    this._souffle(t + 0.3, 2.6, 600, 2600, 0.25);     // le Blanc traverse l'écran
    this._epilogue('epilogue', 16, t + 4.6);
  }

  _epilogue(nom, mesures, t) {
    this._installer(nom, false, t, 0);
    this.epilogue = mesures;
    this.b = 1;
  }

  // Reprise après la mort (version de dev) : la musique revient là où elle en était
  reprendre(tab) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.mort = false;
    this.fini = false;
    this.epilogue = false;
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
    this.epilogue = false;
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
    const coupe = this.mort ? 1500 : 18000 * Math.pow(0.03, Math.max(blanc * blanc, this.choc * 0.75));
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
