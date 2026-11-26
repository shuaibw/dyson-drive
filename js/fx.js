'use strict';
/* Particles, flat "vector" explosions, floating text, screen shake, hit-stop, flash. */
(function () {
  const DS = window.DS, U = DS.U, TAU = U.TAU;
  const MAX = 1500;
  const HOT = ['#ffe27a', '#ffc531', '#ff8a1f', '#ff3d9a'];

  // kinds: 0 glow · 1 spark · 2 disc · 3 ring · 4 debris · 5 ghost sprite · 6 text
  class FX {
    constructor() {
      this.p = [];
      this.trauma = 0; this.hitstop = 0; this.chroma = 0; this.flash = 0; this.flashCol = '255,247,230';
      this.sx = 0; this.sy = 0;
    }

    clear() { this.p.length = 0; this.trauma = this.hitstop = this.chroma = this.flash = 0; }
    push(o) { if (this.p.length < MAX) { o.max = o.life; this.p.push(o); } }

    glow(x, y, vx, vy, life, size, col, drag) { this.push({ k: 0, x, y, vx, vy, life, size, col, drag: drag || 0 }); }
    spark(x, y, vx, vy, life, col, w) { this.push({ k: 1, x, y, vx, vy, life, col, w: w || 2, drag: 2.2 }); }
    disc(x, y, r, life, col, delay) { this.push({ k: 2, x, y, vx: 0, vy: 0, life, r, col, delay: delay || 0 }); }
    ring(x, y, r0, r1, life, col, w) { this.push({ k: 3, x, y, vx: 0, vy: 0, life, r0, r1, col, w: w || 3 }); }
    debris(x, y, vx, vy, life, size, col) { this.push({ k: 4, x, y, vx, vy, life, size, col, rot: U.rand(0, TAU), vr: U.rand(-9, 9), drag: 1 }); }
    ghost(img, x, y, rot, sx, life) { this.push({ k: 5, x, y, vx: 0, vy: 0, life, img, rot, sx }); }
    text(x, y, str, col, size, life) { this.push({ k: 6, x, y, vx: 0, vy: -46, life: life || 0.8, str, col: col || '#fff7e6', size: size || 15 }); }

    burst(x, y, n, col, speed, life, size) {
      for (let i = 0; i < n; i++) {
        const a = U.rand(0, TAU), s = U.rand(0.25, 1) * speed;
        this.glow(x, y, Math.cos(a) * s, Math.sin(a) * s, U.rand(0.5, 1) * life, size, col, 2.5);
      }
    }

    sparks(x, y, n, col, speed, dir, spread) {
      for (let i = 0; i < n; i++) {
        const a = dir === undefined ? U.rand(0, TAU) : dir + U.rand(-spread, spread), s = U.rand(0.35, 1) * speed;
        this.spark(x, y, Math.cos(a) * s, Math.sin(a) * s, U.rand(0.18, 0.42), col);
      }
    }

    // Flat layered blast: a white flash disc, staggered hot discs, a shock ring, sparks, shards.
    explode(x, y, s, o) {
      o = o || {};
      const pal = o.pal || HOT;
      this.disc(x, y, s * 1.15, 0.2, '#fff7e6');
      const n = 3 + Math.floor(s / 13);
      for (let i = 0; i < n; i++) this.disc(x + U.rand(-s, s) * 0.55, y + U.rand(-s, s) * 0.55, s * U.rand(0.4, 0.85), U.rand(0.26, 0.5), U.pick(pal), U.rand(0.02, 0.16));
      this.ring(x, y, s * 0.4, s * 2.3, 0.36, o.ring || 'white', 3);
      this.sparks(x, y, 6 + Math.floor(s / 3), o.spark || 'gold', 170 + s * 6);
      this.burst(x, y, 4 + Math.floor(s / 6), o.glow || 'orange', 80 + s * 3, 0.55, 26 + s * 0.6);
      const dn = 2 + Math.floor(s / 9);
      for (let i = 0; i < dn; i++) {
        const a = U.rand(0, TAU), sp = U.rand(60, 240);
        this.debris(x, y, Math.cos(a) * sp, Math.sin(a) * sp, U.rand(0.5, 1), U.rand(3, 7), o.debris || '#6b3fd1');
      }
    }

    shake(v) { this.trauma = Math.min(1, this.trauma + v); }
    stop(secs) { this.hitstop = Math.max(this.hitstop, secs); }

    update(dt, real) {
      // Shake/flash/chroma run on real time so they still decay during hit-stop.
      this.trauma = Math.max(0, this.trauma - real * 1.7);
      this.flash = Math.max(0, this.flash - real * 2.6);
      this.chroma = Math.max(0, this.chroma - real * 9);
      const s = this.trauma * this.trauma * 20;
      this.sx = (Math.random() * 2 - 1) * s; this.sy = (Math.random() * 2 - 1) * s;
      if (dt <= 0) return;
      const P = this.p;
      let j = 0;
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        if (p.delay > 0) { p.delay -= dt; P[j++] = p; continue; }
        p.life -= dt;
        if (p.life <= 0) continue;
        if (p.drag) { const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy *= d; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.k === 4) p.rot += p.vr * dt;
        P[j++] = p;
      }
      P.length = j;
    }

    draw(g) {
      const P = this.p, G = DS.SPR.glow;
      // flat layers
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        if (p.delay > 0) continue;
        const t = 1 - p.life / p.max;
        if (p.k === 2) {
          // swell quickly, then collapse — no alpha, like a cut-out shape
          const r = p.r * (t < 0.3 ? U.easeOut(t / 0.3) : 1 - Math.pow((t - 0.3) / 0.7, 2));
          g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, Math.max(0, r), 0, TAU); g.fill();
        } else if (p.k === 4) {
          g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
          g.globalAlpha = Math.min(1, (p.life / p.max) * 2.5);
          g.fillStyle = p.col; g.beginPath(); g.moveTo(-p.size, p.size * 0.6); g.lineTo(p.size, p.size * 0.4); g.lineTo(0, -p.size); g.fill();
          g.restore();
        } else if (p.k === 5) {
          g.globalAlpha = (p.life / p.max) * 0.5;
          DS.blit(g, p.img, p.x, p.y, p.rot, p.sx, 1);
          g.globalAlpha = 1;
        }
      }
      // additive layers
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        if (p.delay > 0) continue;
        const a = p.life / p.max;
        if (p.k === 0) {
          g.globalAlpha = a;
          const s = p.size * (0.4 + 0.6 * a);
          g.drawImage(G[p.col], p.x - s / 2, p.y - s / 2, s, s);
        } else if (p.k === 1) {
          g.globalAlpha = a;
          g.strokeStyle = SPARK[p.col] || p.col; g.lineWidth = p.w;
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045); g.stroke();
        } else if (p.k === 3) {
          const t = U.easeOut(1 - a);
          g.globalAlpha = a * 0.8;
          g.strokeStyle = SPARK[p.col] || p.col; g.lineWidth = p.w * a + 0.5;
          g.beginPath(); g.arc(p.x, p.y, U.lerp(p.r0, p.r1, t), 0, TAU); g.stroke();
        }
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      // text
      g.textAlign = 'center';
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        if (p.k !== 6) continue;
        g.globalAlpha = Math.min(1, (p.life / p.max) * 2);
        g.font = `800 ${p.size}px ${DS.FONT}`;
        g.fillStyle = 'rgba(18,10,54,0.8)'; g.fillText(p.str, p.x + 1, p.y + 2);
        g.fillStyle = p.col; g.fillText(p.str, p.x, p.y);
      }
      g.globalAlpha = 1;
    }
  }

  const SPARK = { gold: '#ffc531', cyan: '#35e6ff', magenta: '#ff3d9a', white: '#fff7e6', orange: '#ff8a1f', pink: '#ff7ac3', violet: '#a98bff', red: '#ff4757', mint: '#5dffc3' };

  DS.FX = FX;
})();
