'use strict';
/*
 * AudioEngine — playback (file or built-in synth), real-time FFT analysis and SFX.
 *
 * Every frame it publishes:
 *   level.{bass,mid,high}   adaptive 0..1 band energies
 *   ev.{kick,snare,hat}     transient onsets found by spectral flux in each band
 *   ev.{beat,downbeat}      a phase-locked beat clock that kicks keep nudging into place
 *   pulse / snarePulse      decaying envelopes for visuals
 *   intensity / valley      short-term energy against the running average, for pacing
 *   spectrum                32 log-spaced bars for the HUD visualiser
 */
(function () {
  const DS = window.DS, U = DS.U;

  class Detector {
    constructor(lo, hi, cooldown, k, floor) {
      this.lo = lo; this.hi = hi; this.cooldown = cooldown; this.k = k; this.floor = floor;
      this.avg = 0.02; this.last = -9; this.flux = 0; this.strength = 0;
    }
    // Positive spectral flux in the band against an adaptive threshold.
    run(freq, prev, now, dt) {
      let f = 0;
      for (let i = this.lo; i <= this.hi; i++) { const d = freq[i] - prev[i]; if (d > 0) f += d; }
      f /= (this.hi - this.lo + 1) * 255;
      this.flux = f;
      const thr = this.avg * this.k + this.floor;
      const hit = f > thr && now - this.last > this.cooldown;
      this.avg += (f - this.avg) * Math.min(1, dt * 1.5);
      if (hit) { this.last = now; this.strength = f / thr; }
      return hit;
    }
  }

  /*
   * Sound effects are short recorded samples (CC0, kenney.nl — see assets/sfx/CREDITS.txt),
   * trimmed and peak-normalised offline. SAMPLE_GAIN was computed from each file's measured
   * loudness so that, at the default volumes, it sits a chosen number of dB under the
   * soundtrack's loud sections (-12 dBFS RMS): shots about 21 dB down, hit ticks 19, small
   * explosions 12, big ones 7, the player's own damage 5. Nothing should mask the music.
   */
  const SAMPLE_GAIN = { shoot1: 0.30, shoot2: 0.20, shoot3: 0.17, plasma: 0.20, missile: 0.22, eshot: 0.17, ering: 0.27, rail: 0.52, hit1: 0.35, hit2: 0.36, hit3: 0.39, deflect1: 0.56, deflect2: 0.53, boom1: 0.39, boom2: 0.47, boomMed: 0.48, boomBig: 0.81, boomHuge: 1.08, thump: 0.44, hurt: 1.15, punch: 0.79, shield: 0.29, dash: 0.57, beamStart: 0.47, beamLoop: 0.50, flare: 0.68, pickup: 0.54, powerup: 0.67, ready: 0.67, core: 0.19, warn: 0.28, alarm: 0.43, phase: 0.42 };

  const SFX_TRIM = 0.58;

  // Game event → sample layers. s: sample or variants picked at random · r: playback-rate
  // range (pitch variety) · g: extra gain · d: delay · gap: minimum seconds between plays ·
  // low: texture sound that is dropped first when many voices are already sounding.
  const EVENTS = {
    shoot: { gap: 0.085, low: 1, layers: [{ s: ['shoot1', 'shoot2', 'shoot3'], r: [0.94, 1.08] }] },
    plasma: { gap: 0.28, low: 1, layers: [{ s: 'plasma', r: [0.9, 1.12] }] },
    missile: { gap: 0.4, low: 1, layers: [{ s: 'missile', r: [0.92, 1.1] }] },
    impact: { gap: 0.055, low: 1, layers: [{ s: ['hit1', 'hit2', 'hit3'], r: [0.85, 1.3] }] },
    clink: { gap: 0.07, low: 1, layers: [{ s: ['deflect1', 'deflect2'], r: [0.9, 1.25] }] },
    eshot: { gap: 0.11, low: 1, layers: [{ s: 'eshot', r: [0.88, 1.1] }] },
    ering: { gap: 0.16, layers: [{ s: 'ering', r: [0.8, 1] }] },
    rail: { gap: 0.08, layers: [{ s: 'rail', r: [0.9, 1.05] }] },
    boom: { gap: 0.06, layers: [{ s: ['boom1', 'boom2'], r: [0.9, 1.3] }] },
    boomMed: { gap: 0.08, layers: [{ s: 'boomMed', r: [0.9, 1.15] }] },
    bigboom: { gap: 0.12, layers: [{ s: 'boomBig', r: [0.85, 1.05] }, { s: 'thump' }] },
    hugeboom: { gap: 0.3, layers: [{ s: 'boomHuge' }, { s: 'thump', r: [0.7, 0.7], g: 1.4 }, { s: 'boomBig', r: [0.7, 0.8], g: 0.7, d: 0.18 }] },
    hit: { gap: 0.1, layers: [{ s: 'hurt' }, { s: 'punch' }] },
    shield: { gap: 0.1, layers: [{ s: 'shield', r: [1.1, 1.3] }] },
    dash: { gap: 0.1, layers: [{ s: 'dash', r: [0.95, 1.1] }] },
    beam: { gap: 0.5, layers: [{ s: 'beamStart' }] },
    flare: { gap: 0.1, layers: [{ s: 'flare', r: [0.7, 0.85] }] },
    core: { gap: 0.03, low: 1, layers: [{ s: 'core' }] },
    pickup: { gap: 0.05, layers: [{ s: 'pickup' }] },
    powerup: { gap: 0.05, layers: [{ s: 'powerup' }] },
    ready: { gap: 0.5, layers: [{ s: 'ready' }] },
    warn: { gap: 0.12, layers: [{ s: 'warn' }] },
    alarm: { gap: 0.4, layers: [{ s: 'alarm' }] },
    phase: { gap: 0.4, layers: [{ s: 'phase' }] },
  };
  // When samples are unavailable (page opened from disk), fall back to the synth voices.
  const SYNTH_ALIAS = { boomMed: 'boom', hugeboom: 'bigboom', powerup: 'pickup', alarm: 'warn', phase: 'warn' };

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.mode = null; // 'file' | 'synth'
      this.el = null;
      this.synth = null;
      this.playing = false;
      this.musicVol = 0.85;
      this.sfxVol = 0.55;
      this.trackName = '';
      this.level = { bass: 0, mid: 0, high: 0 };
      this.norm = { bass: { min: 0, max: 0.1 }, mid: { min: 0, max: 0.1 }, high: { min: 0, max: 0.1 } };
      this.ev = { kick: false, snare: false, hat: false, beat: false, downbeat: false, heavy: false };
      this.pulse = 0; this.snarePulse = 0; this.hatPulse = 0;
      this.intensity = 0.5; this.valley = false; this.valleyT = 0;
      this.eFast = 0; this.eSlow = 0; this.eMax = 0; this.sfxDuck = 1;
      this.spectrum = new Float32Array(32);
      this.bpm = 118; this.bpmKnown = false;
      this.period = 60 / 118; this.basePeriod = this.period;
      this.beatIndex = 0; this.beatFloat = 0; this.beatPhase = 0;
      this.nextBeat = 0; this.lastBeatT = 0; this.barOffset = 0;
      this.barAcc = [0, 0, 0, 0];
      this.swayBeats = 4;
      this.kicks = [];
      this.lastSfx = {};
      this.samples = {}; this.voices = 0; this.loopSrc = null; this.loopGain = null;
    }

    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      const c = (this.ctx = new AC());
      // source → input → analyser → music volume → speakers (analysis is volume-independent)
      this.input = c.createGain();
      this.an = c.createAnalyser();
      this.an.fftSize = 2048;
      this.an.smoothingTimeConstant = 0.3;
      this.an.minDecibels = -88;
      this.an.maxDecibels = -16;
      this.music = c.createGain();
      this.music.gain.value = this.musicVol;
      this.input.connect(this.an);
      this.an.connect(this.music);
      // Music and effects meet in a fast limiter, so a big explosion over a loud passage
      // dips the mix for a moment instead of clipping it.
      this.master = c.createDynamicsCompressor();
      this.master.threshold.value = -2; this.master.knee.value = 0; this.master.ratio.value = 20;
      this.master.attack.value = 0.002; this.master.release.value = 0.12;
      // The compressor node adds automatic make-up gain; trim it back out.
      this.masterTrim = c.createGain();
      this.masterTrim.gain.value = 0.88;
      this.master.connect(this.masterTrim);
      this.masterTrim.connect(c.destination);
      this.music.connect(this.master);
      // Effects get their own gentle compressor so pile-ups of explosions stay in check.
      this.sfxBus = c.createGain();
      this.sfxBus.gain.value = this.sfxVol;
      this.sfxComp = c.createDynamicsCompressor();
      this.sfxComp.threshold.value = -16; this.sfxComp.knee.value = 8; this.sfxComp.ratio.value = 4;
      this.sfxComp.attack.value = 0.004; this.sfxComp.release.value = 0.15;
      // …and a trim that cancels that compressor's make-up gain and follows the music
      // down in quiet passages (see update), so effects never sit on top of a breakdown.
      this.sfxTrim = c.createGain();
      this.sfxTrim.gain.value = SFX_TRIM;
      this.sfxBus.connect(this.sfxComp);
      this.sfxComp.connect(this.sfxTrim);
      this.sfxTrim.connect(this.master);

      const n = this.an.frequencyBinCount;
      this.freq = new Uint8Array(n);
      this.prev = new Uint8Array(n);
      const hz = c.sampleRate / this.an.fftSize;
      const b = (f) => Math.max(1, Math.min(n - 1, Math.round(f / hz)));
      this.bands = { bass: [b(30), b(150)], mid: [b(350), b(2400)], high: [b(5000), b(14000)], all: [b(30), b(11000)] };
      this.det = {
        kick: new Detector(b(35), b(130), 0.2, 1.7, 0.012),
        snare: new Detector(b(1800), b(5200), 0.17, 1.9, 0.01),
        hat: new Detector(b(7000), b(15000), 0.085, 1.7, 0.008),
      };
      this.specBins = [];
      for (let i = 0; i <= 32; i++) this.specBins.push(b(40 * Math.pow(14000 / 40, i / 32)));

      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }

    // ---------- sources ----------
    _dropSource() {
      if (this.el) { this.el.pause(); if (this.elSrc) this.elSrc.disconnect(); if (this.blobUrl) URL.revokeObjectURL(this.blobUrl); }
      if (this.synth) this.synth.stop();
      this.el = this.elSrc = this.synth = this.blobUrl = null;
      this.playing = false;
    }

    async loadUrl(url, name, onProgress) {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Could not fetch the track (' + res.status + ')');
      const total = +res.headers.get('Content-Length') || 0;
      let blob;
      if (res.body && total) {
        const reader = res.body.getReader(), chunks = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value); got += value.length;
          if (onProgress) onProgress(got / total);
        }
        blob = new Blob(chunks, { type: res.headers.get('Content-Type') || 'audio/mpeg' });
      } else blob = await res.blob();
      return this.loadBlob(blob, name);
    }

    loadBlob(blob, name) {
      this.init();
      this._dropSource();
      return new Promise((resolve, reject) => {
        const el = new Audio();
        el.preload = 'auto';
        this.blobUrl = URL.createObjectURL(blob);
        const fail = () => reject(new Error('This browser could not decode that audio file.'));
        el.addEventListener('error', fail, { once: true });
        const ready = () => {
          this.el = el;
          this.elSrc = this.ctx.createMediaElementSource(el);
          this.elSrc.connect(this.input);
          this.mode = 'file';
          this.trackName = name || 'Loaded track';
          this._guessTempo(el.duration);
          resolve();
        };
        el.addEventListener('loadedmetadata', () => {
          if (isFinite(el.duration)) return ready();
          // Some webm/opus files only report a duration after a far seek.
          el.addEventListener('durationchange', function fix() {
            if (!isFinite(el.duration)) return;
            el.removeEventListener('durationchange', fix);
            el.currentTime = 0;
            ready();
          });
          el.currentTime = 1e7;
        }, { once: true });
        el.src = this.blobUrl;
      });
    }

    useSynth() {
      this.init();
      this._dropSource();
      this.synth = new DS.SynthTrack(this.ctx, this.input);
      this.mode = 'synth';
      this.trackName = 'Built-in synthwave';
      this.bpm = this.synth.bpm; this.bpmKnown = true;
      this.basePeriod = this.period = 60 / this.bpm;
    }

    // The bundled soundtrack's tempo is known; anything else starts from a neutral guess
    // and is refined from the kicks the analyser finds.
    _guessTempo(dur) {
      if (Math.abs(dur - DS.TRACK_SECONDS) < 4) { this.bpm = DS.TRACK_BPM; this.bpmKnown = true; }
      else { this.bpm = 120; this.bpmKnown = false; }
      this.basePeriod = this.period = 60 / this.bpm;
    }

    get duration() { return this.mode === 'synth' ? this.synth.duration : this.el ? this.el.duration : 1; }
    get time() { return this.mode === 'synth' ? this.synth.time : this.el ? this.el.currentTime : 0; }
    get ended() { return this.mode === 'synth' ? this.synth.ended : this.el ? this.el.ended : false; }

    play(from) {
      from = from || 0;
      this.ctx.resume();
      this.music.gain.cancelScheduledValues(this.ctx.currentTime);
      this.music.gain.value = this.musicVol;
      if (this.mode === 'synth') this.synth.start(from);
      else { this.el.currentTime = from; this.el.play().catch(() => {}); }
      this.playing = true;
      this.kicks.length = 0;
      this._resetClock(from);
    }

    pause() {
      if (!this.ctx) return;
      if (this.el) this.el.pause();
      this.ctx.suspend();
      this.playing = false;
    }

    resume() {
      if (!this.ctx) return;
      this.ctx.resume();
      if (this.el && !this.el.ended) this.el.play().catch(() => {});
      this.playing = true;
    }

    stop() {
      if (this.el) this.el.pause();
      if (this.synth) this.synth.started = false;
      this.playing = false;
      if (this.ctx) this.ctx.resume();
    }

    fadeTo(v, secs) {
      const g = this.music.gain, t = this.ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(v * this.musicVol, t + secs);
    }

    setMusicVol(v) { this.musicVol = v; if (this.music) this.music.gain.value = v; }
    setSfxVol(v) { this.sfxVol = v; if (this.sfxBus) this.sfxBus.gain.value = v; }

    // ---------- beat clock ----------
    _resetClock(t) {
      this.period = this.basePeriod;
      this.beatIndex = Math.floor(t / this.period);
      this.lastBeatT = this.beatIndex * this.period;
      this.nextBeat = this.lastBeatT + this.period;
      // Enemy weave cycles span 2 or 4 beats, whichever keeps them near 1.5–2 s.
      this.swayBeats = this.period >= 0.7 ? 2 : 4;
    }

    _tick(t) {
      const ev = this.ev;
      if (this.mode === 'synth') {
        const bi = Math.floor(t / this.period);
        if (bi !== this.beatIndex) { this.beatIndex = bi; this.lastBeatT = bi * this.period; ev.beat = true; }
      } else {
        if (Math.abs(t - this.lastBeatT) > this.period * 6) this._resetClock(t); // seek
        let guard = 0;
        while (t >= this.nextBeat && guard++ < 4) {
          this.lastBeatT = this.nextBeat;
          this.nextBeat += this.period;
          this.beatIndex++;
          ev.beat = true;
        }
      }
      this.beatPhase = U.clamp((t - this.lastBeatT) / this.period, 0, 0.999);
      this.beatFloat = this.beatIndex + this.beatPhase;
      if (ev.beat) {
        const slot = ((this.beatIndex % 4) + 4) % 4;
        // Learn which beat of the bar carries the most low end → call that the downbeat.
        this.barAcc[slot] = this.barAcc[slot] * 0.96 + this.level.bass + (t - this.det.kick.last < 0.12 ? 0.6 : 0);
        if (this.mode !== 'synth' && slot === 3) {
          let best = this.barOffset;
          for (let i = 0; i < 4; i++) if (this.barAcc[i] > this.barAcc[best] * 1.2) best = i;
          this.barOffset = best;
        }
        ev.downbeat = slot === this.barOffset;
      }
    }

    // Nudge the grid toward real kicks (a small PLL) and, for unknown tracks, refine tempo.
    _lockTo(t) {
      if (this.mode === 'synth') return;
      const ph = (t - this.lastBeatT) / this.period;
      const e = ph > 0.5 ? ph - 1 : ph;
      if (Math.abs(e) < 0.3) {
        const shift = e * this.period * 0.18;
        this.nextBeat += shift; this.lastBeatT += shift;
        // a known tempo only needs phase correction; an estimated one may drift further
        const gain = this.bpmKnown ? 0.002 : 0.012, span = this.bpmKnown ? 0.01 : 0.06;
        this.period = U.clamp(this.period * (1 + e * gain), this.basePeriod * (1 - span), this.basePeriod * (1 + span));
      }
      if (this.bpmKnown) return;
      this.kicks.push(t);
      if (this.kicks.length > 48) this.kicks.shift();
      if (this.kicks.length >= 16 && this.kicks.length % 8 === 0) {
        const hist = new Map();
        let n = 0;
        for (let i = 1; i < this.kicks.length; i++) {
          let d = this.kicks[i] - this.kicks[i - 1];
          if (d <= 0.05 || d > 3) continue;
          while (d < 0.34) d *= 2;
          while (d >= 0.68) d /= 2;
          const k = Math.round(d * 100);
          hist.set(k, (hist.get(k) || 0) + 1); n++;
        }
        let bestK = 0, bestV = 0;
        for (const [k, v] of hist) {
          const s = v + (hist.get(k - 1) || 0) + (hist.get(k + 1) || 0);
          if (s > bestV) { bestV = s; bestK = k; }
        }
        if (n > 8 && bestV / n > 0.4) {
          const p = bestK / 100;
          if (Math.abs(p - this.basePeriod) / this.basePeriod > 0.03) {
            this.basePeriod = this.period = p;
            this.bpm = 60 / p;
            this.swayBeats = p >= 0.7 ? 2 : 4;
          }
        }
      }
    }

    onBeat() { return this.beatPhase < 0.15 || this.beatPhase > 0.88 || this.pulse > 0.8; }
    get swayPhase() { return (this.beatFloat / this.swayBeats) * U.TAU; }

    _avg(r) {
      let s = 0;
      for (let i = r[0]; i <= r[1]; i++) s += this.freq[i];
      return s / ((r[1] - r[0] + 1) * 255);
    }

    // ---------- per-frame analysis ----------
    update(dt) {
      const ev = this.ev;
      ev.kick = ev.snare = ev.hat = ev.beat = ev.downbeat = ev.heavy = false;
      this.pulse = Math.max(0, this.pulse - dt * 4.2);
      this.snarePulse = Math.max(0, this.snarePulse - dt * 6);
      this.hatPulse = Math.max(0, this.hatPulse - dt * 10);
      if (!this.ctx || !this.playing) return;
      if (this.synth) this.synth.update();
      // If something outside the game pauses the track (a media key, the browser), restart it:
      // the whole game runs on the music's clock and would otherwise freeze.
      if (this.el && this.el.paused && !this.el.ended) {
        this.stuck = (this.stuck || 0) + dt;
        if (this.stuck > 0.3) { this.stuck = 0; this.el.play().catch(() => {}); }
      }
      const t = this.time;

      this.an.getByteFrequencyData(this.freq);
      for (const k of ['bass', 'mid', 'high']) {
        const raw = this._avg(this.bands[k]), n = this.norm[k];
        n.max = Math.max(raw, n.max - dt * 0.012, 0.12);
        n.min = Math.min(raw, n.min + dt * 0.02);
        const v = U.clamp((raw - n.min) / (n.max - n.min + 1e-3), 0, 1);
        this.level[k] += (v - this.level[k]) * Math.min(1, dt * (v > this.level[k] ? 30 : 7));
      }

      // Short-term loudness against the running average (byte bins are dB-scaled).
      const all = this._avg(this.bands.all);
      if (this.eSlow < 0.01) this.eSlow = all;
      this.eFast += (all - this.eFast) * Math.min(1, dt / 0.4);
      this.eSlow += (all - this.eSlow) * Math.min(1, dt / 12);
      const target = U.clamp(0.5 + (this.eFast - this.eSlow) / 0.2, 0, 1);
      this.intensity += (target - this.intensity) * Math.min(1, dt * 2);
      // Effects level tracks the music: up to 5 dB quieter when the track drops to a hush.
      this.eMax = Math.max(this.eFast, this.eMax - dt * 0.002);
      const loudK = U.clamp((this.eFast / (this.eMax + 1e-3) - 0.45) / 0.35, 0, 1);
      this.sfxDuck += (0.55 + 0.45 * loudK - this.sfxDuck) * Math.min(1, dt * 1.5);
      this.sfxTrim.gain.value = SFX_TRIM * this.sfxDuck;
      this.valleyT = this.eFast < this.eSlow - 0.1 ? this.valleyT + dt : 0;
      this.valley = this.valleyT > 0.5;

      const D = this.det;
      if (D.kick.run(this.freq, this.prev, t, dt)) {
        ev.kick = true;
        ev.heavy = D.kick.strength > 1.7 || this.level.bass > 0.82;
        this.pulse = 1;
        this._lockTo(t);
      }
      if (D.snare.run(this.freq, this.prev, t, dt)) { ev.snare = true; this.snarePulse = 1; }
      if (D.hat.run(this.freq, this.prev, t, dt)) { ev.hat = true; this.hatPulse = 1; }

      this._tick(t);

      // If the mix hides its transients, fall back to the beat grid so the game never stalls.
      if (ev.beat && !this.valley) {
        const p = this.period;
        if (t - D.kick.last > p * 1.6) { ev.kick = true; this.pulse = Math.max(this.pulse, 0.75); }
        if (t - D.snare.last > p * 2.2 && (this.beatIndex - this.barOffset) % 2 !== 0) { ev.snare = true; this.snarePulse = 0.8; D.snare.last = t - p; }
        if (t - D.hat.last > p * 1.2) { ev.hat = true; this.hatPulse = 0.7; }
      }

      for (let i = 0; i < 32; i++) {
        const a = this.specBins[i], b = Math.max(a, this.specBins[i + 1] - 1);
        let m = 0;
        for (let j = a; j <= b; j++) if (this.freq[j] > m) m = this.freq[j];
        const v = m / 255, cur = this.spectrum[i];
        this.spectrum[i] = v > cur ? v : cur + (v - cur) * Math.min(1, dt * 9);
      }
      this.prev.set(this.freq);
    }

    // ---------- sound effects (bypass the analyser) ----------
    loadSamples() {
      if (this.samplesRequested || !this.ctx) return;
      this.samplesRequested = true;
      for (const name in SAMPLE_GAIN) {
        fetch('assets/sfx/' + name + '.wav')
          .then((r) => { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); })
          .then((b) => this.ctx.decodeAudioData(b))
          .then((buf) => { this.samples[name] = buf; })
          .catch(() => { /* synth fallback covers it */ });
      }
    }

    _voice(sample, gain, rate, pan, delay) {
      const buf = this.samples[sample];
      if (!buf) return false;
      const c = this.ctx, src = c.createBufferSource(), g = c.createGain();
      src.buffer = buf; src.playbackRate.value = rate;
      g.gain.value = SAMPLE_GAIN[sample] * gain;
      src.connect(g);
      if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.sfxBus); }
      else g.connect(this.sfxBus);
      this.voices++;
      src.onended = () => { this.voices--; };
      src.start(c.currentTime + (delay || 0));
      return true;
    }

    // Play a game event. `x` (playfield position) pans it; `rate` multiplies the pitch.
    sfx(name, x, rate) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const ev = EVENTS[name];
      if (!ev) return;
      const now = this.ctx.currentTime;
      if (now - (this.lastSfx[name] || -9) < ev.gap) return;
      if (ev.low && this.voices > 22) return;
      this.lastSfx[name] = now;
      const pan = x === undefined ? 0 : U.clamp((x / DS.W - 0.5) * 1.4, -0.75, 0.75);
      let played = false;
      for (const L of ev.layers) {
        const s = Array.isArray(L.s) ? L.s[(Math.random() * L.s.length) | 0] : L.s;
        const r = (L.r ? U.rand(L.r[0], L.r[1]) : 1) * (rate || 1);
        played = this._voice(s, L.g === undefined ? 1 : L.g, r, pan, L.d) || played;
      }
      if (!played) this._synthSfx(SYNTH_ALIAS[name] || name);
    }

    // Sustained overdrive-beam bed, faded in and out.
    setLoop(on) {
      const c = this.ctx;
      if (!c || on === !!this.loopSrc) return;
      const t = c.currentTime;
      if (on) {
        const buf = this.samples.beamLoop;
        if (!buf) return;
        const src = c.createBufferSource(), g = c.createGain();
        src.buffer = buf; src.loop = true;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(SAMPLE_GAIN.beamLoop, t + 0.15);
        src.connect(g); g.connect(this.sfxBus); src.start();
        this.loopSrc = src; this.loopGain = g;
      } else {
        const g = this.loopGain, src = this.loopSrc;
        this.loopSrc = this.loopGain = null;
        g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.25);
        src.stop(t + 0.3);
      }
    }

    _osc(type, f0, f1, dur, vol, when) {
      const c = this.ctx, t = c.currentTime + (when || 0), o = c.createOscillator(), g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.sfxBus);
      o.start(t); o.stop(t + dur + 0.02);
    }

    _noise(type, f0, f1, dur, vol) {
      const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise;
      f.type = type;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.sfxBus);
      s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    }

    _synthSfx(name) {
      switch (name) {
        case 'boom': this._noise('lowpass', 1400, 120, 0.28, 0.5); break;
        case 'bigboom': this._noise('lowpass', 2200, 60, 0.9, 0.9); this._osc('sine', 110, 30, 0.8, 0.7); break;
        case 'hit': this._osc('square', 260, 70, 0.22, 0.35); this._noise('highpass', 3000, 800, 0.15, 0.3); break;
        case 'shield': this._osc('sine', 520, 180, 0.2, 0.3); break;
        case 'core': this._osc('sine', 1180, 1560, 0.06, 0.1); break;
        case 'pickup': this._osc('triangle', 660, 0, 0.1, 0.25); this._osc('triangle', 990, 0, 0.14, 0.25, 0.07); this._osc('triangle', 1320, 0, 0.22, 0.25, 0.14); break;
        case 'dash': this._noise('bandpass', 500, 4200, 0.18, 0.4); break;
        case 'beam': this._osc('sawtooth', 70, 220, 0.5, 0.4); this._noise('bandpass', 300, 3000, 0.5, 0.35); break;
        case 'rail': this._osc('sawtooth', 1400, 90, 0.25, 0.28); this._noise('highpass', 5000, 1200, 0.2, 0.25); break;
        case 'flare': this._noise('lowpass', 600, 2400, 0.45, 0.4); break;
        case 'warn': this._osc('square', 440, 0, 0.16, 0.16); this._osc('square', 330, 0, 0.2, 0.16, 0.18); break;
        case 'clink': this._osc('triangle', 1900, 1200, 0.05, 0.1); break;
        case 'ready': this._osc('sine', 523, 0, 0.12, 0.25); this._osc('sine', 784, 0, 0.12, 0.25, 0.09); this._osc('sine', 1047, 0, 0.3, 0.25, 0.18); break;
      }
    }
  }

  DS.AudioEngine = AudioEngine;
})();
