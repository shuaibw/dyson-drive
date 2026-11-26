'use strict';
/*
 * Parallax backdrop: gradient void, two drifting nebula sheets, a huge layered sun with a
 * Dyson swarm that fills in as the track progresses, a passing planet and three star layers
 * that pulse with the kick.
 */
(function () {
  const DS = window.DS, U = DS.U, TAU = U.TAU, W = DS.W, H = DS.H, P = DS.PAL;

  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  function nebula(seed, cols) {
    const th = 1280, c = canvas(W / 2, th / 2), g = c.getContext('2d');
    g.scale(0.5, 0.5);
    let s = seed;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const x = rnd() * W, y = rnd() * th, r = 110 + rnd() * 240, col = cols[Math.floor(rnd() * cols.length)], a = 0.05 + rnd() * 0.09;
      for (const oy of [-th, 0, th]) { // wrap vertically so the sheet tiles seamlessly
        const gr = g.createRadialGradient(x, y + oy, 0, x, y + oy, r);
        gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr; g.fillRect(x - r, y + oy - r, r * 2, r * 2);
      }
    }
    c.th = th;
    return c;
  }

  class Background {
    constructor() {
      this.t = 0; this.scroll = 0; this.eclipse = 0; this.eclipseTarget = 0; this.heat = 0; this.heatTarget = 0;

      const base = (this.base = canvas(W, H)), g = base.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, '#2a1260'); gr.addColorStop(0.35, P.space2); gr.addColorStop(0.7, P.space1); gr.addColorStop(1, P.space0);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);

      this.neb = [nebula(7, ['255,61,154', '107,63,209', '150,90,255']), nebula(91, ['31,199,199', '107,63,209', '255,122,195'])];

      const vg = (this.vignette = canvas(W / 4, H / 4)).getContext('2d');
      const v = vg.createRadialGradient(W / 8, H / 8, H / 8 * 0.55, W / 8, H / 8, H / 8 * 1.2);
      v.addColorStop(0, 'rgba(8,5,32,0)'); v.addColorStop(1, 'rgba(8,5,32,0.7)');
      vg.fillStyle = v; vg.fillRect(0, 0, W / 4, H / 4);

      // Sun, drawn once at radius 300: soft corona + flat concentric discs.
      const R = 300, S = (this.sun = canvas(R * 3, R * 3)), sg = S.getContext('2d');
      sg.translate(R * 1.5, R * 1.5);
      const co = sg.createRadialGradient(0, 0, R * 0.8, 0, 0, R * 1.5);
      co.addColorStop(0, 'rgba(255,138,31,0.55)'); co.addColorStop(0.4, 'rgba(255,61,154,0.2)'); co.addColorStop(1, 'rgba(255,61,154,0)');
      sg.fillStyle = co; sg.fillRect(-R * 1.5, -R * 1.5, R * 3, R * 3);
      for (const [r, col] of [[1, '#f26a1b'], [0.9, P.orange], [0.78, '#ffab2e'], [0.63, P.gold], [0.46, P.sun], [0.27, P.sunCore]]) {
        sg.fillStyle = col; sg.beginPath(); sg.arc(0, 0, R * r, 0, TAU); sg.fill();
      }
      // flat surface blobs
      sg.fillStyle = 'rgba(255,226,122,0.35)';
      for (const [x, y, r] of [[-150, 60, 46], [120, 130, 34], [170, -60, 26], [-70, 190, 30], [40, -200, 38]]) { sg.beginPath(); sg.arc(x, y, r, 0, TAU); sg.fill(); }

      const mk = (n, s0, s1, sp, a) => Array.from({ length: n }, () => ({
        x: Math.random() * W, y: Math.random() * H, s: U.rand(s0, s1), sp: sp * U.rand(0.7, 1.3), a: a * U.rand(0.5, 1),
        tw: U.rand(0, TAU), col: U.pick(['#fff7e6', '#fff7e6', '#bdf4ff', '#ffc9e6', '#ffe9a8']),
      }));
      this.stars = [mk(80, 0.8, 1.6, 12, 0.7), mk(46, 1.4, 2.3, 34, 0.85), mk(16, 1.8, 2.8, 110, 0.9)];

      // Dyson swarm: mirrors on three tilted orbits around the sun.
      this.swarm = [];
      for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 110; i++) this.swarm.push({ ring, a: Math.random() * TAU, order: Math.random(), w: U.rand(3, 6) });
    }

    update(dt, A, speed) {
      this.t += dt;
      this.scroll += dt * speed;
      this.eclipse += (this.eclipseTarget - this.eclipse) * Math.min(1, dt * 1.6);
      this.heat += (this.heatTarget - this.heat) * Math.min(1, dt * 1.2);
      const sp = speed * dt;
      for (const layer of this.stars) for (const s of layer) { s.y += s.sp * sp; if (s.y > H + 6) { s.y = -6; s.x = Math.random() * W; } }
    }

    drawSwarm(g, sx, sy, R, progress, front) {
      const built = 0.08 + progress * 0.92;
      for (const m of this.swarm) {
        if (m.order > built) continue;
        const rx = R * (1.22 + m.ring * 0.27), ry = rx * 0.3, tilt = -0.32 + m.ring * 0.25;
        const a = m.a + this.t * (0.1 - m.ring * 0.022), sn = Math.sin(a);
        if (sn > 0 !== front) continue;
        const ex = Math.cos(a) * rx, ey = sn * ry;
        const x = sx + ex * Math.cos(tilt) - ey * Math.sin(tilt), y = sy + ex * Math.sin(tilt) + ey * Math.cos(tilt);
        if (y < -10 || y > H) continue;
        const glint = Math.sin(a * 3 + this.t * 2 + m.order * 20) > 0.86;
        g.fillStyle = glint ? '#fff' : front ? (m.ring === 1 ? P.cyan : P.gold) : 'rgba(120,80,40,0.9)';
        const w = m.w * (front ? 1 : 0.7);
        g.fillRect(x - w / 2, y - w / 4, w, w / 2);
      }
    }

    draw(g, A, progress) {
      const pulse = A.pulse;
      g.drawImage(this.base, 0, 0);

      // nebulae
      for (let i = 0; i < 2; i++) {
        const n = this.neb[i], th = n.th, off = (this.scroll * (i ? 0.16 : 0.07)) % th;
        g.globalAlpha = 0.85 - this.eclipse * 0.35;
        g.drawImage(n, 0, off - th, W, th);
        g.drawImage(n, 0, off, W, th);
      }
      g.globalAlpha = 1;

      // far stars sit behind the sun
      this.drawStars(g, 0, pulse);

      // sun — grows and descends as the run nears the megastructure
      const R = 170 + 125 * progress, sx = W * 0.66, sy = -70 + 120 * progress;
      this.drawSwarm(g, sx, sy, R, progress, false);
      const sc = (R / 300) * (1 + pulse * 0.012);
      const sw = this.sun.width * sc;
      g.drawImage(this.sun, sx - sw / 2, sy - sw / 2, sw, sw);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.1 + pulse * 0.22 + A.level.bass * 0.12;
      const cs = R * (3.2 + pulse * 0.5);
      g.drawImage(DS.SPR.glow[this.heat > 0.5 ? 'red' : 'orange'], sx - cs / 2, sy - cs / 2, cs, cs);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      if (this.heat > 0.01) { g.fillStyle = `rgba(255,40,90,${0.22 * this.heat})`; g.beginPath(); g.arc(sx, sy, R, 0, TAU); g.fill(); }
      // eclipse: a dark disc slides across, leaving only the corona
      if (this.eclipse > 0.01) {
        g.fillStyle = '#0d0730';
        g.beginPath(); g.arc(sx - (1 - this.eclipse) * R * 2.4, sy, R * 1.01, 0, TAU); g.fill();
      }
      this.drawSwarm(g, sx, sy, R, progress, true);

      // planet drifting past on a long loop
      const py = ((this.scroll * 0.22) % 2600) - 260;
      if (py < H + 100) DS.blit(g, DS.SPR.planet, 108, py, 0, 1.15);

      this.drawStars(g, 1, pulse);
      this.drawStars(g, 2, pulse);

      if (this.eclipse > 0.01) { g.fillStyle = `rgba(8,5,32,${0.32 * this.eclipse})`; g.fillRect(0, 0, W, H); }
      g.drawImage(this.vignette, 0, 0, W, H);
    }

    drawStars(g, li, pulse) {
      const layer = this.stars[li], near = li === 2;
      for (const s of layer) {
        const tw = 0.75 + 0.25 * Math.sin(this.t * 2.2 + s.tw);
        const size = s.s * (1 + pulse * (0.5 + li * 0.35));
        g.globalAlpha = s.a * tw;
        g.fillStyle = s.col;
        if (near) { g.globalAlpha = s.a * tw * 0.55; g.fillRect(s.x - size * 0.25, s.y - size * 2.2, size * 0.5, size * 4.4); }
        else g.fillRect(s.x - size / 2, s.y - size / 2, size, size);
      }
      g.globalAlpha = 1;
    }
  }

  DS.Background = Background;
})();
