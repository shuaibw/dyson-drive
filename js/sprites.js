'use strict';
/*
 * Procedural sprite atlas. Everything is drawn once onto offscreen canvases in a flat,
 * two-tone vector style (lit left half, shaded right half, rounded corners, no outlines)
 * so there are no external assets to load or break.
 */
(function () {
  const DS = window.DS, P = DS.PAL, TAU = Math.PI * 2;
  const SS = 2; // supersampling so sprites stay crisp when the canvas is scaled up

  function mk(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * SS); c.height = Math.ceil(h * SS);
    const g = c.getContext('2d');
    g.scale(SS, SS); g.translate(w / 2, h / 2);
    g.lineJoin = 'round'; g.lineCap = 'round';
    draw(g, w, h);
    c.lw = w; c.lh = h;
    return c;
  }

  function poly(g, pts) {
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.closePath();
  }

  // Mirror a right-hand outline (listed top → bottom) into a full symmetric polygon.
  function sym(pts) {
    const out = pts.slice();
    for (let i = pts.length - 2; i >= 0; i -= 2) if (pts[i] !== 0) out.push(-pts[i], pts[i + 1]);
    return out;
  }

  // Fill a path in `light`, then repaint everything right of `split` in `dark`.
  function tone(g, path, light, dark, split, round) {
    round = round === undefined ? 2.5 : round;
    const paint = (col) => {
      path(); g.fillStyle = col; g.fill();
      if (round) { g.strokeStyle = col; g.lineWidth = round; g.stroke(); }
    };
    paint(light);
    g.save();
    g.beginPath(); g.rect(split || 0, -999, 999, 1998); g.clip();
    paint(dark);
    g.restore();
  }

  const circ = (g, x, y, r, col) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = col; g.fill(); };
  const rrect = (g, x, y, w, h, r, col) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = col; g.fill(); };

  function soft(g, x, y, r, rgb, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function hexPts(r, flat) {
    const p = [];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + (flat ? 0 : TAU / 12); p.push(Math.cos(a) * r, Math.sin(a) * r); }
    return p;
  }

  // A hexagonal Dyson-swarm mirror cell: gold frame, cyan reflective face, glint stripes.
  function mirrorCell(g, x, y, r) {
    g.save(); g.translate(x, y);
    tone(g, () => poly(g, hexPts(r, true)), P.gold, P.goldD, 0, 2);
    const gr = g.createLinearGradient(-r, -r, r, r);
    gr.addColorStop(0, '#d9fbff'); gr.addColorStop(0.45, P.cyan); gr.addColorStop(1, '#1689c9');
    poly(g, hexPts(r * 0.74, true)); g.fillStyle = gr; g.fill();
    g.save(); g.clip();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.rotate(-0.6); g.fillRect(-r, -r * 0.5, r * 2, r * 0.16); g.fillRect(-r, -r * 0.2, r * 2, r * 0.07);
    g.restore(); g.restore();
  }

  // White silhouette used for the one-frame hit flash.
  function whiten(img) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    c.lw = img.lw; c.lh = img.lh;
    return c;
  }

  DS.buildSprites = function () {
    const S = (DS.SPR = { glow: {} });

    // ---- additive glow blobs ----
    const glows = { cyan: '53,230,255', magenta: '255,61,154', gold: '255,197,49', orange: '255,138,31', white: '255,247,230', violet: '150,90,255', red: '255,71,87', pink: '255,122,195', mint: '93,255,195' };
    for (const k in glows) {
      S.glow[k] = mk(64, 64, (g) => {
        const c = glows[k], gr = g.createRadialGradient(0, 0, 0, 0, 0, 32);
        gr.addColorStop(0, `rgba(${c},1)`); gr.addColorStop(0.22, `rgba(${c},0.6)`);
        gr.addColorStop(0.55, `rgba(${c},0.15)`); gr.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = gr; g.fillRect(-32, -32, 64, 64);
      });
    }

    // ---- player starfighters (nose up): magenta for player one, cyan for the co-op partner ----
    const fighter = (wing, wingD, fin, finD) => mk(72, 84, (g) => {
      // swept wings
      tone(g, () => poly(g, sym([0, -8, 31, 16, 32, 27, 14, 22, 0, 26])), wing, wingD);
      // tail fins
      tone(g, () => poly(g, sym([0, 12, 13, 30, 12, 37, 0, 32])), fin, finD);
      // wing cannons
      for (const s of [-1, 1]) {
        rrect(g, s * 23 - 3, 2, 6, 22, 3, s < 0 ? P.gold : P.goldD);
        rrect(g, s * 23 - 1.5, -2, 3, 8, 1.5, P.cream);
      }
      // fuselage
      tone(g, () => poly(g, sym([0, -38, 6, -24, 9, 4, 7, 28, 0, 33])), P.cream, P.creamD);
      // nose stripe
      rrect(g, -1.5, -34, 3, 12, 1.5, wing);
      // cockpit
      const gr = g.createLinearGradient(0, -20, 0, 2);
      gr.addColorStop(0, '#d9fbff'); gr.addColorStop(0.5, P.cyan); gr.addColorStop(1, '#1689c9');
      g.beginPath(); g.ellipse(0, -9, 4.2, 10, 0, 0, TAU); g.fillStyle = gr; g.fill();
      g.beginPath(); g.ellipse(-1.4, -13, 1.2, 3.4, 0, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.8)'; g.fill();
      // engines
      rrect(g, -8, 27, 6, 8, 2, '#2a1766'); rrect(g, 2, 27, 6, 8, 2, '#1d0f4d');
      rrect(g, -7, 32, 4, 3, 1, P.cyan); rrect(g, 3, 32, 4, 3, 1, P.cyan);
    });
    S.player = fighter(P.magenta, P.magentaD, P.violet, P.violetD);
    S.player2 = fighter(P.teal, P.tealD, P.gold, P.goldD);

    S.wingman = mk(30, 32, (g) => {
      tone(g, () => poly(g, sym([0, -4, 12, 8, 11, 13, 0, 9])), P.cyan, P.teal);
      tone(g, () => poly(g, sym([0, -13, 4, -4, 4, 10, 0, 13])), P.cream, P.creamD, 0, 2);
      circ(g, 0, -2, 2.4, P.magenta);
    });

    // ---- enemies (nose down) ----
    S.swarmer = mk(40, 40, (g) => {
      tone(g, () => poly(g, sym([0, 17, 7, 4, 16, -8, 14, -15, 6, -10, 0, -13])), P.magenta, P.magentaD);
      tone(g, () => poly(g, sym([0, 10, 4, 2, 0, -6])), P.pink, P.magenta, 0, 1.5);
      circ(g, 0, 2, 4.2, '#1d0f4d'); circ(g, 0, 2, 2.8, P.cyan); circ(g, -0.9, 1.1, 0.9, '#fff');
    });

    S.interceptor = mk(58, 66, (g) => {
      tone(g, () => poly(g, sym([0, 30, 6, 10, 23, -4, 26, -26, 16, -17, 9, -24, 0, -19])), '#ffa23a', P.orangeD);
      tone(g, () => poly(g, sym([0, 22, 5, 6, 8, -12, 0, -14])), P.sun, P.gold, 0, 1.5);
      for (const s of [-1, 1]) { rrect(g, s * 21 - 2.5, -30, 5, 12, 2, '#2a1766'); rrect(g, s * 21 - 1.5, -31, 3, 3, 1, P.magenta); }
      poly(g, [0, 12, 4, 0, 0, -8, -4, 0]); g.fillStyle = '#1d0f4d'; g.fill();
      rrect(g, -1, -5, 2, 13, 1, P.cyan);
    });

    S.weaver = mk(84, 52, (g) => {
      // twin mirror cells on a central hub
      rrect(g, -26, -3, 52, 6, 3, P.violetD);
      mirrorCell(g, -24, 0, 17); mirrorCell(g, 24, 0, 17);
      tone(g, () => poly(g, sym([0, 20, 8, 8, 8, -10, 0, -18])), P.violet, P.violetD);
      circ(g, 0, 2, 4.5, '#1d0f4d'); circ(g, 0, 2, 3, P.pink); circ(g, -1, 1, 1, '#fff');
    });

    S.seeker = mk(48, 48, (g) => {
      const spikes = [];
      for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, r = i % 2 ? 11 : 21; spikes.push(Math.cos(a) * r, Math.sin(a) * r); }
      tone(g, () => poly(g, spikes), P.orange, P.orangeD, 0, 2);
      circ(g, 0, 0, 10, P.red); circ(g, 0, 0, 6.5, P.sun); circ(g, -1.5, -1.5, 2.2, '#fff');
    });

    S.cruiser = mk(112, 112, (g) => {
      const oct = [];
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + TAU / 16; oct.push(Math.cos(a) * 46, Math.sin(a) * 46); }
      // engine blocks
      for (const x of [-26, -9, 9, 26]) { rrect(g, x - 5, -52, 10, 14, 3, '#2a1766'); rrect(g, x - 3, -52, 6, 4, 2, P.orange); }
      tone(g, () => poly(g, oct), P.violet, P.violetD, 0, 4);
      // armour plating
      tone(g, () => poly(g, sym([0, 44, 20, 36, 30, 8, 12, -4, 0, -2])), P.lilac, '#7c5fe0', 0, 2);
      for (const s of [-1, 1]) { rrect(g, s * 33 - 4, -22, 8, 22, 3, s < 0 ? '#8468ea' : '#5a3fc0'); circ(g, s * 33, -28, 2.4, P.pink); circ(g, s * 24, 30, 2, P.cyan); }
      // reactor
      circ(g, 0, 6, 17, '#1d0f4d'); circ(g, 0, 6, 13, P.orange); circ(g, 0, 6, 9.5, P.gold); circ(g, 0, 6, 5.5, P.sunCore);
    });

    S.turret = mk(64, 84, (g) => {
      // barrel
      rrect(g, -6, 0, 12, 38, 3, '#1d0f4d'); rrect(g, -6, 0, 6, 38, 3, '#2a1766');
      rrect(g, -8, 30, 16, 8, 3, P.magentaD); rrect(g, -3, 34, 6, 6, 2, P.pink);
      rrect(g, -9, 8, 18, 4, 2, P.gold); rrect(g, -9, 18, 18, 4, 2, P.gold);
      // housing
      tone(g, () => poly(g, sym([0, 10, 22, 4, 28, -18, 18, -34, 0, -38])), P.teal, P.tealD, 0, 3);
      tone(g, () => poly(g, sym([0, 2, 12, -4, 14, -20, 0, -26])), '#7df3f0', P.teal, 0, 2);
      circ(g, 0, -12, 6.5, '#1d0f4d'); circ(g, 0, -12, 4.2, P.magenta); circ(g, -1.2, -13.2, 1.3, '#fff');
    });

    // ---- mid-boss: Helios Warden ----
    S.wardenCore = mk(160, 160, (g) => {
      for (let i = 0; i < 12; i++) {
        g.save(); g.rotate((i / 12) * TAU);
        tone(g, () => poly(g, [-9, -74, 9, -74, 13, -56, -13, -56]), i % 2 ? P.gold : P.orange, i % 2 ? P.goldD : P.orangeD, 0, 2);
        g.restore();
      }
      tone(g, () => { g.beginPath(); g.arc(0, 0, 56, 0, TAU); }, P.violet, P.violetD, 0, 0);
      tone(g, () => { g.beginPath(); g.arc(0, 0, 42, 0, TAU); }, '#2f1a78', '#22125c', 0, 0);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; circ(g, Math.cos(a) * 49, Math.sin(a) * 49, 2.4, i % 2 ? P.cyan : P.pink); }
      circ(g, 0, 0, 30, P.magentaD); circ(g, 0, 0, 24, P.magenta); circ(g, 0, 0, 15, P.sun); circ(g, 0, 0, 8, '#fff');
      g.beginPath(); g.ellipse(-12, -14, 10, 5, -0.7, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.28)'; g.fill();
    });

    S.wardenMirror = mk(68, 68, (g) => {
      mirrorCell(g, 0, 0, 28);
      circ(g, 0, 0, 6, '#1d0f4d'); circ(g, 0, 0, 4, P.magenta);
    });

    // ---- final boss: Dyson Dreadnought ----
    S.dreadHull = mk(580, 250, (g) => {
      // engine banks
      for (const x of [-78, -46, -14, 14, 46, 78]) { rrect(g, x - 11, -118, 22, 30, 5, '#1b0e47'); rrect(g, x - 7, -118, 14, 8, 3, P.orange); }
      // wings (left lit, right shaded)
      const wing = [96, -58, 252, -34, 280, 0, 266, 44, 186, 36, 152, 66, 96, 56];
      for (const s of [-1, 1]) {
        const pts = wing.map((v, i) => (i % 2 ? v : v * s));
        poly(g, pts); g.fillStyle = s < 0 ? '#3d2794' : '#2a1968'; g.fill(); g.strokeStyle = g.fillStyle; g.lineWidth = 5; g.stroke();
        // gold leading edge + collector ribs
        g.beginPath(); g.moveTo(s * 100, 54); g.lineTo(s * 152, 64); g.lineTo(s * 186, 35); g.lineTo(s * 264, 43);
        g.strokeStyle = s < 0 ? P.gold : P.goldD; g.lineWidth = 4; g.stroke();
        for (let i = 0; i < 5; i++) rrect(g, s * (120 + i * 28) - 2, -38 + i * 5, 4, 62 - i * 5, 2, s < 0 ? '#5437b8' : '#3b2590');
        for (let i = 0; i < 7; i++) circ(g, s * (112 + i * 22), -44 + i * 3.4, 1.8, i % 2 ? P.cyan : P.pink);
        // hard points
        circ(g, s * 125, 55, 24, '#1b0e47'); circ(g, s * 215, 20, 30, '#1b0e47');
      }
      // central body
      tone(g, () => poly(g, sym([0, -104, 74, -98, 114, -60, 124, 12, 84, 74, 42, 106, 0, 112])), P.violet, P.violetD, 0, 6);
      tone(g, () => poly(g, sym([0, -92, 52, -86, 70, -48, 40, -22, 0, -18])), P.lilac, '#7c5fe0', 0, 3);
      for (const s of [-1, 1]) {
        tone(g, () => poly(g, [s * 78, -40, s * 108, -30, s * 112, 8, s * 84, 30]), s < 0 ? '#8468ea' : '#5a3fc0', s < 0 ? '#8468ea' : '#5a3fc0', 0, 3);
        for (let i = 0; i < 4; i++) rrect(g, s * (22 + i * 11) - 3, -74, 6, 10, 2, i % 2 ? P.cyan : P.sun);
      }
      rrect(g, -3, -80, 6, 44, 3, P.gold);
      // core socket
      circ(g, 0, 40, 62, P.gold); circ(g, 0, 40, 56, '#1b0e47');
      g.beginPath(); g.arc(0, 40, 59, Math.PI / 2, Math.PI * 1.5, true); g.strokeStyle = P.goldD; g.lineWidth = 6; g.stroke();
    });

    S.dreadCore = mk(116, 116, (g) => {
      for (let i = 0; i < 8; i++) {
        g.save(); g.rotate((i / 8) * TAU);
        poly(g, [-7, -52, 7, -52, 10, -40, -10, -40]); g.fillStyle = i % 2 ? P.magenta : P.pink; g.fill();
        g.restore();
      }
      circ(g, 0, 0, 42, P.orangeD); circ(g, 0, 0, 36, P.orange); circ(g, 0, 0, 28, P.gold); circ(g, 0, 0, 19, P.sun); circ(g, 0, 0, 10, '#fff');
      g.beginPath(); g.ellipse(-14, -16, 12, 6, -0.7, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fill();
    });

    S.dreadTurret = mk(72, 100, (g) => {
      rrect(g, -8, 0, 16, 46, 4, '#1b0e47'); rrect(g, -8, 0, 8, 46, 4, '#2a1766');
      rrect(g, -11, 36, 22, 10, 4, P.magentaD); rrect(g, -4, 41, 8, 7, 3, P.pink);
      rrect(g, -11, 10, 22, 5, 2, P.gold); rrect(g, -11, 22, 22, 5, 2, P.gold);
      tone(g, () => { g.beginPath(); g.arc(0, -8, 27, 0, TAU); }, P.magenta, P.magentaD, 0, 0);
      tone(g, () => { g.beginPath(); g.arc(0, -8, 18, 0, TAU); }, '#3d2794', '#2a1968', 0, 0);
      circ(g, 0, -8, 9, P.cyan); circ(g, -2, -10, 3, '#fff');
    });

    S.dreadPanel = mk(120, 84, (g) => {
      rrect(g, -6, -30, 12, 60, 4, '#3d2794');
      mirrorCell(g, -34, -6, 22); mirrorCell(g, 34, -6, 22); mirrorCell(g, 0, 16, 22);
      circ(g, 0, -12, 7, '#1b0e47'); circ(g, 0, -12, 4.5, P.pink);
    });

    // ---- projectiles ----
    S.pLaser = mk(14, 34, (g) => {
      soft(g, 0, 0, 14, '53,230,255', 0.55);
      rrect(g, -3, -14, 6, 28, 3, P.cyan); rrect(g, -1.3, -12, 2.6, 24, 1.3, '#fff');
    });
    S.pPlasma = mk(22, 22, (g) => {
      soft(g, 0, 0, 11, '255,197,49', 0.7);
      circ(g, 0, 0, 6, P.orange); circ(g, 0, 0, 4.4, P.gold); circ(g, -0.8, -0.8, 2.2, '#fff');
    });
    S.pMissile = mk(14, 26, (g) => {
      tone(g, () => poly(g, sym([0, -11, 3.5, -5, 3.5, 7, 6, 11, 0, 9])), P.cream, P.creamD, 0, 1);
      poly(g, [0, -11, 3, -6, -3, -6]); g.fillStyle = P.magenta; g.fill();
    });
    const orb = (r, c1, c2) => mk(r * 2 + 8, r * 2 + 8, (g) => {
      circ(g, 0, 0, r + 2, 'rgba(18,10,54,0.85)'); circ(g, 0, 0, r, c1); circ(g, 0, 0, r * 0.68, c2); circ(g, 0, 0, r * 0.36, '#fff');
    });
    S.eOrb = orb(7, P.magenta, P.pink);
    S.eBig = orb(13, P.violet, P.magenta);
    S.eNeedle = mk(16, 30, (g) => {
      poly(g, [0, -14, 6, 0, 0, 14, -6, 0]); g.fillStyle = 'rgba(18,10,54,0.85)'; g.fill();
      poly(g, [0, -11.5, 4, 0, 0, 11.5, -4, 0]); g.fillStyle = P.red; g.fill();
      poly(g, [0, -8, 2, 0, 0, 8, -2, 0]); g.fillStyle = '#ffd6e0'; g.fill();
    });

    // ---- pickups ----
    S.core = mk(26, 26, (g) => {
      soft(g, 0, 0, 13, '255,197,49', 0.75);
      tone(g, () => poly(g, [0, -8, 7, 0, 0, 8, -7, 0]), P.sun, P.gold, 0, 1.5);
      poly(g, [0, -4, 3, 0, 0, 4, -3, 0]); g.fillStyle = '#fff'; g.fill();
    });
    const badge = (c1, c2, rgb, glyph) => mk(46, 46, (g) => {
      soft(g, 0, 0, 23, rgb, 0.6);
      tone(g, () => poly(g, hexPts(16, false)), c1, c2, 0, 3);
      poly(g, hexPts(11.5, false)); g.fillStyle = '#1b0e47'; g.fill();
      glyph(g);
    });
    S.pickWeapon = badge(P.cyan, P.teal, '53,230,255', (g) => {
      g.strokeStyle = P.cyan; g.lineWidth = 3;
      for (const y of [3, -3]) { g.beginPath(); g.moveTo(-5.5, y + 2.5); g.lineTo(0, y - 3); g.lineTo(5.5, y + 2.5); g.stroke(); }
    });
    S.pickShield = badge('#7aa8ff', '#4a6fe0', '122,168,255', (g) => {
      poly(g, [0, -7, 6.5, -4, 5.5, 3, 0, 8, -5.5, 3, -6.5, -4]); g.fillStyle = '#9cc0ff'; g.fill();
      poly(g, [0, -4, 3.5, -2.2, 3, 2, 0, 4.6, -3, 2, -3.5, -2.2]); g.fillStyle = '#1b0e47'; g.fill();
    });
    S.pickRepair = badge(P.mint, '#28c98f', '93,255,195', (g) => {
      rrect(g, -2.2, -7, 4.4, 14, 1.5, P.mint); rrect(g, -7, -2.2, 14, 4.4, 1.5, P.mint);
    });

    // ---- distant scenery ----
    S.planet = mk(170, 170, (g) => {
      soft(g, 0, 0, 85, '150,90,255', 0.25);
      tone(g, () => { g.beginPath(); g.arc(0, 0, 62, 0, TAU); }, '#6a5a9c', '#3f3170', 8, 0);
      g.save(); g.beginPath(); g.arc(0, 0, 62, 0, TAU); g.clip();
      for (const [x, y, r] of [[-28, -20, 13], [10, -36, 7], [-12, 22, 10], [26, 10, 15], [-40, 14, 6], [6, 44, 8]]) {
        circ(g, x, y, r, 'rgba(40,26,84,0.55)'); circ(g, x - 1.5, y - 1.5, r * 0.72, 'rgba(130,112,180,0.35)');
      }
      // mining scars glowing on the surface — Mercury being taken apart
      g.strokeStyle = P.orange; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-50, -4); g.lineTo(-22, 4); g.lineTo(-8, -6); g.stroke();
      for (const [x, y] of [[-22, 4], [14, 28], [34, -18], [-36, 32]]) circ(g, x, y, 1.8, P.sun);
      g.restore();
    });

    // hit-flash silhouettes
    for (const k of ['swarmer', 'interceptor', 'weaver', 'seeker', 'cruiser', 'turret', 'wardenCore', 'wardenMirror', 'dreadCore', 'dreadTurret', 'dreadPanel', 'player', 'player2']) S[k + '_w'] = whiten(S[k]);
  };
})();
