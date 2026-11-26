'use strict';
/*
 * Director — walks the fractional timeline, spawns waves on bar lines, runs the calm /
 * storm / prelude interludes and brings in the bosses. Real-time analysis shapes the pace
 * inside each section: louder passages raise the threat budget, valleys hold spawns back.
 */
(function () {
  const DS = window.DS, U = DS.U, TAU = U.TAU, W = DS.W;
  const TL = DS.TIMELINE;
  const SWEEPS = [[0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [0, 4, 1, 3, 2], [2, 1, 3, 0, 4]];

  // Each wave: threat cost, the archetype it is capped by, and a spawner.
  const WAVES = {
    chain: { cost: 6, run(D, G) {
      const x0 = U.rand(170, W - 170), ph = U.rand(0, TAU), amp = U.rand(80, 125), n = 6 + D.tier;
      for (let i = 0; i < n; i++) D.later(i * 0.5, () => G.spawn('swarmer', x0, -30, { x0, ph, amp, vy: 150, fireP: D.fireP }));
    } },
    vee: { cost: 6, run(D, G) {
      const cx = U.rand(190, W - 190), ph = U.rand(0, TAU);
      for (let i = -3; i <= 3; i++) G.spawn('swarmer', cx + i * 36, -30 - Math.abs(i) * 34, { x0: cx + i * 36, ph, amp: 46, vy: 135, fireP: D.fireP });
    } },
    cross: { cost: 10, run(D, G) {
      const ph = U.rand(0, TAU);
      for (let i = 0; i < 6 + D.tier; i++) {
        D.later(i * 0.5, () => {
          G.spawn('swarmer', W * 0.3, -30, { x0: W * 0.3, ph, amp: 120, vy: 160, fireP: D.fireP });
          G.spawn('swarmer', W * 0.7, -30, { x0: W * 0.7, ph: ph + Math.PI, amp: 120, vy: 160, fireP: D.fireP });
        });
      }
    } },
    rain: { cost: 8, run(D, G) {
      for (let i = 0; i < 9; i++) D.later(i * 0.25, () => { const x = U.rand(50, W - 50); G.spawn('swarmer', x, -30, { x0: x, amp: 22, vy: 210, fireP: D.fireP }); });
    } },
    interceptors: { cost: 6, cap: 'interceptor', run(D, G) {
      const n = D.tier >= 2 ? 3 : 2, base = U.rand(0, 1);
      for (let i = 0; i < n; i++) {
        const hx = W * ((i + 0.5 + (base - 0.5) * 0.4) / n);
        D.later(i * 0.5, () => G.spawn('interceptor', hx + U.rand(-30, 30), -40, { hx, hy: U.rand(130, 270), stay: U.rand(9, 13) }));
      }
    } },
    weavers: { cost: 5, cap: 'weaver', run(D, G) {
      const ay = U.rand(170, 250);
      G.spawn('weaver', -50, ay, { ax: W * 0.3, ay, dir: 1, rx: 150, ph: 0 });
      G.spawn('weaver', W + 50, ay, { ax: W * 0.7, ay, dir: -1, rx: 150, ph: Math.PI });
    } },
    seekers: { cost: 5, run(D, G) {
      const n = 3 + (D.tier >= 2 ? 1 : 0);
      for (let i = 0; i < n; i++) D.later(i * 0.5, () => G.spawn('seeker', U.pick([U.rand(30, 150), U.rand(W - 150, W - 30)]), -30));
    } },
    cruiser: { cost: 7, cap: 'cruiser', run(D, G) {
      const hx = U.rand(210, W - 210);
      G.spawn('cruiser', hx, -80, { hx, hy: U.rand(175, 235) });
    } },
    turrets: { cost: 6, cap: 'turret', run(D, G) {
      const a = U.randi(0, DS.LANES - 1), b = (a + U.randi(2, 3)) % DS.LANES;
      G.spawn('turret', U.laneX(a), -50, {});
      if (D.tier >= 1) D.later(2, () => G.spawn('turret', U.laneX(b), -50, {}));
    } },
  };

  class Director {
    constructor(G) { this.G = G; this.reset(0); }

    reset() {
      this.idx = -1; this.queue = []; this.bars = 0; this.sweep = 0; this.sweepI = 0;
      this.flags = {}; this.timeLeft = 999; this.fightLeft = 999; this.lullCharge = 0;
      this.local = 0; this.checkpoint = null;
      this.tier = 0; this.fireP = 0;
    }

    get section() { return TL[Math.max(0, this.idx)]; }
    sectionStart(i) { return TL[i].f * this.G.audio.duration; }

    // Run fn after `beats` beats (in music time, so it survives tempo and pauses).
    later(beats, fn) { this.queue.push({ at: this.G.audio.beatFloat + beats, fn }); }

    spawnWave(name) { WAVES[name].run(this, this.G); }

    enter(i) {
      const G = this.G, s = TL[i], prev = TL[this.idx];
      this.idx = i; this.bars = 0; this.queue.length = 0; this.sweepI = 0;
      // snapshot for "continue from checkpoint"
      this.checkpoint = { idx: i, score: G.score, tier: G.player.tier, od: G.player.odT > 0 ? 0 : G.player.od };
      G.canFire = true; G.magnet = false; G.lull = false;
      G.bg.eclipseTarget = 0;
      if (prev && prev.kind === 'midboss' && G.boss && !G.boss.done) G.boss.retreat();

      const col = { calm: '#35e6ff', prelude: '#ff4757', boss: '#ff3d9a', midboss: '#ffc531' }[s.kind] || '#ffe27a';
      G.banner(s.name, s.sub, col, s.kind === 'boss' ? 3.4 : s.kind === 'intro' ? 5.5 : 2.6);

      // difficulty knobs that rise with each combat act
      this.tier = { act2: 1, gather: 1, warden: 2, act3: 3, boss: 3 }[s.id] || 0;
      this.fireP = [0, 0.04, 0.07, 0.1][this.tier] * G.diff.bullets;

      if (s.kind === 'calm') {
        G.dissolve(); G.canFire = false; G.magnet = true;
        G.bg.eclipseTarget = 1;
      } else if (s.kind === 'prelude') {
        G.dissolve(); G.canFire = false; G.magnet = true;
        G.addPickup('shield', W * 0.36, -30); G.addPickup('repair', W * 0.64, -30);
        if (G.player.tier < 4) G.addPickup('weapon', W * 0.5, -70);
      } else if (s.kind === 'midboss') {
        // The Warden's section opens three beats early so it lands exactly on the drop.
        G.dissolve();
        G.boss = new DS.Warden(G);
        this.later(2.9, () => { G.fx.shake(0.8); G.fx.flash = 0.45; G.fx.flashCol = '255,197,49'; G.fx.chroma = 9; G.audio.sfx('bigboom'); });
      } else if (s.kind === 'boss') {
        G.dissolve();
        G.boss = new DS.Dreadnought(G);
        G.fx.shake(0.6);
      } else if (s.id === 'act3' && G.player.tier < 4) {
        G.addPickup('weapon', W / 2, -30);
      }
    }

    // Jump straight to a section (checkpoint continue / debug seek).
    jumpTo(i) { this.idx = -1; this.flags = {}; this.enter(i); }

    update(dt) {
      const G = this.G, A = G.audio, dur = A.duration, t = A.time;
      this.timeLeft = dur - t;
      const f = t / dur;
      let i = 0; // recomputed from scratch so seeking in either direction lands correctly
      while (i + 1 < TL.length && f >= TL[i + 1].f) i++;
      if (i !== this.idx) this.enter(i);
      const s = TL[i], end = i + 1 < TL.length ? TL[i + 1].f : 1;
      this.local = U.clamp((f - s.f) / (end - s.f), 0, 1);

      for (let q = this.queue.length - 1; q >= 0; q--) {
        if (A.beatFloat >= this.queue[q].at) { const job = this.queue[q]; this.queue.splice(q, 1); job.fn(); }
      }

      // guaranteed early upgrade so the first act teaches the weapon ladder
      if (f > 0.075 && !this.flags.w1) { this.flags.w1 = true; if (G.player.tier < 2) G.addPickup('weapon', U.rand(200, W - 200), -30); }

      if (s.kind === 'waves') {
        this.waves(s);
        if (s.id === 'gather' && this.local > 0.93 && !this.flags.storm) { this.flags.storm = true; G.banner('STORM INCOMING', '', '#ff3d9a', 1.4); }
      } else if (s.kind === 'calm') this.calm(s);
      else if (s.kind === 'prelude') this.prelude();
      else if (s.kind === 'midboss') this.midboss();
      else if (s.kind === 'boss') this.finale();

      // any track that ends outside the boss fight still resolves the run
      if (A.ended && !G.boss && G.state === 'playing') G.win(false);
    }

    threat() { let s = 0; for (const e of this.G.enemies) s += e.threat; return s; }
    count(type) { let n = 0; for (const e of this.G.enemies) if (e.type === type) n++; return n; }

    waves(s, light) {
      const G = this.G, A = G.audio;
      if (!A.ev.downbeat && !(A.ev.beat && G.enemies.length === 0 && this.queue.length === 0)) return;
      if (A.ev.downbeat) this.bars++;
      // quiet passage → hold the line; loud passage → open the taps
      if (A.valley && G.enemies.length > 0) return;
      const every = light ? 3 : s.every;
      if (A.ev.downbeat && this.bars % every !== 0 && G.enemies.length > 2) return;
      const budget = (light ? 8 : s.budget) * (0.8 + 0.45 * A.intensity) * (0.85 + 0.25 * this.local);
      const threat = this.threat();
      const pool = light ? { chain: 2, vee: 2, seekers: 1 } : s.pool, caps = (!light && s.caps) || {};
      const opts = [];
      let total = 0;
      for (const name in pool) {
        const w = WAVES[name], spec = pool[name], weight = Array.isArray(spec) ? spec[0] : spec, from = Array.isArray(spec) ? spec[1] : 0;
        if (this.local < from || (threat > 0 && threat + w.cost > budget)) continue;
        if (w.cap && this.count(w.cap) >= (caps[w.cap] || 1)) continue;
        opts.push([name, weight]); total += weight;
      }
      if (!opts.length) return;
      let r = Math.random() * total;
      for (const [name, weight] of opts) { r -= weight; if (r <= 0) { this.spawnWave(name); break; } }
    }

    // Calm before the storm: mobs dissolve into cores, upgrades arrive, and once the
    // silence has settled slow solar-flare sweeps roll across the lanes in time.
    calm(s) {
      const G = this.G, A = G.audio, L = this.local;
      if (A.ev.beat) {
        if (L < 0.8 && Math.random() < 0.45) G.addPickup('core', U.rand(60, W - 60), -20, 0, 160);
        if (L > 0.42 && L < 0.86 && A.beatIndex % 4 === 0) this.flareStep();
      }
      if (L > 0.22 && !this.flags[s.id]) {
        this.flags[s.id] = true;
        G.addPickup(G.player.tier < 4 ? 'weapon' : 'repair', W * 0.38, -30);
        G.addPickup('shield', W * 0.62, -30);
      }
    }

    // Next lane of the current sweep pattern.
    flareStep(extra) {
      const G = this.G, seq = SWEEPS[this.sweep % SWEEPS.length], lane = seq[this.sweepI];
      G.addFlare(lane, 2.8);
      if (extra) G.addFlare((lane + 3) % DS.LANES, 2.8);
      if (++this.sweepI >= seq.length) { this.sweepI = 0; this.sweep++; }
    }

    prelude() {
      const G = this.G, A = G.audio;
      if (A.ev.downbeat) { G.audio.sfx('alarm'); G.fx.flash = 0.22; G.fx.flashCol = '255,71,87'; }
      G.bg.heatTarget = 0.5;
    }

    midboss() {
      const G = this.G, A = G.audio;
      if (G.boss && G.boss.done) G.boss = null;
      if (!G.boss) return this.waves(null, true); // beaten early → light filler until the next act
      // a trickle of swarmers keeps the core supply flowing
      if (A.ev.downbeat && ++this.bars % 4 === 0 && G.boss.state === 'fight') this.spawnWave('chain');
    }

    // The Dreadnought fight follows the last third of the score: full assault, a lull
    // through the valley while the reactor charges, then the supernova phase on the final
    // lift. `fightLeft` counts down to the last hit of the music, where the boss should fall.
    finale() {
      const G = this.G, A = G.audio, s = TL[this.idx], dur = A.duration, f = A.time / dur;
      this.fightLeft = (s.end || 1) * dur - A.time;
      const lull = !!s.lull && f >= s.lull && f < s.climax;
      G.lull = lull && !!G.boss;
      if (lull && G.boss) {
        this.lullCharge = (f - s.lull) / (s.climax - s.lull);
        if (!this.flags.lull) {
          this.flags.lull = true;
          G.clearBullets(true);
          G.banner('SOLAR STORM', 'The reactor is charging — ride the gaps', '#35e6ff', 2.4);
          G.addPickup('shield', W * 0.36, -30);
          G.addPickup(G.player.hull < 70 ? 'repair' : 'weapon', W * 0.64, -30);
        }
        // flare sweeps tighten as the charge builds
        if (A.ev.beat && this.lullCharge < 0.9 && A.beatIndex % 2 === 0) this.flareStep(this.lullCharge > 0.5 && this.sweepI % 2 === 0);
      }
      if (s.climax && f >= s.climax && !this.flags.climax) {
        this.flags.climax = true;
        if (G.boss && G.boss.supernova) G.boss.supernova(G);
      }
      if (G.boss && A.ended && G.boss.state !== 'dying' && !G.boss.done) G.boss.destroy(G, false);
    }
  }

  DS.Director = Director;
})();
