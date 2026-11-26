'use strict';
/* In-canvas HUD: score, rhythm multiplier, hull/shield, overdrive, boss bar, visualiser, banners. */
(function () {
  const DS = window.DS, U = DS.U, TAU = U.TAU, W = DS.W, H = DS.H, P = DS.PAL;
  const TL = DS.TIMELINE;

  class HUD {
    constructor(G) { this.G = G; this.b = null; this.beatFlash = 0; this.shown = 0; this.t = 0; }

    banner(title, sub, col, dur) { this.b = { title, sub: sub || '', col: col || P.sun, dur: dur || 2.4, t: 0 }; }

    update(dt) {
      this.t += dt;
      this.beatFlash = Math.max(0, this.beatFlash - dt * 3);
      this.shown += (this.G.score - this.shown) * Math.min(1, dt * 10);
      if (this.b) { this.b.t += dt; if (this.b.t > this.b.dur) this.b = null; }
    }

    font(g, weight, size, spacing) {
      g.font = `${weight} ${size}px ${DS.FONT}`;
      if ('letterSpacing' in g) g.letterSpacing = (spacing || 0) + 'px';
    }

    bar(g, x, y, w, h, frac, c1, c2, back) {
      g.fillStyle = back || 'rgba(18,10,54,0.7)';
      g.beginPath(); g.roundRect(x - 2, y - 2, w + 4, h + 4, (h + 4) / 2); g.fill();
      if (frac <= 0.005) return;
      const gr = g.createLinearGradient(x, 0, x + w, 0);
      gr.addColorStop(0, c1); gr.addColorStop(1, c2);
      g.fillStyle = gr;
      g.beginPath(); g.roundRect(x, y, Math.max(h, w * U.clamp(frac, 0, 1)), h, h / 2); g.fill();
    }

    draw(g) {
      const G = this.G, A = G.audio, p = G.player, dir = G.director;
      const f = U.clamp(A.time / (A.duration || 1), 0, 1);
      g.textBaseline = 'alphabetic';

      // ---- track progress ----
      g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(0, 0, W, 4);
      const pg = g.createLinearGradient(0, 0, W, 0);
      pg.addColorStop(0, P.magenta); pg.addColorStop(1, P.gold);
      g.fillStyle = pg; g.fillRect(0, 0, W * f, 4);
      g.fillStyle = 'rgba(255,247,230,0.55)';
      for (let i = 1; i < TL.length; i++) g.fillRect(W * TL[i].f - 1, 0, 2, 8);
      g.fillStyle = P.sun; g.beginPath(); g.arc(W * f, 2, 5 + A.pulse * 2, 0, TAU); g.fill();

      // ---- score + multiplier ----
      g.textAlign = 'left';
      this.font(g, 800, 10, 2.5); g.fillStyle = 'rgba(207,195,255,0.85)'; g.fillText('SCORE', 18, 30);
      this.font(g, 900, 30, 0.5); g.fillStyle = P.cream;
      g.fillText(Math.round(this.shown / 10) * 10 + '', 18, 60);
      const hot = G.mult >= 4, mc = hot ? P.gold : P.cyan;
      this.font(g, 900, 22 + this.beatFlash * 5, 0); g.fillStyle = mc;
      g.fillText('×' + G.mult.toFixed(2).replace(/\.?0+$/, ''), 48, 92);
      // beat ring: closes in on every beat so "on beat" is readable at a glance
      const bp = A.beatPhase;
      g.strokeStyle = `rgba(255,247,230,${0.25 + 0.5 * (1 - bp)})`; g.lineWidth = 2;
      g.beginPath(); g.arc(30, 84, 7 + 9 * bp, 0, TAU); g.stroke();
      g.fillStyle = this.beatFlash > 0.05 ? P.sun : mc;
      g.beginPath(); g.arc(30, 84, 6 + A.pulse * 2 + this.beatFlash * 3, 0, TAU); g.fill();
      this.bar(g, 18, 102, 110, 4, (G.mult - 1) / 7, P.cyan, P.gold);
      if (this.beatFlash > 0.05) {
        this.font(g, 800, 11, 2); g.fillStyle = `rgba(255,226,122,${this.beatFlash})`;
        g.fillText('ON BEAT', 18, 124);
      }

      // ---- section / time / weapon ----
      g.textAlign = 'right';
      this.font(g, 800, 10, 2.5); g.fillStyle = P.gold; g.fillText(dir.section.name, W - 16, 30);
      this.font(g, 800, 20, 0.5); g.fillStyle = P.cream; g.fillText('-' + U.fmtTime(dir.timeLeft), W - 16, 54);
      this.font(g, 800, 10, 2); g.fillStyle = P.cyan; g.fillText(DS.TIERS[p.tier], W - 16, 74);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = i < p.tier ? P.cyan : 'rgba(53,230,255,0.2)';
        g.beginPath(); g.roundRect(W - 30 - i * 16, 81, 12, 5, 2.5); g.fill();
      }

      // ---- co-op partner ----
      const mate = G.remote;
      if (mate) {
        const blink = 0.6 + 0.4 * Math.sin(this.t * 10);
        g.textAlign = 'right';
        this.font(g, 800, 10, 2);
        g.fillStyle = mate.dead ? `rgba(255,71,87,${blink})` : 'rgba(207,195,255,0.85)';
        g.fillText(mate.dead ? 'PARTNER DOWN' : 'PARTNER', W - 16, 108);
        this.bar(g, W - 106, 115, 90, 5, mate.hull / 100, P.orange, P.sun);
        this.bar(g, W - 106, 126, 90, 4, mate.shield / 100, '#4a6fe0', P.cyan);
      }

      // ---- boss bar ----
      const boss = G.boss;
      if (boss && boss.state !== 'leave' && !boss.done) {
        g.textAlign = 'center';
        this.font(g, 800, 11, 3); g.fillStyle = P.pink; g.fillText(boss.name, W / 2, 30);
        this.bar(g, 190, 38, 340, 8, boss.hpFrac, P.magenta, P.gold);
        for (let i = 0; i < boss.phases; i++) {
          g.fillStyle = i < boss.phase ? P.sun : 'rgba(255,226,122,0.25)';
          g.beginPath(); g.arc(W / 2 - (boss.phases - 1) * 7 + i * 14, 58, 3.2, 0, TAU); g.fill();
        }
      }

      // ---- hull / shield ----
      g.textAlign = 'left';
      const low = p.hull < 30, hb = low ? 0.6 + 0.4 * Math.sin(this.t * 12) : 1;
      this.font(g, 800, 10, 2.5); g.fillStyle = low ? `rgba(255,71,87,${hb})` : 'rgba(207,195,255,0.85)';
      g.fillText('HULL', 18, H - 52);
      this.bar(g, 18, H - 46, 190, 10, p.hull / 100, low ? P.red : P.orange, low ? P.magenta : P.sun);
      this.bar(g, 18, H - 28, 190, 6, p.shield / 100, '#4a6fe0', P.cyan);

      // ---- overdrive + dash ----
      const ready = p.od >= 100 && p.odT <= 0;
      g.textAlign = 'right';
      this.font(g, 800, 10, 2.5);
      g.fillStyle = ready ? (Math.sin(this.t * 10) > 0 ? P.sun : P.cream) : 'rgba(207,195,255,0.85)';
      g.fillText(p.odT > 0 ? 'OVERDRIVE' : ready ? 'OVERDRIVE READY · E' : 'SOLAR OVERDRIVE', W - 16, H - 52);
      this.bar(g, W - 208, H - 46, 190, 10, p.od / 100, P.magenta, P.gold);
      if (ready) { g.strokeStyle = `rgba(255,226,122,${0.5 + 0.5 * Math.sin(this.t * 10)})`; g.lineWidth = 2; g.beginPath(); g.roundRect(W - 211, H - 49, 196, 16, 8); g.stroke(); }
      this.bar(g, W - 208, H - 28, 190, 6, 1 - U.clamp(p.dashCd / 0.85, 0, 1), P.teal, P.cyan);

      // ---- audio visualiser ----
      const n = A.spectrum.length, bw = 6, gap = 2, x0 = W / 2 - (n * (bw + gap)) / 2, base = H - 16;
      for (let i = 0; i < n; i++) {
        const v = A.spectrum[i], h = 2 + v * v * 40;
        g.fillStyle = i < 6 ? 'rgba(255,61,154,0.5)' : i < 20 ? 'rgba(169,139,255,0.45)' : 'rgba(53,230,255,0.45)';
        g.fillRect(x0 + i * (bw + gap), base - h, bw, h);
      }

      // ---- banner ----
      const b = this.b;
      if (b) {
        const a = Math.min(1, b.t / 0.25, (b.dur - b.t) / 0.45), y = H * 0.34, slide = (1 - U.easeOut(Math.min(1, b.t / 0.3))) * 40;
        g.globalAlpha = Math.max(0, a);
        g.fillStyle = 'rgba(8,5,32,0.55)'; g.fillRect(0, y - 52, W, b.sub ? 100 : 76);
        g.fillStyle = b.col; g.fillRect(0, y - 52, W, 2); g.fillRect(0, y + (b.sub ? 46 : 22), W, 2);
        g.textAlign = 'center';
        let size = 44;
        this.font(g, 900, size, 3);
        const tw = g.measureText(b.title).width;
        if (tw > W - 60) { size = Math.floor((size * (W - 60)) / tw); this.font(g, 900, size, 3); }
        g.fillStyle = b.col; g.fillText(b.title, W / 2 + slide, y);
        if (b.sub) { this.font(g, 700, 15, 1.5); g.fillStyle = P.cream; g.fillText(b.sub, W / 2 - slide, y + 30); }
        g.globalAlpha = 1;
      }
      if ('letterSpacing' in g) g.letterSpacing = '0px';
    }
  }

  DS.HUD = HUD;
})();
