'use strict';
/* Dyson Drive — shared constants, palette, timeline and small utilities. */
(function () {
  const DS = (window.DS = window.DS || {});

  // Logical playfield (portrait). The canvas is scaled to fit the window.
  DS.W = 720;
  DS.H = 960;
  DS.LANES = 5;

  DS.TRACK_URL = 'Dyson Sphere – Soundtrack.mp3';
  DS.TRACK_SECONDS = 380.096; // length of the bundled soundtrack the timeline was scored against
  DS.TRACK_BPM = 145;
  DS.FONT = '"Avenir Next","Nunito","Segoe UI",system-ui,-apple-system,sans-serif';

  // Deep-space indigo / purple against solar gold, electric cyan and neon magenta.
  DS.PAL = {
    space0: '#080520', space1: '#120a36', space2: '#22104e', space3: '#3a1a72',
    violet: '#6b3fd1', violetD: '#4a2a9c', lilac: '#a98bff',
    magenta: '#ff3d9a', magentaD: '#c2187a', pink: '#ff7ac3',
    cyan: '#35e6ff', teal: '#1fc7c7', tealD: '#128a96',
    gold: '#ffc531', goldD: '#e09a1a', sun: '#ffe27a', sunCore: '#fff3c4',
    orange: '#ff8a1f', orangeD: '#e0661a', red: '#ff4757',
    cream: '#fff7e6', creamD: '#d9c7e8', mint: '#5dffc3',
  };

  DS.DIFFICULTY = {
    easy: { label: 'Cadet', dmg: 0.6, bullets: 0.8, speed: 0.9 },
    normal: { label: 'Pilot', dmg: 1.0, bullets: 1.0, speed: 1.0 },
    hard: { label: 'Sundiver', dmg: 1.35, bullets: 1.25, speed: 1.12 },
  };

  DS.TIERS = ['', 'TWIN LASER', 'SPREAD PLASMA', 'HOMING MISSILES', 'WINGMAN DRONES'];

  /*
   * Choreography. Section starts are written in seconds on the bundled soundtrack
   * (6:20, 145 BPM) and stored as fractions of its length, so any other track that is
   * loaded gets the same arc stretched to fit. The landmarks in the music:
   *   0:08 beat enters · 0:48 lift · 1:39 ambient breakdown · 2:05 slow build ·
   *   2:51 the big drop · 5:08 valley · 5:36 final lift · 6:04 last hit, then fade.
   */
  const at = (secs) => secs / DS.TRACK_SECONDS;
  DS.TIMELINE = [
    { id: 'launch', f: at(0), kind: 'intro', name: 'LAUNCH WINDOW', sub: 'WASD to fly · Space to dash · E for Overdrive' },
    { id: 'act1', f: at(8.0), kind: 'waves', name: 'FIRST LIGHT', sub: 'Mercury orbit · the swarm is waking up',
      every: 2, budget: 12, caps: { interceptor: 3 },
      pool: { chain: 3, vee: 2, cross: [2, 0.3], interceptors: [3, 0.25] } },
    { id: 'act2', f: at(48.0), kind: 'waves', name: 'SWARM ASSEMBLY', sub: 'Aegis cruisers and railguns online',
      every: 2, budget: 20, caps: { interceptor: 4, weaver: 2, cruiser: 1, turret: 2 },
      pool: { chain: 3, cross: 2, rain: 2, interceptors: 3, weavers: 3, seekers: 2, cruiser: [3, 0.1], turrets: [3, 0.25] } },
    { id: 'eclipse', f: at(99.3), kind: 'calm', name: 'ECLIPSE', sub: 'The calm before the storm' },
    { id: 'gather', f: at(125.0), kind: 'waves', name: 'GATHERING STORM', sub: 'Something is charging in the dark',
      every: 2, budget: 11, caps: { weaver: 2, turret: 2 },
      pool: { seekers: 3, weavers: 2, turrets: 2, rain: 2, vee: 1 } },
    { id: 'warden', f: at(169.6), kind: 'midboss', name: 'HELIOS WARDEN', sub: 'Shatter the mirror ring' },
    { id: 'act3', f: at(216.0), kind: 'waves', name: 'ESCALATION', sub: 'Everything they have',
      every: 1, budget: 30, caps: { interceptor: 6, weaver: 4, cruiser: 2, turret: 3 },
      pool: { chain: 3, cross: 3, rain: 3, interceptors: 4, weavers: 3, seekers: 3, cruiser: 3, turrets: 3 } },
    { id: 'warning', f: at(256.0), kind: 'prelude', name: 'WARNING', sub: 'Megastructure signature detected' },
    // The finale has three beats of its own: the fight, a lull while the reactor charges
    // through the valley, and the supernova phase on the final lift.
    { id: 'boss', f: at(262.0), kind: 'boss', name: 'DYSON DREADNOUGHT', sub: 'Break the collectors, then the core',
      lull: at(308.5), climax: at(336.3), end: at(364.0) },
  ];

  const TAU = Math.PI * 2;
  DS.U = {
    TAU,
    clamp: (v, a, b) => (v < a ? a : v > b ? b : v),
    lerp: (a, b, t) => a + (b - a) * t,
    rand: (a, b) => a + Math.random() * (b - a),
    randi: (a, b) => Math.floor(a + Math.random() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(Math.random() * arr.length)],
    // Shortest signed angular difference b - a.
    angDiff(a, b) {
      let d = (b - a) % TAU;
      if (d > Math.PI) d -= TAU;
      if (d < -Math.PI) d += TAU;
      return d;
    },
    easeOut: (t) => 1 - (1 - t) * (1 - t),
    fmtTime(s) {
      s = Math.max(0, Math.floor(s));
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    },
    laneX: (i) => (DS.W / DS.LANES) * (i + 0.5),
  };

  // Draw a pre-rendered sprite centred at (x, y) in logical pixels.
  DS.blit = function (g, img, x, y, rot, sx, sy) {
    if (sx === undefined) sx = 1;
    if (sy === undefined) sy = sx;
    const w = img.lw * sx, h = img.lh * sy;
    if (!rot) { g.drawImage(img, x - w / 2, y - h / 2, w, h); return; }
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.drawImage(img, -w / 2, -h / 2, w, h);
    g.restore();
  };
})();
