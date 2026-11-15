// audio.js — Bande-son générative et réactive, entièrement synthétisée (Web Audio API).
// Nappe harmonique filtrée par l'altitude, vent/pinceau modulé par la vitesse,
// arpèges cristallins pentatoniques sur les envols et les lucioles.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Une couleur harmonique par tableau : accords (5 voix, notes MIDI) + gamme pentatonique
const MUSIC = [
  { // Monet — ré majeur, lumineux
    chords: [[50, 57, 61, 64, 66], [55, 59, 62, 66, 69], [47, 54, 57, 62, 66], [45, 52, 57, 61, 66]],
    scale: [74, 76, 78, 81, 83, 86, 88, 90, 93, 95], density: 0.16,
  },
  { // Van Gogh — si mineur, nocturne
    chords: [[47, 54, 57, 61, 62], [43, 50, 54, 59, 62], [40, 47, 54, 55, 62], [42, 49, 52, 57, 61]],
    scale: [71, 74, 76, 78, 81, 83, 86, 88, 90, 93], density: 0.24,
  },
  { // Hokusai — gamme japonaise (in) sur ré
    chords: [[50, 57, 58, 62, 67], [43, 50, 55, 58, 63], [46, 51, 58, 62, 67], [45, 50, 57, 58, 62]],
    scale: [74, 75, 79, 81, 82, 86, 87, 91, 93, 94], density: 0.20,
  },
  { // Kandinsky — do lydien, éclatant
    chords: [[48, 55, 59, 64, 66], [48, 57, 62, 66, 69], [52, 59, 62, 66, 67], [47, 54, 57, 62, 64]],
    scale: [72, 74, 76, 78, 81, 84, 86, 88, 90, 93], density: 0.42,
  },
];

const BPM = 92;
const STEP = 60 / BPM / 2;       // croche
const STEPS_PER_CHORD = 32;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.bands = [0, 0, 0];      // énergie grave / médium / aigu (pour les shaders)
    this.pulse = 0;              // impulsion visuelle des notes
    this.pulseQueue = [];
    this.style = 0;
    this.chordIdx = 0;
    this.stepIdx = 0;
    this.nextStep = 0;
    this.combo = 0;
    this.comboTime = 0;
    this.fever = 0;
  }

  /* ------------------------------ démarrage ------------------------------ */

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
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

    this.bellBus = ctx.createGain();
    this.bellBus.connect(this.sum);
    const bellEcho = ctx.createGain(); bellEcho.gain.value = 0.42;
    const bellRev = ctx.createGain(); bellRev.gain.value = 0.5;
    this.bellBus.connect(bellEcho).connect(this.echo);
    this.bellBus.connect(bellRev).connect(this.reverb);

    this._buildPad(now);
    this._buildWind();
    this._buildAir(now);

    this.nextStep = now + 0.3;
    this._setChord(MUSIC[0].chords[0], 0.05);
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
    const now = this.ctx.currentTime, sc = MUSIC[this.style].scale;
    const n = clamp(3 + Math.floor(power / 5), 3, 9);
    const start = (Math.random() * 3) | 0;
    for (let i = 0; i < n; i++) {
      const k = start + i;
      const midi = sc[k % sc.length] + (k >= sc.length ? 12 : 0);
      this._bell(midi, now + i * 0.072, 0.15 * (1 - i * 0.05), 1.6 + i * 0.1, 0.9);
      this._visualPulse(now + i * 0.072);
    }
    this._noiseBurst(now, 0.5, 600, 3200, 0.05, 0.8);
  }

  // Luciole : la gamme monte tant que les collectes s'enchaînent
  collect(kind) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = MUSIC[this.style].scale;
    if (now - this.comboTime > 1.6) this.combo = (Math.random() * 3) | 0;
    this.comboTime = now;
    const k = this.combo++;
    const midi = sc[k % sc.length] + 12 * Math.min(1, Math.floor(k / sc.length)) + (kind === 1 ? 12 : 0);
    this._bell(midi, now, 0.13, 1.3, 1.2);
    this._visualPulse(now);
  }

  // Plongeon parfait : coup sourd, accord scintillant, souffle
  perfect(chain) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, sc = MUSIC[this.style].scale;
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

  /* ------------------------------ mise à jour ---------------------------- */

  // s : { altitude, speed, ground, hold, style, fever, vy }
  update(dt, s) {
    this.pulse *= Math.exp(-dt * 5);
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    this.fever = s.fever;

    // nappe : le filtre s'ouvre avec l'altitude
    const alt = clamp(s.altitude / 70, 0, 1);
    this.padFilter.frequency.setTargetAtTime(300 * Math.pow(2, alt * 4.1) + s.speed * 6, now, 0.18);
    this.airGain.gain.setTargetAtTime(clamp((s.altitude - 28) / 50, 0, 1) * 0.9, now, 0.5);

    // vent : hauteur et volume suivent la vitesse ; le plongeon l'assombrit et le gonfle
    const sp = clamp(s.speed / 60, 0, 1);
    const dive = s.hold && !s.ground ? 1 : 0;
    this.windFilter.frequency.setTargetAtTime((320 + 2300 * sp) * (dive ? 0.6 : 1), now, 0.12);
    this.windGain.gain.setTargetAtTime(0.02 + 0.2 * Math.pow(sp, 1.5) + 0.07 * dive, now, 0.12);
    this.windPan.pan.setTargetAtTime(clamp(s.vy / 60, -0.5, 0.5), now, 0.3);

    // pinceau sur la toile : grain irrégulier quand on glisse
    const grain = s.ground ? (0.035 + 0.11 * sp) * (0.55 + 0.9 * Math.random()) : 0;
    this.brushGain.gain.setTargetAtTime(grain, now, 0.03);
    this.brushFilter.frequency.setTargetAtTime(3800 + 3500 * sp, now, 0.1);

    // séquenceur génératif
    if (s.style !== this.style) {
      this.style = s.style;
      this.chordIdx = 0;
      this._setChord(MUSIC[this.style].chords[0], 0.9);
      this.stepIdx = 0;
    }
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
    const m = MUSIC[this.style];
    const i = this.stepIdx++;
    if (i > 0 && i % STEPS_PER_CHORD === 0) {
      this.chordIdx = (this.chordIdx + 1) % m.chords.length;
      this._setChord(m.chords[this.chordIdx], 0.9);
    }
    // pizzicati épars tirés de l'accord courant ; plus denses dans l'ivresse de vitesse
    const strong = i % 4 === 0;
    const p = m.density * (strong ? 1.5 : 0.8) + this.fever * 0.4;
    if (Math.random() < p) {
      const tone = this.chord[(Math.random() * 5) | 0] + (Math.random() < 0.6 ? 12 : 24);
      this._bell(tone, when, strong ? 0.07 : 0.045, 0.9, 0.5);
      this._visualPulse(when);
    }
  }

  suspend() { if (this.ctx) this.ctx.suspend(); }
  resume() { if (this.ctx) this.ctx.resume(); }
}
