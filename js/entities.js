'use strict';
/* Player ship, enemy archetypes, projectiles, hazards and pickups. */
(function () {
  const DS = window.DS, U = DS.U, TAU = U.TAU, W = DS.W, H = DS.H;
  const DOWN = Math.PI / 2;

  // =====================================================================
  // Player
  // =====================================================================
  class Player {
    constructor(G) { this.G = G; this.reset(); }

    reset() {
      Object.assign(this, {
        x: W / 2, y: H - 150, vx: 0, vy: 0, bank: 0, t: 0,
        hull: 100, shield: 100, shieldDelay: 0, shieldFlash: 0, inv: 1.5,
        tier: 1, od: 0, odT: 0, odSfx: 0,
        dashT: 0, dashCd: 0, dvx: 0, dvy: 0,
        fireT: 0, plasmaT: 0, missileT: 0, wingT: 0, dead: false,
      });
      this.wing = [{ x: W / 2 - 46, y: H - 130 }, { x: W / 2 + 46, y: H - 130 }];
    }

    update(dt, inp) {
      if (this.dead) return;
      const G = this.G, fx = G.fx, A = G.audio;
      this.t += dt;
      this.inv -= dt; this.dashCd -= dt; this.shieldFlash = Math.max(0, this.shieldFlash - dt * 3);

      // --- movement ---
      let mx = inp.mx, my = inp.my;
      const len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }
      if (inp.dash && this.dashCd <= 0) {
        // Phase-shift: a short burst along the move direction (straight up if idle).
        const dx = len > 0.1 ? mx : 0, dy = len > 0.1 ? my : -1, dl = Math.hypot(dx, dy) || 1;
        this.dvx = (dx / dl) * 1450; this.dvy = (dy / dl) * 1450;
        this.dashT = 0.15; this.dashCd = 0.85; this.inv = Math.max(this.inv, 0.42);
        A.sfx('dash'); fx.ring(this.x, this.y, 12, 70, 0.25, 'cyan', 3);
      }
      const px = this.x;
      if (this.dashT > 0) {
        this.dashT -= dt;
        this.x += this.dvx * dt; this.y += this.dvy * dt;
        fx.ghost(DS.SPR.player_w, this.x, this.y, 0, 1, 0.22);
      } else {
        const k = Math.min(1, dt * 18);
        this.vx += (mx * 440 - this.vx) * k; this.vy += (my * 440 - this.vy) * k;
        this.x += this.vx * dt; this.y += this.vy * dt;
      }
      this.x += inp.dragX; this.y += inp.dragY;
      this.x = U.clamp(this.x, 22, W - 22); this.y = U.clamp(this.y, 60, H - 34);
      const bankT = dt > 0 ? U.clamp((this.x - px) / dt / 440, -1, 1) : 0;
      this.bank += (bankT - this.bank) * Math.min(1, dt * 10);

      // --- shield regeneration ---
      this.shieldDelay -= dt;
      if (this.shieldDelay <= 0 && this.shield < 100) this.shield = Math.min(100, this.shield + 8 * dt);

      // --- weapons (auto-fire) ---
      this.fireT -= dt;
      if (this.fireT <= 0) {
        this.fireT += 0.1;
        G.pShot(this.x - 10, this.y - 26, 0, -1050, 1, 0);
        G.pShot(this.x + 10, this.y - 26, 0, -1050, 1, 0);
        A.sfx('shoot', this.x);
      }
      if (this.tier >= 2) {
        this.plasmaT -= dt;
        if (this.plasmaT <= 0) {
          this.plasmaT += 0.15;
          for (const a of this.tier >= 4 ? [-0.38, -0.18, 0.18, 0.38] : [-0.2, 0.2]) G.pShot(this.x, this.y - 16, Math.sin(a) * 780, -Math.cos(a) * 780, 1.1, 1);
          A.sfx('plasma', this.x);
        }
      }
      if (this.tier >= 3) {
        this.missileT -= dt;
        if (this.missileT <= 0) {
          this.missileT += 0.5;
          G.pShot(this.x - 22, this.y + 4, -180, -260, 4, 2);
          G.pShot(this.x + 22, this.y + 4, 180, -260, 4, 2);
          A.sfx('missile', this.x);
        }
      }
      // wingman drones trail the ship and add their own lasers
      for (let i = 0; i < 2; i++) {
        const w = this.wing[i], k = Math.min(1, dt * 9);
        w.x += (this.x + (i ? 48 : -48) - w.x) * k; w.y += (this.y + 22 - w.y) * k;
      }
      if (this.tier >= 4) {
        this.wingT -= dt;
        if (this.wingT <= 0) { this.wingT += 0.15; for (const w of this.wing) G.pShot(w.x, w.y - 12, 0, -980, 1, 0); }
      }

      // --- Solar Overdrive ---
      if (inp.od && this.od >= 100 && this.odT <= 0) {
        this.odT = 4.2; this.odSfx = 0.42;
        A.sfx('beam', this.x); A.setLoop(true);
        fx.shake(0.5); fx.flash = 0.4; fx.flashCol = '255,226,122'; fx.ring(this.x, this.y, 20, 220, 0.5, 'gold', 6);
      }
      if (this.odT > 0) {
        this.odT -= dt; this.od = Math.max(0, (this.odT / 4.2) * 100);
        this.odSfx -= dt;
        if (this.odSfx <= 0 && !A.loopSrc) { this.odSfx = 0.42; A._synthSfx('beam'); } // only without samples
        if (this.odT <= 0) A.setLoop(false);
        fx.trauma = Math.max(fx.trauma, 0.22);
        G.beamTick(dt);
      }

      // --- engine trail ---
      for (const s of [-5, 5]) fx.glow(this.x + s, this.y + 36, U.rand(-12, 12), U.rand(180, 300), 0.22, 16 + A.pulse * 8, 'cyan');
    }

    hit(dmg) {
      const G = this.G, fx = G.fx;
      if (this.dead || this.inv > 0 || this.dashT > 0 || G.god) return false;
      dmg *= G.diff.dmg;
      let hullDmg = dmg;
      if (this.shield > 0) { const s = Math.min(this.shield, dmg); this.shield -= s; hullDmg -= s; this.shieldFlash = 1; }
      if (hullDmg > 0.5) {
        this.hull -= hullDmg;
        G.audio.sfx('hit', this.x); fx.shake(0.6); fx.stop(0.08); fx.flash = 0.32; fx.flashCol = '255,71,87';
        fx.sparks(this.x, this.y, 14, 'red', 320);
      } else {
        G.audio.sfx('shield', this.x); fx.shake(0.3); fx.stop(0.04);
        fx.ring(this.x, this.y, 30, 60, 0.25, 'cyan', 4);
      }
      this.inv = 1.0; this.shieldDelay = 3.5;
      G.onPlayerHit();
      if (this.hull <= 0) { this.hull = 0; this.dead = true; G.onPlayerDead(); }
      return true;
    }

    draw(g) {
      if (this.dead) return;
      const G = this.G, A = G.audio, S = DS.SPR;
      g.globalCompositeOperation = 'lighter';
      if (this.odT > 0) {
        // Overdrive beam: stacked translucent columns with a hot white core.
        const fl = 0.85 + Math.random() * 0.3, top = this.y - 30, a = Math.min(1, this.odT * 3);
        for (const [w, col, al] of [[92, '255,61,154', 0.22], [62, '255,197,49', 0.5], [30, '255,247,230', 0.95]]) {
          g.fillStyle = `rgba(${col},${al * a})`;
          g.fillRect(this.x - (w * fl) / 2, 0, w * fl, top);
        }
        DS.blit(g, S.glow.gold, this.x, top, 0, 3.4 * fl);
      }
      const flick = 0.8 + Math.random() * 0.4 + A.pulse * 0.4;
      for (const s of [-5, 5]) { DS.blit(g, S.glow.cyan, this.x + s, this.y + 42, 0, 0.34, 0.95 * flick); DS.blit(g, S.glow.white, this.x + s, this.y + 37, 0, 0.16, 0.4 * flick); }
      if (this.tier >= 4) for (const w of this.wing) DS.blit(g, S.glow.cyan, w.x, w.y + 16, 0, 0.2, 0.5 * flick);
      g.globalCompositeOperation = 'source-over';

      if (this.tier >= 4) for (const w of this.wing) DS.blit(g, S.wingman, w.x, w.y, this.bank * 0.1);
      const blink = this.inv > 0 && this.dashT <= 0 && Math.floor(this.t * 22) % 2 === 0;
      g.globalAlpha = blink ? 0.4 : 1;
      DS.blit(g, S.player, this.x, this.y, this.bank * 0.12, 1 - Math.abs(this.bank) * 0.2, 1);
      g.globalAlpha = 1;

      if (this.shield > 1 || this.shieldFlash > 0) {
        g.strokeStyle = `rgba(122,200,255,${0.1 + 0.28 * (this.shield / 100) + this.shieldFlash * 0.6})`;
        g.lineWidth = 2 + this.shieldFlash * 3;
        g.beginPath(); g.arc(this.x, this.y, 38 + this.shieldFlash * 6, 0, TAU); g.stroke();
      }
      // focused hitbox
      g.fillStyle = '#ff3d9a'; g.beginPath(); g.arc(this.x, this.y, 5, 0, TAU); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(this.x, this.y, 2.6, 0, TAU); g.fill();
    }
  }

  // =====================================================================
  // Enemies — data + behaviours keyed by archetype
  // =====================================================================
  const TYPES = {
    swarmer: { hp: 3, r: 15, hull: 13, score: 100, cores: 1, threat: 1, spr: 'swarmer', fx: { glow: 'magenta', debris: '#c2187a' } },
    interceptor: { hp: 16, r: 21, hull: 18, score: 350, cores: 2, threat: 2.5, spr: 'interceptor', fx: { debris: '#e0661a' } },
    weaver: { hp: 22, r: 26, hull: 20, score: 400, cores: 2, threat: 2.5, spr: 'weaver', fx: { glow: 'cyan', debris: '#35e6ff', spark: 'cyan' } },
    seeker: { hp: 8, r: 16, hull: 15, score: 200, cores: 1, threat: 1.5, spr: 'seeker', fx: { debris: '#ff8a1f' } },
    cruiser: { hp: 130, r: 58, hull: 40, score: 2000, cores: 7, threat: 7, spr: 'cruiser', fx: { glow: 'violet', debris: '#6b3fd1' } },
    turret: { hp: 48, r: 25, hull: 22, score: 900, cores: 3, threat: 4, spr: 'turret', fx: { glow: 'cyan', debris: '#1fc7c7' } },
  };

  const BEH = {
    // --- Swarmer drones: fragile chains snaking in S-curves timed to the beat ---
    swarmer: {
      init(e) { if (e.x0 === undefined) e.x0 = e.x; e.amp = e.amp || 90; e.vy = e.vy || 150; e.ampS = e.amp * 0.6; e.fireP = e.fireP || 0; },
      update(e, dt, G) {
        const A = G.audio;
        e.y += e.vy * G.diff.speed * dt * (1 + 0.4 * A.pulse);
        // weave width breathes with the mid band (arpeggios); phase rides the beat clock
        e.ampS += (e.amp * (0.5 + 0.8 * A.level.mid) - e.ampS) * Math.min(1, dt * 3);
        const nx = e.x0 + Math.sin(A.swayPhase + e.ph + e.y * 0.0105) * e.ampS;
        if (dt > 0) e.rot = -U.clamp((nx - e.x) / dt / 600, -0.6, 0.6);
        e.x = nx;
        if (A.ev.hat && G.canFire && e.fireP && e.y > 40 && e.y < H * 0.55 && Math.random() < e.fireP) G.aimE(e.x, e.y + 10, 1, 0, 230, 'orb');
        if (e.y > H + 50) e.alive = false;
      },
    },

    // --- Pulse Interceptors: hover, then lunge and fire a 3-way spread on snare hits ---
    interceptor: {
      init(e) { e.hx = e.hx || e.x; e.hy = e.hy || 200; e.state = 0; e.st = 0; e.stay = e.stay || 11; e.dv = 0; },
      update(e, dt, G) {
        const A = G.audio, p = G.player;
        e.st += dt;
        if (e.state === 0) {
          const k = Math.min(1, dt * 3);
          e.x += (e.hx - e.x) * k; e.y += (e.hy - e.y) * k;
          if (Math.abs(e.y - e.hy) < 6) { e.state = 1; e.st = 0; }
        } else if (e.state === 1) {
          const tx = e.hx + Math.sin(A.swayPhase + e.ph) * 36 * (0.5 + A.level.mid), ty = e.hy + Math.cos(A.swayPhase * 2 + e.ph) * 10;
          const k = Math.min(1, dt * 6);
          e.x += (tx - e.x) * k; e.y += (ty - e.y) * k;
          e.rot = U.clamp((p.x - e.x) * -0.0012, -0.35, 0.35);
          if (e.t > e.stay) { e.state = 4; e.st = 0; }
          else if (A.ev.snare && e.cool <= 0 && G.canFire && Math.random() < 0.55) {
            e.state = 2; e.st = 0; e.sx0 = e.x; e.sy0 = e.y;
            e.lx = U.clamp(p.x, e.hx - 150, e.hx + 150); e.ly = Math.min(e.hy + U.rand(90, 150), p.y - 170);
            G.fx.ring(e.x, e.y, 10, 44, 0.2, 'orange', 3);
          }
        } else if (e.state === 2) {
          const k = Math.min(1, e.st / 0.16), q = U.easeOut(k);
          e.x = U.lerp(e.sx0, e.lx, q); e.y = U.lerp(e.sy0, e.ly, q);
          G.fx.glow(e.x, e.y - 20, 0, -60, 0.2, 26, 'orange');
          if (k >= 1) { G.aimE(e.x, e.y + 18, 3, 0.2, 300, 'needle'); e.state = 3; e.st = 0; }
        } else if (e.state === 3) {
          if (e.st > 0.22) { const k = Math.min(1, dt * 3.5); e.x += (e.hx - e.x) * k; e.y += (e.hy - e.y) * k; }
          if (e.st > 0.8) { e.state = 1; e.cool = A.period * 0.9; }
        } else {
          // out of patience: dive past the player and leave
          e.dv += 900 * dt; e.y += e.dv * dt; e.x += (p.x - e.x) * Math.min(1, dt * 0.6);
          G.fx.glow(e.x, e.y - 24, 0, -40, 0.2, 24, 'orange');
          if (e.y > H + 60) e.alive = false;
        }
      },
    },

    // --- Prism Weavers: mirror panels strafing in figure-eights, firing on hi-hats ---
    weaver: {
      init(e) { e.ax = e.ax || e.x; e.ay = e.ay || 210; e.dir = e.dir || 1; e.rx = e.rx || 150; e.stay = e.stay || 15; e.th = e.ph; },
      update(e, dt, G) {
        const A = G.audio;
        e.th += dt * (TAU / (8 * A.period)) * (0.55 + 0.9 * A.level.mid) * e.dir;
        const leaving = e.t > e.stay;
        const tx = e.ax + Math.cos(e.th) * e.rx, ty = leaving ? -100 : e.ay + Math.sin(e.th * 2) * 46;
        const k = Math.min(1, dt * (e.t < 1.2 ? 2.2 : leaving ? 1.5 : 5));
        e.x += (tx - e.x) * k; e.y += (ty - e.y) * k;
        e.rot = Math.sin(e.th) * 0.12 * e.dir;
        if (leaving && e.y < -70) e.alive = false;
        if (A.ev.hat && e.cool <= 0 && G.canFire && e.t > 1.2 && !leaving) {
          e.cool = Math.max(0.26, A.period * 0.5);
          G.fireE(e.x - 24, e.y + 14, DOWN + 0.08, 250, 'orb');
          G.fireE(e.x + 24, e.y + 14, DOWN - 0.08, 250, 'orb');
          A.sfx('eshot', e.x);
          G.fx.glow(e.x, e.y + 10, 0, 40, 0.15, 40, 'cyan');
        }
      },
    },

    // --- Flare Seekers: homing mines that burst into a needle ring ---
    seeker: {
      init(e) { e.vx = 0; e.vy = 120; },
      update(e, dt, G) {
        const p = G.player, A = G.audio, a = Math.atan2(p.y - e.y, p.x - e.x);
        e.vx += Math.cos(a) * 270 * dt; e.vy += Math.sin(a) * 270 * dt;
        const sp = Math.hypot(e.vx, e.vy), mx = (150 + A.pulse * 90) * G.diff.speed;
        if (sp > mx) { e.vx *= mx / sp; e.vy *= mx / sp; }
        e.x += e.vx * dt; e.y += e.vy * dt;
        e.rot += dt * (2 + A.level.mid * 5);
        e.sc = 1 + A.pulse * 0.12;
        if (e.t > 13 || e.y > H + 60) e.kill(G, false);
      },
      death(e, G) { if (G.canFire) G.ringE(e.x, e.y, 8, 150, e.rot, 'needle'); },
    },

    // --- Aegis Cruisers: rotating shield arcs, bullet rings on heavy bass ---
    cruiser: {
      init(e) { e.hx = e.hx || e.x; e.hy = e.hy || 200; e.sa = 0; e.rings = 0; e.stay = e.stay || 26; },
      // 0 = hull hit · 1 = absorbed by a shield arc · 2 = slipped through the gap but missed the hull
      block(e, b, G) {
        const dx = b.x - e.x, dy = b.y - e.y, d = Math.hypot(dx, dy);
        if (d < 42) return 0;
        const a = Math.atan2(dy, dx);
        for (let i = 0; i < 3; i++) {
          if (Math.abs(U.angDiff(e.sa + (i * TAU) / 3, a)) < 0.56) {
            G.fx.sparks(b.x, b.y, 3, 'cyan', 170, a, 0.8); G.audio.sfx('clink', b.x);
            return 1;
          }
        }
        return 2;
      },
      update(e, dt, G) {
        const A = G.audio, leaving = e.t > e.stay;
        const tx = e.hx + Math.sin(e.t * 0.45 + e.ph) * 110, ty = leaving ? -150 : e.hy;
        e.x += (tx - e.x) * Math.min(1, dt * 1.5); e.y += (ty - e.y) * Math.min(1, dt * (leaving ? 0.8 : 1.4));
        if (leaving && e.y < -110) e.alive = false;
        e.sa += dt * (TAU / (8 * A.period)) * (0.6 + 0.8 * A.level.mid);
        if (!leaving && G.canFire && e.cool <= 0 && e.y > e.hy - 30 && (A.ev.heavy || A.ev.downbeat)) {
          e.cool = A.period * 3.2;
          const n = Math.round(14 * G.diff.bullets), off = (++e.rings % 2) * (Math.PI / n);
          G.ringE(e.x, e.y + 6, n, 165, off, 'orb');
          if (A.ev.heavy) G.ringE(e.x, e.y + 6, n >> 1, 112, off + 0.3, 'big');
          G.fx.ring(e.x, e.y + 6, 20, 96, 0.3, 'magenta', 5);
        }
      },
      over(e, g) {
        g.globalCompositeOperation = 'lighter';
        g.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
          const a = e.sa + (i * TAU) / 3;
          g.strokeStyle = 'rgba(53,230,255,0.28)'; g.lineWidth = 11;
          g.beginPath(); g.arc(e.x, e.y, 54, a - 0.5, a + 0.5); g.stroke();
          g.strokeStyle = 'rgba(200,250,255,0.95)'; g.lineWidth = 3.5;
          g.beginPath(); g.arc(e.x, e.y, 54, a - 0.5, a + 0.5); g.stroke();
        }
        g.lineCap = 'butt';
        g.globalCompositeOperation = 'source-over';
      },
    },

    // --- Railgun Turrets: slide onto the player's lane, telegraph, fire on the downbeat ---
    turret: {
      init(e) { e.ty = e.ty || 74; e.state = 0; e.st = 0; e.shots = 0; e.maxShots = e.maxShots || 3; },
      update(e, dt, G) {
        const A = G.audio, p = G.player;
        e.st += dt;
        if (e.state === 0) {
          e.y += (e.ty - e.y) * Math.min(1, dt * 3);
          if (Math.abs(e.y - e.ty) < 4) { e.state = 1; e.st = 0; }
        } else if (e.state === 1) {
          const d = p.x - e.x;
          e.x += Math.sign(d) * Math.min(Math.abs(d), 150 * G.diff.speed * dt);
          if (e.shots >= e.maxShots || e.t > 24) e.state = 4;
          else if (e.st > 0.9 && G.canFire && (A.ev.snare || A.ev.hat) && Math.abs(d) < 70) { e.state = 2; e.st = 0; A.sfx('warn', e.x); }
        } else if (e.state === 2) {
          if (e.st > 0.45 && (A.ev.downbeat || e.st > A.period * 4.5)) {
            G.addBeam(e.x, e.y + 40, DOWN, 26, 0.28, 38);
            e.state = 3; e.st = 0; e.shots++;
          }
        } else if (e.state === 3) {
          if (e.st > A.period * 2) { e.state = 1; e.st = 0; }
        } else {
          e.y -= 170 * dt;
          if (e.y < -80) e.alive = false;
        }
      },
      under(e, g) {
        if (e.state !== 1 && e.state !== 2) return;
        const lock = e.state === 2, y0 = e.y + 42;
        g.globalCompositeOperation = 'lighter';
        if (lock) {
          const pu = 0.5 + 0.5 * Math.sin(e.st * 40);
          g.fillStyle = `rgba(255,61,154,${0.12 + 0.1 * pu})`; g.fillRect(e.x - 13, y0, 26, H);
          g.fillStyle = `rgba(255,220,235,${0.55 + 0.4 * pu})`; g.fillRect(e.x - 1.5, y0, 3, H);
        } else {
          g.fillStyle = 'rgba(255,61,154,0.3)';
          for (let y = y0 + ((e.t * 240) % 28); y < H; y += 28) g.fillRect(e.x - 1, y, 2, 14);
        }
        g.globalCompositeOperation = 'source-over';
      },
    },
  };

  class Enemy {
    constructor(G, type, x, y, o) {
      const T = (this.T = TYPES[type]);
      this.type = type; this.x = x; this.y = y; this.t = 0; this.flash = 0; this.alive = true;
      this.rot = 0; this.sc = 1; this.cool = 0; this.ph = U.rand(0, TAU);
      this.r = T.r; this.hullR = T.hull; this.hp = this.max = T.hp; this.threat = T.threat;
      if (o) Object.assign(this, o);
      BEH[type].init(this, G);
    }

    // Returns true when the projectile is consumed. `b` is null for the overdrive beam.
    damage(d, G, b) {
      if (!this.alive) return false;
      const B = BEH[this.type];
      if (b && B.block) { const r = B.block(this, b, G); if (r === 1) return true; if (r === 2) return false; }
      this.hp -= d; this.flash = 0.07;
      if (this.hp <= 0) this.kill(G, true);
      return true;
    }

    kill(G, scored) {
      if (!this.alive) return;
      this.alive = false;
      const T = this.T, big = this.hullR > 30;
      G.fx.explode(this.x, this.y, this.hullR * 1.3, T.fx);
      G.audio.sfx(big ? 'bigboom' : this.hullR >= 18 ? 'boomMed' : 'boom', this.x);
      if (big) { G.fx.shake(0.55); G.fx.stop(0.07); } else G.fx.shake(0.08);
      if (scored) { G.onKill(this.x, this.y, T.score); G.dropCores(this.x, this.y, T.cores); if (big) G.dropBonus(this.x, this.y); }
      const B = BEH[this.type];
      if (B.death) B.death(this, G);
    }

    update(dt, G) {
      this.t += dt; this.flash -= dt; this.cool -= dt;
      BEH[this.type].update(this, dt, G);
    }

    draw(g, G) {
      const B = BEH[this.type], pulse = G.audio.pulse;
      if (B.under) B.under(this, g, G);
      // formations "breathe": everything swells and surges a few pixels on each kick
      DS.blit(g, DS.SPR[this.flash > 0 ? this.T.spr + '_w' : this.T.spr], this.x, this.y + pulse * 5, this.rot, this.sc * (1 + pulse * 0.07));
      if (B.over) B.over(this, g, G);
    }
  }

  // =====================================================================
  // Hazards
  // =====================================================================
  class Beam {
    constructor(x, y, ang, w, dur, dmg) { Object.assign(this, { x, y, ang, w, dur, dmg, t: 0, c: Math.cos(ang), s: Math.sin(ang) }); }
    update(dt, G) {
      this.t += dt;
      if (this.t < this.dur) {
        const p = G.player, dx = p.x - this.x, dy = p.y - this.y;
        const along = dx * this.c + dy * this.s, perp = Math.abs(-dx * this.s + dy * this.c);
        if (along > 0 && perp < this.w / 2 + 3) p.hit(this.dmg);
      }
      return this.t < this.dur + 0.2;
    }
    draw(g) {
      const a = this.t < this.dur ? 1 : 1 - (this.t - this.dur) / 0.2, w = this.w * (this.t < this.dur ? 1 + Math.random() * 0.25 : a);
      g.save(); g.translate(this.x, this.y); g.rotate(this.ang);
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = `rgba(255,61,154,${0.35 * a})`; g.fillRect(0, -w * 1.1, 1500, w * 2.2);
      g.fillStyle = `rgba(255,122,195,${0.75 * a})`; g.fillRect(0, -w / 2, 1500, w);
      g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(0, -w / 5, 1500, w / 2.5);
      g.restore();
      g.globalCompositeOperation = 'source-over';
    }
  }

  // A solar-flare column: a readable telegraph, then an eruption.
  class Flare {
    constructor(x, w, warn, dur) { Object.assign(this, { x, w, warn, dur, t: 0, lit: false }); }
    update(dt, G) {
      this.t += dt;
      if (!this.lit && this.t >= this.warn) { this.lit = true; G.audio.sfx('flare', this.x); G.fx.shake(0.28); }
      if (this.lit && this.t < this.warn + this.dur) {
        const p = G.player;
        if (Math.abs(p.x - this.x) < this.w / 2 - 4) p.hit(45);
        if (Math.random() < 0.7) G.fx.glow(this.x + U.rand(-0.5, 0.5) * this.w, U.rand(0, H), U.rand(-30, 30), U.rand(200, 500), 0.4, 50, 'orange');
        // flares burn away any shots caught in the column
        for (const b of G.eb) if (Math.abs(b.x - this.x) < this.w / 2) b.dead = true;
      }
      return this.t < this.warn + this.dur + 0.25;
    }
    draw(g) {
      const x0 = this.x - this.w / 2, w = this.w;
      if (!this.lit) {
        const k = this.t / this.warn, pu = 0.5 + 0.5 * Math.sin(this.t * (10 + k * 30));
        g.fillStyle = `rgba(255,138,31,${0.07 + 0.13 * k + 0.05 * pu})`; g.fillRect(x0, 0, w, H);
        g.fillStyle = `rgba(255,226,122,${0.5 + 0.4 * pu})`;
        g.fillRect(x0, 0, 2, H); g.fillRect(x0 + w - 2, 0, 2, H);
        // descending chevrons
        g.strokeStyle = `rgba(255,197,49,${0.35 + 0.35 * k})`; g.lineWidth = 4;
        for (let y = ((this.t * 300) % 120) - 60; y < H; y += 120) {
          g.beginPath(); g.moveTo(this.x - 22, y); g.lineTo(this.x, y + 20); g.lineTo(this.x + 22, y); g.stroke();
        }
        // fuse closing in from both edges
        g.fillStyle = 'rgba(255,247,230,0.85)';
        g.fillRect(x0, H - 10, (w / 2) * k, 4); g.fillRect(x0 + w - (w / 2) * k, H - 10, (w / 2) * k, 4);
        return;
      }
      const tt = this.t - this.warn, a = tt < this.dur ? 1 : 1 - (tt - this.dur) / 0.25, fl = 0.9 + Math.random() * 0.2;
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = `rgba(255,90,40,${0.4 * a})`; g.fillRect(x0 - 8, 0, w + 16, H);
      g.fillStyle = `rgba(255,170,40,${0.5 * a})`; g.fillRect(this.x - w * 0.4 * fl, 0, w * 0.8 * fl, H);
      g.fillStyle = `rgba(255,243,196,${0.7 * a})`; g.fillRect(this.x - w * 0.16 * fl, 0, w * 0.32 * fl, H);
      g.globalCompositeOperation = 'source-over';
    }
  }

  // =====================================================================
  // Pickups
  // =====================================================================
  const PICK_SPR = { core: 'core', weapon: 'pickWeapon', shield: 'pickShield', repair: 'pickRepair' };

  class Pickup {
    constructor(type, x, y, vx, vy) { Object.assign(this, { type, x, y, vx: vx || 0, vy: vy || 0, t: 0 }); }
    update(dt, G) {
      const p = G.player;
      this.t += dt;
      const dx = p.x - this.x, dy = p.y - this.y, d = Math.hypot(dx, dy) || 1;
      if (this.type === 'core') {
        const pull = d < 180 || G.magnet;
        if (pull && this.t > 0.25 && !p.dead) {
          const sp = 680 + this.t * 300;
          this.vx += ((dx / d) * sp - this.vx) * Math.min(1, dt * 9); this.vy += ((dy / d) * sp - this.vy) * Math.min(1, dt * 9);
        } else {
          this.vx *= Math.max(0, 1 - 2.6 * dt); this.vy += (150 - this.vy) * Math.min(1, dt * 2.2);
        }
        this.x += this.vx * dt; this.y += this.vy * dt;
      } else {
        this.y += 62 * dt; this.x += Math.cos(this.t * 2) * 26 * dt;
        this.x = U.clamp(this.x, 30, W - 30);
      }
      if (d < (this.type === 'core' ? 26 : 36) && !p.dead) { G.collect(this); return false; }
      return this.y < H + 40;
    }
    draw(g, G) {
      const S = DS.SPR;
      if (this.type === 'core') { DS.blit(g, S.core, this.x, this.y, this.t * 3, 1 + G.audio.pulse * 0.25); return; }
      const bob = 1 + Math.sin(this.t * 5) * 0.06 + G.audio.pulse * 0.1;
      g.strokeStyle = 'rgba(255,247,230,0.35)'; g.lineWidth = 2;
      g.beginPath(); g.arc(this.x, this.y, 24 + ((this.t * 24) % 14), 0, TAU); g.stroke();
      DS.blit(g, S[PICK_SPR[this.type]], this.x, this.y, 0, bob * 1.15);
    }
  }

  // =====================================================================
  // Projectiles (plain objects in arrays owned by the game)
  // =====================================================================
  const E_KIND = { orb: { r: 6, spr: 'eOrb', dmg: 22 }, needle: { r: 4.5, spr: 'eNeedle', dmg: 22, rot: true }, big: { r: 11, spr: 'eBig', dmg: 30 } };
  DS.E_KIND = E_KIND;

  DS.updateEnemyBullets = function (G, dt) {
    const B = G.eb, p = G.player;
    let j = 0;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      if (b.dead) continue;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < -30 || b.x > W + 30 || b.y < -40 || b.y > H + 30) continue;
      const dx = b.x - p.x, dy = b.y - p.y, rr = b.r * 0.8 + 4.5;
      if (dx * dx + dy * dy < rr * rr && p.hit(b.dmg)) { G.fx.sparks(b.x, b.y, 5, 'magenta', 200); continue; }
      B[j++] = b;
    }
    B.length = j;
  };

  DS.drawEnemyBullets = function (g, G) {
    const S = DS.SPR, sc = 1 + G.audio.hatPulse * 0.12;
    for (const b of G.eb) {
      const k = E_KIND[b.kind];
      DS.blit(g, S[k.spr], b.x, b.y, k.rot ? Math.atan2(b.vy, b.vx) + DOWN : 0, sc);
    }
  };

  DS.updatePlayerBullets = function (G, dt) {
    const B = G.pb, T = G.targets;
    let j = 0;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      if (b.kind === 2) {
        // homing missile: steer toward the nearest live target ahead
        b.life += dt;
        let best = null, bd = 1e9;
        for (const t of T) {
          if (!t.alive || t.shielded || t.y < -10) continue;
          const d = (t.x - b.x) ** 2 + (t.y - b.y) ** 2;
          if (d < bd) { bd = d; best = t; }
        }
        let a = Math.atan2(b.vy, b.vx);
        if (best && b.life > 0.12) a += U.clamp(U.angDiff(a, Math.atan2(best.y - b.y, best.x - b.x)), -7 * dt, 7 * dt);
        const sp = Math.min(760, Math.hypot(b.vx, b.vy) + 1200 * dt);
        b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp;
        G.fx.glow(b.x, b.y, 0, 0, 0.18, 14, 'pink');
        if (b.life > 3) continue;
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y < -30 || b.y > H + 30 || b.x < -30 || b.x > W + 30) continue;
      let used = false;
      for (const t of T) {
        if (!t.alive) continue;
        const dx = t.x - b.x, dy = t.y - b.y, rr = t.r + b.r;
        if (dx * dx + dy * dy < rr * rr && t.damage(b.dmg * G.dmgMul, G, b)) {
          used = true;
          G.fx.sparks(b.x, b.y, b.kind === 2 ? 6 : 2, b.kind === 1 ? 'gold' : 'cyan', 190, -DOWN, 1.1);
          if (b.kind === 2) G.fx.disc(b.x, b.y, 16, 0.18, '#ffe27a');
          G.audio.sfx('impact', b.x);
          G.stats.hits++;
          break;
        }
      }
      if (!used) B[j++] = b;
    }
    B.length = j;
  };

  const P_SPR = ['pLaser', 'pPlasma', 'pMissile'];
  DS.drawPlayerBullets = function (g, G) {
    const S = DS.SPR;
    for (const b of G.pb) DS.blit(g, S[P_SPR[b.kind]], b.x, b.y, b.kind === 0 ? 0 : Math.atan2(b.vy, b.vx) + DOWN);
  };

  DS.Player = Player; DS.Enemy = Enemy; DS.Beam = Beam; DS.Flare = Flare; DS.Pickup = Pickup; DS.ENEMY_TYPES = TYPES;
})();
