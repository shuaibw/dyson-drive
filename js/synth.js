'use strict';
/*
 * Fallback soundtrack: a procedurally sequenced 118 BPM synthwave piece built from raw
 * Web Audio nodes. Its arrangement follows the same fractional timeline as the game
 * (ambient drop, escalation, solar storm, climax), so every phase can be tested
 * without loading a file.
 */
(function () {
  const DS = window.DS;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // C  G  Am F | C  G  F  G
  const PROG = [[48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48], [48, 52, 55], [43, 47, 50], [41, 45, 48], [43, 47, 50]];
  const ARP = [0, 2, 3, 2, 4, 3, 2, 3, 5, 4, 3, 2, 3, 2, 1, 2];
  const LEAD = [
    [76, 0, 79, 0, 84, 0, 83, 79], [74, 0, 79, 0, 83, 0, 81, 79],
    [72, 0, 76, 0, 81, 0, 79, 76], [77, 0, 81, 0, 84, 0, 81, 77],
    [76, 79, 84, 0, 88, 0, 86, 84], [83, 0, 86, 0, 91, 0, 86, 83],
    [81, 0, 84, 0, 89, 0, 88, 84], [86, 0, 83, 0, 79, 0, 74, 0],
  ];

  class SynthTrack {
    constructor(ctx, out) {
      this.ctx = ctx;
      this.bpm = 118;
      this.stepDur = 60 / this.bpm / 4;
      this.bars = 148;
      this.duration = this.bars * 16 * this.stepDur; // ≈ 5:01
      this.t0 = 0;
      this.nextStep = 0;
      this.started = false;

      // bus → compressor → out ; "duck" gives the bass/pads their side-chain pump.
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.ratio.value = 4;
      this.master = ctx.createGain();
      this.master.gain.value = 0.85;
      this.bus = ctx.createGain();
      this.duck = ctx.createGain();
      this.duck.connect(this.bus);
      this.bus.connect(this.comp);
      this.comp.connect(this.master);
      this.master.connect(out);

      // Dotted-eighth echo for arps and lead.
      this.delay = ctx.createDelay(1);
      this.delay.delayTime.value = this.stepDur * 3;
      const fb = ctx.createGain();
      fb.gain.value = 0.34;
      const wet = ctx.createGain();
      wet.gain.value = 0.3;
      this.delay.connect(fb);
      fb.connect(this.delay);
      this.delay.connect(wet);
      wet.connect(this.bus);

      const n = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, n, n);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }

    get time() { return this.started ? this.ctx.currentTime - this.t0 : 0; }
    get ended() { return this.started && this.time >= this.duration; }

    start(at) {
      this.started = true;
      this.seek(at || 0);
    }

    seek(t) {
      this.t0 = this.ctx.currentTime - t;
      this.nextStep = Math.ceil(t / this.stepDur);
    }

    stop() {
      this.started = false;
      try { this.master.disconnect(); } catch (e) { /* already gone */ }
    }

    // Call every frame: schedules any 16th-note steps that fall inside the look-ahead.
    update() {
      if (!this.started) return;
      const horizon = this.ctx.currentTime + 0.2;
      let guard = 0;
      while (guard++ < 32) {
        const when = this.t0 + this.nextStep * this.stepDur;
        if (when > horizon) break;
        if (this.nextStep < this.bars * 16 && when >= this.ctx.currentTime - 0.02) this.step(this.nextStep, when);
        this.nextStep++;
      }
    }

    // Which instruments play at fraction f of the track — keyed to the game's own
    // timeline so the test track drops, builds and peaks where the choreography expects.
    arrangement(f) {
      const TL = DS.TIMELINE;
      let i = 0;
      while (i + 1 < TL.length && f >= TL[i + 1].f) i++;
      const s = TL[i], end = i + 1 < TL.length ? TL[i + 1].f : 1, local = (f - s.f) / (end - s.f);
      const full = { kick: 1, snare: 1, hat: 1, bass: 1, arp: 1, pad: 1 };
      switch (s.id) {
        case 'launch': return { pad: 1, arp: 0.6 };
        case 'act1': return full;
        case 'act2': return { ...full, hat16: 1, lead: 0.6 };
        case 'eclipse': return { drone: 1, pad: 0.7 };
        case 'gather': return { pad: 1, arp: 0.8, hat: local > 0.4, roll: local > 0.85, riser: local > 0.85 };
        case 'warden': return { ...full, hat16: 1, bass16: 1 };
        case 'act3':
        case 'warning': return { ...full, hat16: 1, bass16: 1, lead: 1 };
        default:
          if (f >= s.end) return { pad: 1 };
          if (f >= s.climax) return { ...full, hat16: 1, bass16: 1, lead: 1, high: 1 };
          if (f >= s.lull) return { pad: 1, arp: 0.8, drone: 1, roll: f > s.climax - 0.02, riser: f > s.climax - 0.02 };
          return { ...full, hat16: 1, bass16: 1, lead: 1 };
      }
    }

    step(i, t) {
      const s = i % 16, bar = Math.floor(i / 16);
      const f = (i * this.stepDur) / this.duration;
      const A = this.arrangement(f);
      const chord = PROG[bar % 8];

      if (A.kick && s % 4 === 0) this.kick(t);
      if (A.snare && (s === 4 || s === 12)) this.snare(t, 0.5);
      if (A.roll) {
        // Snare roll that tightens toward the end of each bar to build tension.
        const dens = s < 8 ? 4 : s < 12 ? 2 : 1;
        if (s % dens === 0) this.snare(t, 0.14 + 0.02 * s);
      }
      if (A.hat) {
        if (A.hat16) this.hat(t, s % 4 === 2 ? 0.2 : 0.09, s % 4 === 2 ? 0.09 : 0.03);
        else if (s % 4 === 2) this.hat(t, 0.2, 0.08);
      }
      if (A.bass && (A.bass16 || s % 2 === 0)) {
        const up = A.bass16 ? s % 4 === 3 : s % 8 === 6;
        this.bass(t, chord[0] - 12 + (up ? 12 : 0), this.stepDur * (A.bass16 ? 0.9 : 1.7));
      }
      if (A.arp) {
        const tones = [chord[0], chord[1], chord[2], chord[0] + 12, chord[1] + 12, chord[2] + 12];
        this.arp(t, tones[ARP[s]] + 12, 0.11 * A.arp);
      }
      if (A.pad && s === 0) this.pad(t, chord, this.stepDur * 16, 0.05 * A.pad);
      if (A.lead && s % 2 === 0 && (A.lead >= 1 || bar % 8 >= 4)) {
        const n = LEAD[bar % 8][s / 2];
        if (n) this.lead(t, n + (A.high ? 12 : 0), this.stepDur * 1.8);
      }
      if (A.drone && s === 0) this.drone(t, this.stepDur * 16);
      if (A.riser && s === 0) this.riser(t, this.stepDur * 16);
    }

    env(g, t, peak, attack, decay) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    }

    kick(t) {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(155, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
      this.env(g, t, 1.0, 0.002, 0.3);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.35);
      // Side-chain pump.
      this.duck.gain.cancelScheduledValues(t);
      this.duck.gain.setValueAtTime(0.35, t);
      this.duck.gain.linearRampToValueAtTime(1, t + 0.24);
    }

    noiseHit(t, type, freq, q, peak, decay) {
      const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      src.buffer = this.noise;
      src.loopStart = Math.random() * 0.5;
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      this.env(g, t, peak, 0.001, decay);
      src.connect(f); f.connect(g); g.connect(this.bus);
      src.start(t, Math.random() * 0.5); src.stop(t + decay + 0.05);
    }

    snare(t, vol) {
      this.noiseHit(t, 'bandpass', 2600, 0.7, vol, 0.17);
      const c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
      this.env(g, t, vol * 0.5, 0.001, 0.09);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.12);
    }

    hat(t, vol, decay) { this.noiseHit(t, 'highpass', 8500, 0.5, vol, decay); }

    bass(t, midi, dur) {
      const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = mtof(midi);
      f.type = 'lowpass'; f.Q.value = 5;
      f.frequency.setValueAtTime(900, t);
      f.frequency.exponentialRampToValueAtTime(180, t + dur);
      this.env(g, t, 0.32, 0.004, dur);
      o.connect(f); f.connect(g); g.connect(this.duck);
      o.start(t); o.stop(t + dur + 0.05);
    }

    arp(t, midi, vol) {
      const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'square'; o.frequency.value = mtof(midi);
      f.type = 'lowpass'; f.frequency.value = 2600; f.Q.value = 3;
      this.env(g, t, vol, 0.003, 0.15);
      o.connect(f); f.connect(g); g.connect(this.duck); g.connect(this.delay);
      o.start(t); o.stop(t + 0.2);
    }

    pad(t, chord, dur, vol) {
      const c = this.ctx, f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'lowpass'; f.frequency.value = 1100;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.35);
      g.gain.setValueAtTime(vol, t + dur - 0.3);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.25);
      f.connect(g); g.connect(this.duck);
      for (const n of chord) {
        for (const det of [-7, 7]) {
          const o = c.createOscillator();
          o.type = 'sawtooth'; o.frequency.value = mtof(n + 12); o.detune.value = det;
          o.connect(f); o.start(t); o.stop(t + dur + 0.3);
        }
      }
    }

    lead(t, midi, dur) {
      const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sawtooth'; o2.type = 'square';
      o.frequency.value = mtof(midi); o2.frequency.value = mtof(midi); o2.detune.value = 9;
      f.type = 'lowpass'; f.frequency.value = 3400; f.Q.value = 2;
      this.env(g, t, 0.085, 0.01, dur);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.bus); g.connect(this.delay);
      o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
    }

    // Sub-bass swell for the ambient drop.
    drone(t, dur) {
      const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = mtof(24);
      o2.type = 'sawtooth'; o2.frequency.value = mtof(36);
      f.type = 'lowpass'; f.frequency.setValueAtTime(90, t);
      f.frequency.linearRampToValueAtTime(260, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.5, t + dur * 0.5);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.1);
      o.connect(g); o2.connect(f); f.connect(g); g.connect(this.bus);
      o.start(t); o2.start(t); o.stop(t + dur + 0.2); o2.stop(t + dur + 0.2);
    }

    riser(t, dur) {
      const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      src.buffer = this.noise; src.loop = true;
      f.type = 'bandpass'; f.Q.value = 1.5;
      f.frequency.setValueAtTime(500, t);
      f.frequency.exponentialRampToValueAtTime(7000, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.1, t + dur);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.05);
      src.connect(f); f.connect(g); g.connect(this.bus);
      src.start(t); src.stop(t + dur + 0.1);
    }
  }

  DS.SynthTrack = SynthTrack;
})();
