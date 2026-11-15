// audio.js — Bande-son générative et réactive, entièrement synthétisée (Web Audio API).
// Nappe harmonique filtrée par l'altitude, vent/pinceau modulé par la vitesse,
// arpèges cristallins pentatoniques sur les envols et les lucioles.
// La couleur harmonique (accords, gamme, densité) est fournie par le tableau courant.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const BPM = 92;
const STEP = 60 / BPM / 2;       // croche
const STEPS_PER_CHORD = 32;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.bands = [0, 0, 0];      // énergie grave / médium / aigu (pour les shaders)
    this.pulse = 0;              // impulsion visuelle des notes
    this.pulseQueue = [];
    this.music = null;           // { chords, scale, density } du tableau courant
    this.danger = false;
    this.graceOn = false;
    this.chordIdx = 0;
    this.stepIdx = 0;
    this.nextStep = 0;
    this.combo = 0;
    this.comboTime = 0;
    this.fever = 0;
    this.arc = 0;                // avancée de la toile (0 à 1) : l'ambiance s'ouvre à mesure qu'on la peint
    this.elan = 0;               // élan du joueur (0 à 1) : chaque palier ajoute une voix
  }

  /* ------------------------------ démarrage ------------------------------ */

  start(music) {
    if (this.ctx) {
      // nouvelle partie : la musique reprend son souffle
      const t = this.ctx.currentTime;
      this.ctx.resume();
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(0.85, t, 0.4);
      this.graceOn = false;
      this._setMusic(music);
      return;
    }
    this.music = music;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    const now = ctx.currentTime;

    // chaîne de sortie : somme -> compresseur -> volume général
    this.sum = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4;
    comp.attack.value = 0.008; comp.release.value = 0.3;
    this.master = ctx.createGain();
    this.master.gain.setValueAtTime(0.0001, now);
    this.master.gain.exponentialRampToValueAtTime(0.85, now + 3.5);
    this.sum.connect(comp).connect(this.master).connect(ctx.destination);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.6;
    this.analyser.minDecibels = -72;
    this.analyser.maxDecibels = -14;
    this.spectrum = new Uint8Array(this.analyser.frequencyBinCount);
    comp.connect(this.analyser);

    // réverbération : réponse impulsionnelle synthétique
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(3.8);
    const revOut = ctx.createGain();
    revOut.gain.value = 0.55;
    this.reverb.connect(revOut).connect(this.sum);

    // écho ping-pong pour les cristaux
    const dL = ctx.createDelay(1), dR = ctx.createDelay(1);
    dL.delayTime.value = STEP * 1.5; dR.delayTime.value = STEP * 2;
    const fb = ctx.createGain(); fb.gain.value = 0.36;
    const pL = ctx.createStereoPanner(), pR = ctx.createStereoPanner();
    pL.pan.value = -0.7; pR.pan.value = 0.7;
    this.echo = ctx.createGain();
    this.echo.connect(dL); dL.connect(dR); dR.connect(fb); fb.connect(dL);
    dL.connect(pL).connect(this.sum);
    dR.connect(pR).connect(this.sum);
    dR.connect(this.reverb);

    // les cloches passent par un filtre doux qui retire leurs harmoniques les plus perçantes
    this.bellBus = ctx.createGain();
    const bellTone = ctx.createBiquadFilter();
    bellTone.type = 'lowpass'; bellTone.frequency.value = 4800; bellTone.Q.value = 0.5;
    this.bellBus.connect(bellTone).connect(this.sum);
    const bellEcho = ctx.createGain(); bellEcho.gain.value = 0.3;
    const bellRev = ctx.createGain(); bellRev.gain.value = 0.5;
    bellTone.connect(bellEcho).connect(this.echo);
    bellTone.connect(bellRev).connect(this.reverb);

    this._buildPad(now);
    this._buildWind();
    this._buildAir(now);

    this.nextStep = now + 0.3;
    this._setChord(this.music.chords[0], 0.05);
  }

  _impulse(dur) {
    const ctx = this.ctx, sr = ctx.sampleRate, n = (sr * dur) | 0;
    const buf = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        // la queue s'assombrit avec le temps
        lp += ((Math.random() * 2 - 1) - lp) * (0.75 - 0.6 * t);
        d[i] = lp * Math.pow(1 - t, 2.4);
      }
    }
    return buf;
  }

  _noiseBuffer(dur) {
    const ctx = this.ctx, n = (ctx.sampleRate * dur) | 0;
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Nappe : 5 voix x 2 dents de scie désaccordées -> passe-bas ouvert par l'altitude
  _buildPad(now) {
    const ctx = this.ctx;
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 320;
    this.padFilter.Q.value = 0.9;
    const padGain = ctx.createGain(); padGain.gain.value = 0.5;
    const padRev = ctx.createGain(); padRev.gain.value = 0.6;
    this.padFilter.connect(padGain).connect(this.sum);
    padGain.connect(padRev).connect(this.reverb);

    this.padOsc = [];
    for (let v = 0; v < 5; v++) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = (v / 4) * 1.2 - 0.6;
      const g = ctx.createGain(); g.gain.value = 0.052;
      g.connect(pan).connect(this.padFilter);
      // lente respiration de chaque voix
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + v * 0.017;
      const lg = ctx.createGain(); lg.gain.value = 0.022;
      lfo.connect(lg).connect(g.gain); lfo.start(now);
      const pair = [];
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det + (Math.random() - 0.5) * 3;
        o.connect(g); o.start(now);
        pair.push(o);
      }
      this.padOsc.push(pair);
    }
    // fondamentale grave
    this.sub = ctx.createOscillator(); this.sub.type = 'sine';
    const sg = ctx.createGain(); sg.gain.value = 0.16;
    this.sub.connect(sg).connect(this.sum); this.sub.start(now);
    // lente dérive du filtre
    const fl = ctx.createOscillator(); fl.frequency.value = 0.07;
    const fg = ctx.createGain(); fg.gain.value = 90;
    fl.connect(fg).connect(this.padFilter.frequency); fl.start(now);
  }

  // Vent (passe-bande suivant la vitesse) + frottement du pinceau sur la toile
  _buildWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(3); src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 400; this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windPan = ctx.createStereoPanner();
    src.connect(this.windFilter).connect(this.windGain).connect(this.windPan).connect(this.sum);

    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2400;
    this.brushFilter = ctx.createBiquadFilter();
    this.brushFilter.type = 'bandpass'; this.brushFilter.frequency.value = 5200; this.brushFilter.Q.value = 1.4;
    this.brushGain = ctx.createGain(); this.brushGain.gain.value = 0;
    src.connect(hp).connect(this.brushFilter).connect(this.brushGain).connect(this.sum);
    // le Blanc : grondement grave + souffle de papier
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 170; lp.Q.value = 1.2;
    this.blancGain = ctx.createGain(); this.blancGain.gain.value = 0;
    src.connect(lp).connect(this.blancGain).connect(this.sum);
    const hb = ctx.createBiquadFilter(); hb.type = 'bandpass'; hb.frequency.value = 1900; hb.Q.value = 0.6;
    this.blancHiss = ctx.createGain(); this.blancHiss.gain.value = 0;
    src.connect(hb).connect(this.blancHiss).connect(this.sum);
    src.start();
    this.noiseBuf = src.buffer;
  }

  // Chœur d'air de la stratosphère
  _buildAir(now) {
    const ctx = this.ctx;
    this.airGain = ctx.createGain(); this.airGain.gain.value = 0;
    this.airGain.connect(this.reverb);
    this.airGain.connect(this.sum);
    this.airOsc = [];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(); o.type = 'sine';
      const g = ctx.createGain(); g.gain.value = 0.03;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13 + i * 0.09;
      const lg = ctx.createGain(); lg.gain.value = 0.025;
      lfo.connect(lg).connect(g.gain); lfo.start(now);
      o.connect(g).connect(this.airGain); o.start(now);
      this.airOsc.push(o);
    }
  }

  // changement de tableau : nouvelle tonalité
  _setMusic(music) {
    this.music = music;
    this.chordIdx = 0;
    this.stepIdx = 0;
    this._setChord(music.chords[0], 0.9);
  }

  _setChord(chord, glide) {
    const now = this.ctx.currentTime;
    this.chord = chord;
    for (let v = 0; v < 5; v++) {
      const f = mtof(chord[v]);
      for (const o of this.padOsc[v]) o.frequency.setTargetAtTime(f, now, glide);
    }
    this.sub.frequency.setTargetAtTime(mtof(chord[0] - 12), now, glide);
    for (let i = 0; i < 3; i++) this.airOsc[i].frequency.setTargetAtTime(mtof(chord[i + 2] + 24), now, glide * 1.5);
  }

  /* -------------------------------- voix --------------------------------- */

  // Cloche cristalline : porteuse sinus + modulation de fréquence brève + octave
  _bell(midi, when, vel, dur = 1.8, bright = 1) {
    const ctx = this.ctx, f = mtof(midi);
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, when);
    out.gain.exponentialRampToValueAtTime(vel, when + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    const car = ctx.createOscillator(); car.type = 'sine'; car.frequency.value = f;
    const mod = ctx.createOscillator(); mod.type = 'sine'; mod.frequency.value = f * 3.51;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 1.6 * bright, when);
    mg.gain.exponentialRampToValueAtTime(1, when + 0.25);
    mod.connect(mg).connect(car.frequency);
    const oct = ctx.createOscillator(); oct.type = 'triangle'; oct.frequency.value = f * 2;
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.22, when);
    og.gain.exponentialRampToValueAtTime(0.001, when + dur * 0.4);
    const pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.4 - 0.7;
    car.connect(out); oct.connect(og).connect(out);
    out.connect(pan).connect(this.bellBus);
    for (const o of [car, mod, oct]) { o.start(when); o.stop(when + dur + 0.05); }
  }

  _noiseBurst(when, dur, f0, f1, vel, q = 1) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, when);
    bp.frequency.exponentialRampToValueAtTime(f1, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vel, when + dur * 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(bp).connect(g).connect(this.sum);
    g.connect(this.reverb);
    src.start(when, Math.random() * 2); src.stop(when + dur + 0.05);
  }

  _thump(when, f0, f1, vel, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f0, when);
    o.frequency.exponentialRampToValueAtTime(f1, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(this.sum);
    o.start(when); o.stop(when + dur + 0.05);
  }

  _visualPulse(when) { this.pulseQueue.push(when); }

  /* ---------------------------- événements de jeu ------------------------ */

  // Envol : arpège ascendant, d'autant plus long que l'élan est fort
  takeoff(power) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    const n = clamp(2 + Math.floor(power / 6), 2, 6);
    const start = (Math.random() * 3) | 0;
    for (let i = 0; i < n; i++) {
      const k = start + i;
      const midi = sc[k % sc.length] + (k >= sc.length ? 12 : 0);
      this._bell(midi, now + i * 0.072, 0.12 * (1 - i * 0.05), 1.6 + i * 0.1, 0.9);
      this._visualPulse(now + i * 0.072);
    }
    this._noiseBurst(now, 0.5, 600, 3200, 0.05, 0.8);
  }

  // Luciole : la gamme monte puis redescend tant que les collectes s'enchaînent, sans grimper d'octave
  collect(kind) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    if (now - this.comboTime > 1.6) this.combo = (Math.random() * 3) | 0;
    this.comboTime = now;
    const k = this.combo++, top = sc.length - 1;
    this._bell(sc[top - Math.abs(k % (2 * top) - top)], now, kind === 1 ? 0.1 : 0.08, 1.1, 0.7);
    this._visualPulse(now);
  }

  // Plongeon parfait : coup sourd, accord scintillant, souffle
  perfect(chain) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    const up = Math.min(chain - 1, 4);
    this._thump(now, 130, 42, 0.5, 0.45);
    this._noiseBurst(now, 0.7, 5000, 500, 0.12, 0.6);
    for (const [i, k] of [0, 2, 4, 7].entries()) {
      this._bell(sc[(k + up) % sc.length] - (i === 0 ? 12 : 0), now + i * 0.035, 0.17, 2.4, 1.5);
    }
    this._visualPulse(now);
  }

  // Atterrissage simple : choc feutré, éclaboussure
  land(impact) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const v = clamp(impact / 40, 0.05, 1);
    this._thump(now, 95, 48, 0.22 * v, 0.22);
    this._noiseBurst(now, 0.3, 2400, 700, 0.07 * v, 0.7);
  }

  // Blessure : coup sourd, craquement, deux cloches qui frottent à un demi-ton
  hurt() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, root = this.music.scale[0] - 12;
    this._thump(now, 170, 36, 0.7, 0.55);
    this._noiseBurst(now, 0.3, 1400, 180, 0.22, 0.5);
    this._bell(root, now, 0.2, 1.4, 2.6);
    this._bell(root + 1, now + 0.02, 0.2, 1.4, 2.6);
  }

  // La toile s'efface : la gamme dégringole, la musique s'éloigne
  death() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    for (let i = 0; i < 7; i++) this._bell(sc[sc.length - 1 - i] - (i > 3 ? 12 : 0), now + 0.1 + i * 0.17, 0.14, 2.6, 0.8);
    this._thump(now, 120, 30, 0.6, 1.2);
    this.graceOn = false;
    this.master.gain.setTargetAtTime(0.28, now, 0.9);
  }

  // Le voyage s'achève : gong, la gamme s'ouvre, la musique s'éloigne
  finale() {
    if (!this.ctx) return;
    this.gate();
    this.defiAll();
    this.graceOn = false;
    this.master.gain.setTargetAtTime(0.28, this.ctx.currentTime, 1.6);
  }

  // Vie regagnée : accord qui s'ouvre
  life() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    [0, 2, 4, 7].forEach((k, i) => this._bell(sc[k], now + i * 0.07, 0.16, 2.2, 1.3));
  }

  wing() {
    if (!this.ctx) return;
    this._bell(this.music.scale[7], this.ctx.currentTime, 0.09, 1.0, 1.0);
  }

  // Coup d'aile : souffle bref et note claire
  flap() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    this._noiseBurst(now, 0.25, 500, 2600, 0.11, 0.7);
    this._bell(sc[4], now, 0.12, 1.1, 1.0);
    this._bell(sc[6], now + 0.06, 0.09, 1.1, 1.0);
    this._visualPulse(now);
  }

  // État de grâce : la gamme entière s'élance
  grace(on) {
    if (!this.ctx) return;
    this.graceOn = on;
    const now = this.ctx.currentTime, sc = this.music.scale;
    if (on) {
      for (let i = 0; i < sc.length; i++) this._bell(sc[i], now + i * 0.045, 0.13, 2.0, 1.5);
      this._thump(now, 90, 40, 0.4, 0.5);
      this._noiseBurst(now, 0.9, 600, 6000, 0.1, 0.5);
    } else {
      this._bell(sc[2], now, 0.1, 1.6, 0.7);
      this._bell(sc[0], now + 0.12, 0.1, 2.0, 0.7);
    }
  }

  // Passage d'un cadre : gong
  gate() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, root = this.music.chords[0][0];
    this._bell(root, now, 0.26, 4.5, 0.7);
    this._bell(root + 7, now + 0.03, 0.14, 4.0, 0.6);
    this._bell(root + 24, now + 0.08, 0.08, 3.0, 1.2);
    this._noiseBurst(now, 1.4, 5000, 900, 0.05, 0.4);
  }

  // Forme rebondissante : chaque forme chante sa note
  bump(note) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    this._bell(sc[note % sc.length], now, 0.18, 1.5, 1.6);
    this._thump(now, 240, 110, 0.22, 0.12);
    this._visualPulse(now);
  }

  // Fleur-trampoline : rebond qui monte
  pad() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    this._thump(now, 150, 430, 0.3, 0.2);
    this._bell(sc[3], now + 0.03, 0.14, 1.4, 1.2);
    this._visualPulse(now);
  }

  boost() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    this._noiseBurst(now, 0.35, 700, 5200, 0.12, 0.9);
    this._bell(sc[1], now, 0.14, 1.2, 1.4);
    this._bell(sc[4], now + 0.05, 0.14, 1.4, 1.4);
    this._visualPulse(now);
  }

  whoosh() {
    if (!this.ctx) return;
    this._noiseBurst(this.ctx.currentTime, 0.7, 300, 1700, 0.08, 0.6);
  }

  blot() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this._thump(now, 120, 46, 0.4, 0.3);
    this._noiseBurst(now, 0.25, 700, 160, 0.14, 0.6);
  }

  // Toile achevée : l'accord s'ouvre du grave vers l'aigu
  acheve() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.chord.forEach((n, i) => this._bell(n + 12, now + i * 0.09, 0.14, 3.2, 0.9));
    this._bell(this.chord[0] + 36, now + 0.5, 0.1, 3.6, 0.8);
    this._noiseBurst(now, 1.2, 800, 5000, 0.05, 0.5);
  }

  defiAll() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = this.music.scale;
    [0, 2, 4, 5, 7, 9].forEach((k, i) => this._bell(sc[k], now + i * 0.06, 0.15, 2.4, 1.4));
  }

  /* ------------------------------ mise à jour ---------------------------- */

  // s : { altitude, speed, vy, ground, hold, music, progress, elan, fever, danger, blanc }
  update(dt, s) {
    this.pulse *= Math.exp(-dt * 5);
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    this.fever = s.fever;
    this.arc = s.progress;
    this.elan = s.elan;

    // nappe : le filtre s'ouvre avec l'altitude, et peu à peu au fil de la toile
    const alt = clamp(s.altitude / 70, 0, 1);
    this.padFilter.frequency.setTargetAtTime(
      (280 * Math.pow(2, alt * 2.9) + s.speed * 4) * (0.8 + 0.4 * this.arc) * (this.graceOn ? 1.6 : 1), now, 0.18);
    this.airGain.gain.setTargetAtTime(clamp((s.altitude - 28) / 50, 0, 1) * 0.9, now, 0.5);

    // vent : hauteur et volume suivent la vitesse ; le plongeon l'assombrit et le gonfle
    const sp = clamp(s.speed / 60, 0, 1);
    const dive = s.hold && !s.ground ? 1 : 0;
    this.windFilter.frequency.setTargetAtTime((300 + 1500 * sp) * (dive ? 0.6 : 1), now, 0.12);
    this.windGain.gain.setTargetAtTime(0.015 + 0.12 * Math.pow(sp, 1.5) + 0.05 * dive, now, 0.12);
    this.windPan.pan.setTargetAtTime(clamp(s.vy / 60, -0.5, 0.5), now, 0.3);

    // pinceau sur la toile : grain irrégulier quand on glisse
    const grain = s.ground ? (0.02 + 0.05 * sp) * (0.6 + 0.8 * Math.random()) : 0;
    this.brushGain.gain.setTargetAtTime(grain, now, 0.03);
    this.brushFilter.frequency.setTargetAtTime(2800 + 2200 * sp, now, 0.1);

    // séquenceur génératif
    if (s.music !== this.music) this._setMusic(s.music);
    this.danger = s.danger;

    // le Blanc : grondement sourd et frottement de papier quand il approche
    this.blancGain.gain.setTargetAtTime(0.5 * s.blanc * s.blanc, now, 0.2);
    this.blancHiss.gain.setTargetAtTime(0.05 * s.blanc, now, 0.2);
    while (this.nextStep < now + 0.15) {
      this._sequence(this.nextStep);
      this.nextStep += STEP;
    }

    // impulsions visuelles calées sur les notes réellement jouées
    while (this.pulseQueue.length && this.pulseQueue[0] <= now) {
      this.pulseQueue.shift();
      this.pulse = 1;
    }

    // bandes d'énergie pour la synesthésie
    this.analyser.getByteFrequencyData(this.spectrum);
    const band = (a, b) => { let t = 0; for (let i = a; i < b; i++) t += this.spectrum[i]; return t / ((b - a) * 255); };
    const k = 1 - Math.exp(-dt * 10);
    this.bands[0] += (clamp((band(0, 3) - 0.55) * 2.4, 0, 1) - this.bands[0]) * k;
    this.bands[1] += (clamp(band(3, 17) * 2.0, 0, 1) - this.bands[1]) * k;
    this.bands[2] += (clamp(band(17, 60) * 4.0, 0, 1) - this.bands[2]) * k;
  }

  _sequence(when) {
    const m = this.music;
    const i = this.stepIdx++;
    if (i > 0 && i % STEPS_PER_CHORD === 0) {
      this.chordIdx = (this.chordIdx + 1) % m.chords.length;
      this._setChord(m.chords[this.chordIdx], 0.9);
    }
    // l'élan ajoute des voix : un contre-chant au premier palier, une basse qui marche au second
    if (this.elan >= 0.34 && i % 4 === 1) {
      this._bell(m.scale[(i * 5 + this.chordIdx * 2) % 7] - 12, when, 0.04, 0.6, 0.5);
    }
    if (this.elan >= 0.67 && i % 2 === 0) {
      const f = mtof(this.chord[i % 4 === 0 ? 0 : 1]);
      this._thump(when, f * 1.03, f, 0.14, 0.42);
    }
    // pizzicati épars tirés de l'accord courant ; rares sur la toile vierge, ils s'étoffent à
    // mesure qu'elle se peint, et se resserrent dans l'ivresse de vitesse
    const strong = i % 4 === 0;
    const p = m.density * (strong ? 1.5 : 0.8) * (0.45 + 0.55 * this.arc) + this.fever * 0.25;
    // dernière vie : un cœur bat sous la musique
    if (this.danger && i % 4 === 0) {
      this._thump(when, 58, 38, 0.30, 0.20);
      this._thump(when + STEP * 0.75, 52, 36, 0.20, 0.18);
    }
    // état de grâce : la gamme ruisselle à chaque croche
    if (this.graceOn) {
      const sc = m.scale;
      this._bell(sc[(i * 3) % sc.length] - (i % 2 ? 12 : 0), when, 0.06, 0.7, 1.4);
      this._visualPulse(when);
    }
    if (Math.random() < p) {
      // registre : grave et feutré d'abord, plus scintillant à l'approche du cadre
      const tone = this.chord[(Math.random() * 5) | 0] + (Math.random() < 0.85 - 0.45 * this.arc ? 12 : 24);
      this._bell(tone, when, strong ? 0.07 : 0.045, 0.9, 0.5);
      this._visualPulse(when);
    }
  }

  suspend() { if (this.ctx) this.ctx.suspend(); }
  resume() { if (this.ctx) this.ctx.resume(); }
}
