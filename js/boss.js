'use strict';
/* Modular, multi-stage bosses: the Helios Warden (mid-boss) and the Dyson Dreadnought. */
(function () {
  const DS = window.DS, U = DS.U, TAU = U.TAU, W = DS.W, H = DS.H;
  const DOWN = Math.PI / 2;

  // One destructible module. Shares the target interface used by enemies (x, y, r, alive, damage).
  const STATES = ['enter', 'fight', 'leave', 'dying'];

  class Part {
    constructor(boss, kind, ox, oy, r, hp, spr) {
      Object.assign(this, { boss, kind, ox, oy, r, hp, max: hp, spr, x: 0, y: -999, alive: true, shielded: false, flash: 0, cool: 0, st: 0, mode: 0, aim: DOWN, wait: 2 });
    }
    damage(d, G, b) {
      if (!this.alive || this.boss.state !== 'fight') return false;
      if (this.shielded) {
        if (b) { G.fx.sparks(b.x, b.y, 2, 'cyan', 150); G.audio.sfx('clink', b.x); }
        return true;
      }
      this.flash = 0.06;
      if (G.isGuest) return true; // the host decides damage
      this.hp -= d * this.boss.dmgMul;
      G.multT = Math.max(G.multT, 1.2); // landing hits on a boss holds the multiplier
      this.boss.onPartHit(this, G);
      if (this.hp <= 0) { this.hp = 0; this.alive = false; this.boss.onPartDead(this, G); }
      return true;
    }
  }

  class Boss {
    constructor(G, name) {
      Object.assign(this, { G, name, x: W / 2, y: -220, t: 0, phase: 1, phases: 2, state: 'enter', dmgMul: 1, dyingT: 0, boomT: 0, done: false, escaped: false, cool: 0, rings: 0, spiral: 0, spT: 0, bars: 0, turn: 0 });
      this.parts = [];
    }
    get hpFrac() { let s = 0; for (const p of this.parts) s += p.hp; return s / this.total; }
    seal() {
      // two ships hit harder, so co-op bosses are tougher
      if (this.G.net) for (const p of this.parts) p.hp = p.max = Math.round(p.max * 1.7);
      this.total = this.parts.reduce((s, p) => s + p.max, 0);
    }
    place() { for (const p of this.parts) { p.x = this.x + p.ox; p.y = this.y + p.oy; p.flash -= this.G.simDt; } }
    onPartHit() {}

    // --- co-op: host → guest state, and how the guest replays it ---
    pack() {
      const tu = this.turrets ? this.turrets.map((q) => [Math.round(q.aim * 100), q.mode, Math.round(q.st * 100)]) : 0;
      return [this instanceof Dreadnought ? 1 : 0, Math.round(this.x), Math.round(this.y), this.phase, STATES.indexOf(this.state),
        Math.round((this.spin || 0) * 100), this.parts.map((p) => Math.round(p.hp)), this.core.shielded ? 1 : 0, tu];
    }
    unpack(m) {
      this.sx = this.x; this.sy = this.y; this.tx = m[1]; this.ty = m[2]; this.lt = 0;
      this.phase = m[3]; this.state = STATES[m[4]]; if (this.spin !== undefined) this.spin = m[5] / 100;
      this.parts.forEach((p, i) => { p.hp = m[6][i]; p.alive = p.hp > 0 && this.state !== 'dying'; });
      this.core.shielded = !!m[7];
      if (m[8]) this.turrets.forEach((q, i) => { q.aim = m[8][i][0] / 100; q.mode = m[8][i][1]; q.st = m[8][i][2] / 100; });
    }
    puppet(dt, G, step) {
      this.t += dt; this.lt += dt / step;
      const f = Math.min(this.lt, 1.25);
      this.x = this.sx + (this.tx - this.sx) * f; this.y = this.sy + (this.ty - this.sy) * f;
      this.place();
    }
    retreat() { if (this.state === 'fight' || this.state === 'enter') this.state = 'leave'; }

    // Begin the death sequence. `scored` is false when the track ran out first.
    destroy(G, scored) {
      if (this.state === 'dying') return;
      this.state = 'dying'; this.dyingT = 0; this.escaped = !scored;
      for (const p of this.parts) p.alive = false;
      G.clearBullets(true);
      G.juice(1, 18, 0.28, 0.7);
      G.cue('bigboom', this.x);
    }

    // Shared dying animation: chained blasts across the body, then one final detonation.
    dying(dt, G, span, radius, total) {
      this.dyingT += dt; this.boomT -= dt;
      this.y += 14 * dt;
      if (this.boomT <= 0) {
        this.boomT = 0.1;
        const x = this.x + U.rand(-span, span), y = this.y + U.rand(-radius, radius);
        G.boom(x, y, U.rand(26, 60), null, Math.random() < 0.3 ? 'boomMed' : 'boom'); G.juice(0.25);
      }
      if (this.dyingT >= total) {
        G.boom(this.x, this.y, radius * 2.4, 'final', 'hugeboom');
        G.juice(1, 26, 0.2, 1);
        this.done = true;
        G.onBossDown(this);
      }
    }
  }

  // =====================================================================
  // Helios Warden — a mirror ring shields the core until all four mirrors break.
  // =====================================================================
  class Warden extends Boss {
    constructor(G) {
      super(G, 'HELIOS WARDEN');
      this.y = -160; this.spin = 0; this.reward = 15000;
      this.mirrors = [0, 1, 2, 3].map(() => new Part(this, 'mirror', 0, 0, 27, 105, 'wardenMirror'));
      this.core = new Part(this, 'core', 0, 0, 50, 950, 'wardenCore');
      this.core.shielded = true;
      this.parts = [...this.mirrors, this.core];
      this.seal();
    }

    place() {
      const pulse = this.G.audio.pulse;
      this.mirrors.forEach((m, i) => {
        const a = this.spin + (i * TAU) / 4, r = 114 + pulse * 10;
        m.ox = Math.cos(a) * r; m.oy = Math.sin(a) * r * 0.82;
      });
      super.place();
    }

    onPartDead(p, G) {
      if (p === this.core) return this.destroy(G, true);
      G.boom(p.x, p.y, 44, 'cyan', 'bigboom'); G.juice(0.5, 0, 0.06);
      G.onKill(p.x, p.y, 600); G.dropCores(p.x, p.y, 4);
      if (!this.mirrors.some((m) => m.alive)) {
        this.phase = 2; this.core.shielded = false;
        G.clearBullets(true); G.juice(0.7, 8);
        G.banner('CORE EXPOSED', 'Pour it on', '#35e6ff', 1.8);
        G.cue('phase');
      }
    }

    update(dt, G) {
      const A = G.audio;
      this.t += dt; this.cool -= dt;
      if (this.state === 'dying') { this.dying(dt, G, 70, 60, 1.3); this.place(); return; }
      if (this.state === 'leave') { this.y -= 260 * dt; if (this.y < -220) this.done = true; this.place(); return; }
      const ty = 215;
      this.y += (ty - this.y) * Math.min(1, dt * 1.6);
      if (this.state === 'enter' && this.y > ty - 30) this.state = 'fight';
      const tx = W / 2 + Math.sin(A.swayPhase * 0.25) * (this.phase === 1 ? 90 : 200);
      this.x += (tx - this.x) * Math.min(1, dt * 2);
      this.spin += dt * (TAU / (8 * A.period)) * (0.7 + 0.7 * A.level.mid);
      this.place();
      if (this.state !== 'fight' || !G.canFire) return;

      if (this.phase === 1) {
        // mirrors take turns firing aimed needles on snares; the core answers each bar with a ring
        if (A.ev.snare) {
          const live = this.mirrors.filter((m) => m.alive);
          if (live.length) { const m = live[this.turn++ % live.length]; G.aimE(m.x, m.y, 3, 0.2, 280, 'needle'); G.fx.glow(m.x, m.y, 0, 0, 0.2, 70, 'cyan'); }
        }
        if (A.ev.downbeat) {
          const n = Math.round(12 * G.diff.bullets);
          G.ringE(this.x, this.y, n, 150, (++this.rings % 2) * (Math.PI / n), 'orb');
          G.fx.ring(this.x, this.y, 30, 110, 0.3, 'magenta', 5);
        }
      } else {
        // exposed: twin spiral arms whose density follows the melody, plus rings on kicks
        this.spT -= dt;
        if (this.spT <= 0) {
          this.spT = (0.12 * (1.5 - 0.8 * A.level.mid)) / G.diff.bullets;
          this.spiral += 0.29;
          for (let k = 0; k < 2; k++) G.fireE(this.x, this.y, this.spiral + k * Math.PI, 190, 'orb');
        }
        if (A.ev.kick && this.cool <= 0) {
          this.cool = A.period * 1.9;
          const n = Math.round(12 * G.diff.bullets);
          G.ringE(this.x, this.y, n, 240, (++this.rings % 2) * (Math.PI / n), 'needle');
          G.fx.ring(this.x, this.y, 30, 120, 0.3, 'gold', 5);
        }
        if (A.ev.downbeat && ++this.bars % 2 === 0) {
          const a = U.randi(0, DS.LANES - 1);
          G.addFlare(a, 2.5); G.addFlare((a + 2 + U.randi(0, 1)) % DS.LANES, 2.5);
        }
      }
    }

    draw(g, G) {
      const S = DS.SPR, A = G.audio, c = this.core;
      if (this.state !== 'dying') {
        g.globalCompositeOperation = 'lighter';
        if (this.phase === 1) {
          for (const m of this.mirrors) {
            if (!m.alive) continue;
            g.strokeStyle = `rgba(53,230,255,${0.3 + 0.3 * A.pulse})`; g.lineWidth = 3;
            g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(c.x, c.y); g.stroke();
          }
          g.strokeStyle = `rgba(53,230,255,${0.45 + 0.3 * Math.sin(this.t * 6)})`; g.lineWidth = 4;
          g.beginPath(); g.arc(c.x, c.y, 82, 0, TAU); g.stroke();
          g.fillStyle = 'rgba(53,230,255,0.1)'; g.fill();
        }
        DS.blit(g, S.glow.magenta, c.x, c.y, 0, 5 + A.pulse);
        g.globalCompositeOperation = 'source-over';
      }
      DS.blit(g, c.flash > 0 ? S.wardenCore_w : S.wardenCore, c.x, c.y, this.spin * -0.5, 1 + A.pulse * 0.05);
      this.mirrors.forEach((m, i) => { if (m.alive) DS.blit(g, m.flash > 0 ? S.wardenMirror_w : S.wardenMirror, m.x, m.y, this.spin + (i * TAU) / 4 + DOWN, 1 + A.pulse * 0.08); });
    }
  }

  // =====================================================================
  // Dyson Dreadnought — collectors and railguns guard a shuttered core.
  //   Phase 1: destroy both collector arrays and both wing railguns.
  //   Phase 2: the core opens — rings on kicks, aimed fans on snares, spiral arms on the melody.
  //   Phase 3: "Supernova protocol" — flare sweeps, a third arm and swarm reinforcements.
  // =====================================================================
  const SWEEPS = [[0, 1, 2, 3], [4, 3, 2, 1], [0, 4, 1, 3], [2, 0, 4, 2], [1, 3, 0, 4]];

  class Dreadnought extends Boss {
    constructor(G) {
      super(G, 'DYSON DREADNOUGHT');
      this.phases = 3; this.reward = 40000; this.sweep = 0; this.sweepI = 0;
      this.panels = [-1, 1].map((s) => new Part(this, 'panel', s * 215, 24, 40, 260, 'dreadPanel'));
      this.turrets = [-1, 1].map((s) => new Part(this, 'turret', s * 125, 58, 30, 330, 'dreadTurret'));
      this.core = new Part(this, 'core', 0, 40, 46, 2400, 'dreadCore');
      this.core.shielded = true;
      this.turrets[1].wait = 3.5;
      this.parts = [...this.panels, ...this.turrets, this.core];
      this.seal();
    }

    onPartHit(p, G) {
      if (p === this.core && this.phase === 2 && p.hp < p.max * 0.42) this.supernova(G);
    }

    // Final phase. Triggered by core damage, or by the director when the music hits its
    // last lift — in which case any modules still attached are blown off first.
    supernova(G) {
      if (this.phase === 3 || this.state === 'dying') return;
      for (const q of this.panels.concat(this.turrets)) {
        if (!q.alive) continue;
        q.alive = false; q.hp = 0;
        G.boom(q.x, q.y, 62, null, 'bigboom'); G.dropCores(q.x, q.y, 4);
      }
      this.phase = 3; this.core.shielded = false;
      G.clearBullets(true); G.juice(0.9, 12, 0.12);
      G.bg.heatTarget = 1;
      G.banner('SUPERNOVA PROTOCOL', 'It is burning everything it has', '#ff4757', 2.2);
      G.cue('bigboom', this.x); G.cue('alarm');
    }

    onPartDead(p, G) {
      if (p === this.core) return this.destroy(G, true);
      G.boom(p.x, p.y, 62, p.kind === 'panel' ? 'cyan' : null, 'bigboom'); G.juice(0.65, 0, 0.08);
      G.onKill(p.x, p.y, 2500); G.dropCores(p.x, p.y, 8);
      if (this.phase === 1 && !this.panels.concat(this.turrets).some((q) => q.alive)) {
        this.phase = 2; this.core.shielded = false;
        G.clearBullets(true); G.juice(0.8, 10);
        G.banner('CORE EXPOSED', 'Shutters are open — hit the reactor', '#35e6ff', 2);
        G.cue('phase');
        G.addPickup('shield', this.x, this.y + 110);
      }
    }

    update(dt, G) {
      const A = G.audio;
      this.t += dt; this.cool -= dt;
      // The fight is paced to end with the music: damage ramps up in the final seconds.
      const left = G.director.fightLeft;
      this.dmgMul = left < 18 ? 1 + (18 - Math.max(0, left)) * 0.22 : 1;
      if (this.state === 'dying') { this.dying(dt, G, 250, 80, 2.6); this.place(); return; }

      const ty = 150;
      this.y += (ty - this.y) * Math.min(1, dt * 0.9);
      if (this.state === 'enter' && this.y > ty - 24) this.state = 'fight';
      const tx = W / 2 + Math.sin(A.swayPhase * 0.25) * (this.phase === 1 ? 46 : 80);
      this.x += (tx - this.x) * Math.min(1, dt * 1.2);
      this.place();
      if (this.state !== 'fight' || !G.canFire) return;
      const dens = G.diff.bullets;

      // collector arrays: needle curtains that sweep with the sway, fired on hi-hats
      for (const q of this.panels) {
        q.cool -= dt;
        if (!q.alive || !A.ev.hat || q.cool > 0) continue;
        q.cool = Math.max(0.24, A.period * 0.5);
        const a = DOWN + Math.sin(A.swayPhase * 0.5 + q.ox) * 0.55;
        for (const k of [-1, 0, 1]) G.fireE(q.x, q.y + 26, a + k * 0.17, 240, 'needle');
        G.fx.glow(q.x, q.y + 20, 0, 40, 0.15, 60, 'cyan');
      }

      // wing railguns: track, lock on a snare, fire on the next downbeat
      for (const q of this.turrets) {
        if (!q.alive) continue;
        q.st += dt;
        if (q.mode === 0) {
          const p = G.target(q.x, q.y);
          q.aim += U.angDiff(q.aim, Math.atan2(p.y - q.y, p.x - q.x)) * Math.min(1, dt * 3.5);
          if (q.st > q.wait && A.ev.snare) { q.mode = 1; q.st = 0; G.cue('warn', q.x); }
        } else if (q.st > 0.5 && (A.ev.downbeat || q.st > A.period * 4.5)) {
          G.addBeam(q.x + Math.cos(q.aim) * 46, q.y + Math.sin(q.aim) * 46, q.aim, 30, 0.3, 40);
          q.mode = 0; q.st = 0; q.wait = A.period * U.rand(4, 8);
        }
      }

      if (this.phase < 2 || G.lull) return; // during the valley the reactor only charges
      const c = this.core, hot = this.phase === 3;
      if (A.ev.kick && this.cool <= 0) {
        this.cool = A.period * (hot ? 0.95 : 1.9);
        const n = Math.round((hot ? 18 : 16) * dens), off = (++this.rings % 2) * (Math.PI / n);
        G.ringE(c.x, c.y, n, hot ? 200 : 175, off, 'orb');
        if (hot && this.rings % 2 === 0) G.ringE(c.x, c.y, n >> 1, 120, off + 0.2, 'big');
        G.fx.ring(c.x, c.y, 30, 130, 0.3, hot ? 'red' : 'magenta', 6);
      }
      if (A.ev.snare && c.cool <= 0) {
        c.cool = A.period * 1.5;
        G.aimE(c.x, c.y + 20, 5, 0.17, 310, 'needle');
      }
      c.cool -= dt;
      this.spT -= dt;
      if (this.spT <= 0) {
        this.spT = (0.11 * (1.5 - 0.7 * A.level.mid)) / dens;
        this.spiral += 0.23;
        const arms = hot ? 3 : 2;
        for (let k = 0; k < arms; k++) G.fireE(c.x, c.y, this.spiral + (k * TAU) / arms, 170, 'orb');
      }
      if (hot && A.ev.downbeat) {
        // one lane of the current sweep per bar, with a swarm chain every fourth
        const seq = SWEEPS[this.sweep % SWEEPS.length];
        G.addFlare(seq[this.sweepI], 3);
        if (++this.sweepI >= seq.length) { this.sweepI = 0; this.sweep++; }
        if (++this.bars % 4 === 0) G.director.spawnWave('chain');
      }
    }

    draw(g, G) {
      const S = DS.SPR, A = G.audio, c = this.core, dying = this.state === 'dying';
      // engines
      g.globalCompositeOperation = 'lighter';
      for (const x of [-78, -46, -14, 14, 46, 78]) DS.blit(g, S.glow.orange, this.x + x, this.y - 124, 0, 0.7, 1.3 + A.pulse * 0.6 + Math.random() * 0.2);
      g.globalCompositeOperation = 'source-over';
      DS.blit(g, S.dreadHull, this.x, this.y, 0, 1);

      // railgun telegraphs
      if (!dying) {
        g.globalCompositeOperation = 'lighter';
        for (const q of this.turrets) {
          if (!q.alive) continue;
          g.save(); g.translate(q.x, q.y); g.rotate(q.aim);
          if (q.mode === 1) {
            const pu = 0.5 + 0.5 * Math.sin(q.st * 40);
            g.fillStyle = `rgba(255,61,154,${0.12 + 0.1 * pu})`; g.fillRect(46, -15, 1500, 30);
            g.fillStyle = `rgba(255,220,235,${0.55 + 0.4 * pu})`; g.fillRect(46, -1.5, 1500, 3);
          } else {
            g.fillStyle = 'rgba(255,61,154,0.22)';
            for (let d = 50 + ((this.t * 240) % 28); d < 1200; d += 28) g.fillRect(d, -1, 14, 2);
          }
          g.restore();
        }
        g.globalCompositeOperation = 'source-over';
      }

      for (const q of this.panels) if (q.alive) DS.blit(g, q.flash > 0 ? S.dreadPanel_w : S.dreadPanel, q.x, q.y, 0, 1 + A.hatPulse * 0.05);
      for (const q of this.turrets) if (q.alive) DS.blit(g, q.flash > 0 ? S.dreadTurret_w : S.dreadTurret, q.x, q.y, q.aim - DOWN, 1);

      // reactor
      if (!dying) {
        g.globalCompositeOperation = 'lighter';
        DS.blit(g, S.glow[this.phase === 3 ? 'red' : 'gold'], c.x, c.y, 0, 4.6 + A.pulse * 1.4);
        if (G.lull) DS.blit(g, S.glow.white, c.x, c.y, 0, 3 + 4 * G.director.lullCharge + Math.random() * 0.4);
        g.globalCompositeOperation = 'source-over';
      }
      DS.blit(g, c.flash > 0 ? S.dreadCore_w : S.dreadCore, c.x, c.y, this.t * (this.phase === 3 ? 2.4 : 0.8), 1 + A.pulse * 0.08);
      if (this.phase === 1 && !dying) {
        // closed shutters
        g.lineCap = 'butt';
        for (let i = 0; i < 6; i++) {
          const a = this.t * 0.7 + (i * TAU) / 6;
          g.strokeStyle = i % 2 ? '#3d2794' : '#5437b8'; g.lineWidth = 20;
          g.beginPath(); g.arc(c.x, c.y, 40, a, a + TAU / 6 - 0.06); g.stroke();
          g.strokeStyle = '#ffc531'; g.lineWidth = 3;
          g.beginPath(); g.arc(c.x, c.y, 51, a, a + TAU / 6 - 0.06); g.stroke();
        }
        g.fillStyle = `rgba(53,230,255,${0.14 + 0.1 * Math.sin(this.t * 5)})`;
        g.beginPath(); g.arc(c.x, c.y, 54, 0, TAU); g.fill();
      }
    }
  }

  DS.Warden = Warden; DS.Dreadnought = Dreadnought;
})();
