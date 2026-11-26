'use strict';
/* Game shell: state machine, input, world update, rendering and menu wiring. */
(function () {
  const DS = window.DS, U = DS.U, W = DS.W, H = DS.H;
  const $ = (id) => document.getElementById(id);
  const canvas = $('game'), ctx = canvas.getContext('2d');
  const params = new URLSearchParams(location.search);
  const DEBUG = params.has('debug');
  const NOPAUSE = params.has('nopause'); // testing: don't auto-pause when the window loses focus
  const CORE_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

  DS.buildSprites();

  // =====================================================================
  // Game object — owns the world and exposes the API the entities call into
  // =====================================================================
  const freshStats = () => ({ kills: 0, beatKills: 0, maxMult: 1, hitsTaken: 0, shots: 0, hits: 0, cores: 0 });
  const BLAST = { cyan: { glow: 'cyan', spark: 'cyan', debris: '#35e6ff' }, final: { ring: 'gold' } };

  const G = {
    state: 'menu', // menu | playing | paused | over | win
    audio: new DS.AudioEngine(),
    fx: new DS.FX(),
    bg: new DS.Background(),
    diff: DS.DIFFICULTY.normal, diffKey: 'normal',
    enemies: [], eb: [], pb: [], pickups: [], hazards: [], targets: [], boss: null,
    score: 0, mult: 1, multT: 0, dmgMul: 1, canFire: true, magnet: false, lull: false, god: false,
    simDt: 0, deadT: 0, winT: 0, coreChain: 0, coreT: 0, winKilled: false, continues: 0,
    stats: freshStats(),
    // co-op: `net` is the live connection, `remote` the partner's ship, `nid` numbers world objects
    net: null, remote: null, nid: 0,

    get isGuest() { return !!this.net && this.net.role === 'guest'; },
    get isHost() { return !!this.net && this.net.role === 'host'; },
    get ships() { return this.remote ? [this.player, this.remote] : [this.player]; },
    // Nearest living ship to a point — what enemies aim at and cores fly toward.
    target(x, y) {
      const a = this.player, b = this.remote;
      if (!b || b.dead) return a;
      if (a.dead) return b;
      return (a.x - x) ** 2 + (a.y - y) ** 2 <= (b.x - x) ** 2 + (b.y - y) ** 2 ? a : b;
    },
    needWeapon() { return this.ships.some((q) => q.tier < 4); },
    // Host → guest event (ignored in single player). Everything the guest must replay goes here.
    emit(e) { if (this.net && this.net.role === 'host' && this.remote) this.net.out.push(e); },
    bulletGone(b) { if (this.net) this.net.gone.push(b.id); },

    // ---------- spawning ----------
    spawn(type, x, y, o) { const e = new DS.Enemy(this, type, x, y, o); e.id = ++this.nid; this.enemies.push(e); return e; },
    pShot(x, y, vx, vy, dmg, kind) { this.pb.push({ x, y, vx, vy, dmg, kind, r: kind === 2 ? 7 : 5, life: 0 }); this.stats.shots++; },
    fireE(x, y, ang, spd, kind) {
      if (this.eb.length >= 650) return;
      const k = DS.E_KIND[kind];
      spd *= this.diff.speed;
      const b = { id: ++this.nid, x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, kind, r: k.r, dmg: k.dmg, dead: false };
      this.eb.push(b);
      this.emit(['b', b.id, Math.round(x), Math.round(y), Math.round(b.vx * 10) / 10, Math.round(b.vy * 10) / 10, DS.E_LIST.indexOf(kind), Math.round(this.audio.time * 1000) / 1000]);
    },
    ringE(x, y, n, spd, off, kind) { for (let i = 0; i < n; i++) this.fireE(x, y, off + (i / n) * U.TAU, spd, kind); this.audio.sfx('ering', x); },
    aimE(x, y, n, spread, spd, kind) {
      const p = this.target(x, y), a = Math.atan2(p.y - y, p.x - x);
      for (let i = 0; i < n; i++) this.fireE(x, y, a + (i - (n - 1) / 2) * spread, spd, kind);
      this.audio.sfx('eshot', x);
    },
    spawnBeam(x, y, ang, w, dur, dmg) { this.hazards.push(new DS.Beam(x, y, ang, w, dur, dmg)); this.audio.sfx('rail', x); this.fx.shake(0.28); },
    addBeam(x, y, ang, w, dur, dmg) {
      this.spawnBeam(x, y, ang, w, dur, dmg);
      this.emit(['r', Math.round(x), Math.round(y), Math.round(ang * 1000) / 1000, w, dur, dmg]);
    },
    addFlare(lane, warnBeats) {
      const x = U.laneX(lane), w = W / DS.LANES - 8, warn = Math.round(warnBeats * this.audio.period * 1000) / 1000;
      this.hazards.push(new DS.Flare(x, w, warn, 0.55));
      this.emit(['f', x, w, warn, 0.55, Math.round(this.audio.time * 1000) / 1000]);
    },
    addPickup(type, x, y, vx, vy) { const k = new DS.Pickup(type, x, y, vx, vy); k.id = ++this.nid; this.pickups.push(k); },
    dropCores(x, y, n) {
      for (let i = 0; i < n; i++) { const a = U.rand(0, U.TAU), s = U.rand(60, 240); this.addPickup('core', x, y, Math.cos(a) * s, Math.sin(a) * s - 60); }
    },
    dropBonus(x, y) { if (Math.random() < 0.4) this.addPickup(this.ships.some((q) => q.hull < 60) ? 'repair' : 'shield', x, y); },
    banner(a, b, c, d) { this.hud.banner(a, b, c, d); this.emit(['n', a, b, c, d]); },

    // Effects that both co-op screens must show: an explosion, screen "juice", a sound cue.
    boom(x, y, size, key, sfx, local) {
      this.fx.explode(x, y, size, BLAST[key]);
      if (key === 'final') for (let i = 0; i < 5; i++) this.fx.ring(x, y, 30, 380 + i * 130, 0.6 + i * 0.14, i % 2 ? 'magenta' : 'gold', 8);
      this.audio.sfx(sfx, x);
      if (!local) this.emit(['q', Math.round(x), Math.round(y), Math.round(size), key || 0, sfx]);
    },
    juice(shake, chroma, stop, flash, col, local) {
      const fx = this.fx;
      if (shake) fx.shake(shake);
      if (chroma) fx.chroma = chroma;
      if (stop) fx.stop(stop);
      if (flash) { fx.flash = flash; fx.flashCol = col || '255,247,230'; }
      if (!local) this.emit(['z', shake || 0, chroma || 0, stop || 0, flash || 0, col || 0]);
    },
    cue(name, x, local) { this.audio.sfx(name, x); if (!local) this.emit(['a', name, x === undefined ? -1 : Math.round(x)]); },

    // ---------- scoring ----------
    onKill(x, y, base) {
      const on = this.audio.onBeat(), S = this.stats;
      S.kills++;
      // Rhythm multiplier: kills that land on a beat peak climb four times faster.
      this.mult = Math.min(8, this.mult + (on ? 0.25 : 0.06));
      this.multT = 2.5;
      if (on) S.beatKills++;
      S.maxMult = Math.max(S.maxMult, this.mult);
      const pts = Math.round((base * this.mult * (on ? 1.5 : 1)) / 10) * 10;
      this.score += pts;
      this.killText(x, y, pts, on, base >= 300);
      this.emit(['t', Math.round(x), Math.round(y), pts, on ? 1 : 0, base >= 300 ? 1 : 0]);
    },
    killText(x, y, pts, on, big) {
      if (on) this.hud.beatFlash = 1;
      if (big || on) this.fx.text(x, y - 12, (on ? '♪ ' : '') + pts, on ? '#ffe27a' : '#fff7e6', on ? 17 : 13);
    },
    // Called when the local ship is hit; a guest passes it on so the shared multiplier drops.
    onPlayerHit() {
      if (this.isGuest) { this.net.ev.push(['h']); return; }
      this.mult = Math.max(1, this.mult * 0.5); this.stats.hitsTaken++;
    },
    onPlayerDead(p) {
      const fx = this.fx;
      fx.explode(p.x, p.y, 70, { glow: 'cyan', spark: 'cyan', debris: p.idx ? '#1fc7c7' : '#ff3d9a' });
      fx.shake(1); fx.stop(0.25); fx.chroma = 12;
      this.audio.setLoop(false);
      this.audio.sfx('hugeboom', p.x);
      if (this.net) { this.hud.banner('SHIP DOWN', 'Your partner must fly to you to revive it', '#ff4757', 2.4); return; }
      this.audio.fadeTo(0.2, 1.4);
      this.deadT = 1.9;
    },
    onBossDown(boss) {
      if (!boss.escaped) {
        const pts = Math.round((boss.reward * this.mult) / 10) * 10;
        this.score += pts; this.stats.kills++;
        this.fx.text(boss.x, boss.y, '+' + pts, '#ffe27a', 30, 2);
        this.dropCores(boss.x, boss.y, 18);
      }
      if (boss instanceof DS.Dreadnought) return this.win(!boss.escaped);
      this.addPickup(this.needWeapon() ? 'weapon' : 'repair', boss.x - 40, boss.y);
      this.addPickup('shield', boss.x + 40, boss.y);
      this.banner('WARDEN DOWN', 'The swarm is exposed', '#ffc531', 2);
    },
    // A ship touched a pickup. Score is shared; the pickup's effect belongs to whoever grabbed it.
    collect(pk, p) {
      if (pk.type === 'core') { this.score += Math.round(2.5 * this.mult) * 10; this.stats.cores++; }
      else if (pk.type === 'weapon' && p.tier >= 4) this.score += 2000;
      if (p.remote) { this.emit(['p', DS.PICK_LIST.indexOf(pk.type), Math.round(pk.x), Math.round(pk.y)]); return; }
      this.applyPickup(pk.type, pk.x, pk.y);
    },
    applyPickup(type, x, y) {
      const p = this.player, A = this.audio;
      if (type === 'core') {
        if (p.odT <= 0 && p.od < 100) {
          p.od = Math.min(100, p.od + 3.2);
          if (p.od >= 100) { A.sfx('ready'); this.fx.text(p.x, p.y - 50, 'OVERDRIVE READY', '#ffe27a', 16, 1.2); this.fx.ring(p.x, p.y, 20, 120, 0.4, 'gold', 4); }
        }
        // cores collected in quick succession climb a pentatonic scale
        const now = performance.now();
        this.coreChain = now - this.coreT < 450 ? Math.min(this.coreChain + 1, CORE_SCALE.length - 1) : 0;
        this.coreT = now;
        A.sfx('core', x, Math.pow(2, CORE_SCALE[this.coreChain] / 12));
        return;
      }
      A.sfx(type === 'weapon' ? 'powerup' : 'pickup', x);
      this.fx.ring(x, y, 14, 90, 0.35, 'white', 4);
      if (type === 'weapon') {
        if (p.tier < 4) { p.tier++; this.hud.banner(DS.TIERS[p.tier], 'Weapon upgraded', '#35e6ff', 1.8); }
        else { p.od = Math.min(100, p.od + 30); this.fx.text(x, y, '+2000', '#35e6ff', 16); }
      } else if (type === 'shield') { p.shield = 100; p.shieldDelay = 0; p.shieldFlash = 1; this.fx.text(x, y, 'SHIELD RESTORED', '#9cc0ff', 14); }
      else { p.hull = Math.min(100, p.hull + 35); this.fx.text(x, y, 'HULL +35', '#5dffc3', 14); }
    },

    // ---------- world effects ----------
    beamTick(dt, p) {
      const fx = this.fx;
      for (const t of this.targets) {
        if (t.alive && t.y < p.y && Math.abs(t.x - p.x) < 44 + (t.hullR || t.r) * 0.8) t.damage(260 * dt * this.dmgMul, this, null);
      }
      for (const b of this.eb) {
        if (!b.dead && b.y < p.y && Math.abs(b.x - p.x) < 50) { b.dead = true; if (Math.random() < 0.4) fx.glow(b.x, b.y, 0, -200, 0.2, 22, 'gold'); }
      }
      for (let i = 0; i < 3; i++) fx.spark(p.x + U.rand(-28, 28), U.rand(0, p.y - 40), U.rand(-60, 60), U.rand(-900, -500), 0.25, 'gold', 2);
    },
    clearBullets(reward) {
      for (const b of this.eb) { this.fx.glow(b.x, b.y, 0, 0, 0.3, 20, 'pink'); if (reward && !this.isGuest) this.score += 10; }
      this.eb.length = 0;
      this.emit(['c']);
    },
    // Standard mobs break up into energy cores (used when the music drops into a calm).
    dissolve() {
      this.emit(['d']);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        e.alive = false;
        this.fx.burst(e.x, e.y, 6, 'cyan', 160, 0.5, 30); this.fx.ring(e.x, e.y, 8, e.hullR * 2, 0.3, 'cyan', 3);
        if (!this.isGuest) this.dropCores(e.x, e.y, Math.min(3, e.T.cores));
      }
      this.clearBullets(true);
    },

    // ---------- lifecycle ----------
    resetWorld() {
      this.enemies.length = this.eb.length = this.pb.length = this.pickups.length = this.hazards.length = 0;
      this.boss = null; this.fx.clear(); this.audio.setLoop(false);
      this.mult = 1; this.multT = 0; this.dmgMul = 1; this.canFire = true; this.magnet = false; this.lull = false;
      this.deadT = 0; this.winT = 0;
      this.bg.heatTarget = 0; this.bg.eclipseTarget = 0;
      this.hud.b = null;
    },
    start(from) {
      this.dropNet();
      this.resetWorld();
      this.score = 0; this.hud.shown = 0; this.continues = 0;
      this.stats = freshStats();
      this.player.idx = 0; this.player.reset(); this.director.reset();
      this.audio.play(from || 0);
      this.setState('playing');
    },
    // Both co-op browsers call this at the agreed moment. o = { from, keep, score, continues }.
    startCoop(net, o) {
      this.net = net;
      this.resetWorld();
      const tier = o.keep ? this.player.tier : 1;
      if (o.keep) { this.score = o.score; this.continues = o.continues; }
      else { this.score = 0; this.continues = 0; this.stats = freshStats(); }
      this.hud.shown = this.score;
      const mine = net.role === 'host' ? 0 : 1;
      this.player.idx = mine; this.player.reset(); this.player.tier = tier;
      this.remote = new DS.Player(this, 1 - mine, true);
      this.director.reset();
      net.begin();
      this.audio.play(o.from || 0);
      document.body.classList.toggle('guest', net.role === 'guest');
      document.body.classList.add('coop');
      this.setState('playing');
    },
    dropNet() {
      if (this.net) { this.net.leave(); this.net = null; }
      this.remote = null;
      if (this.audio.el) this.audio.el.playbackRate = 1;
      document.body.classList.remove('guest', 'coop');
    },
    continueRun() {
      const cp = this.director.checkpoint;
      const from = cp ? this.director.sectionStart(cp.idx) + 0.05 : 0;
      const score = cp ? Math.floor((cp.score * 0.75) / 10) * 10 : 0;
      if (this.net) return this.net.go({ from, keep: 1, score, continues: this.continues + 1, diff: this.diffKey });
      if (!cp) return this.start(0);
      this.resetWorld();
      this.player.reset(); this.player.tier = cp.tier; this.player.od = cp.od;
      this.score = score;
      this.continues++;
      this.director.reset();
      this.audio.play(from);
      this.setState('playing');
    },
    restartRun() {
      if (this.net) { if (this.isHost) this.net.go({ from: 0, diff: this.diffKey }); return; }
      this.audio.resume(); this.start(0);
    },
    // In co-op either player can pause for both; `fromNet` marks a pause the partner asked for.
    pause(fromNet) {
      if (this.state !== 'playing') return;
      if (this.net && !fromNet) this.net.send({ t: 'pause', on: 1 });
      this.audio.pause(); this.setState('paused');
    },
    resume(fromNet) {
      if (this.state !== 'paused') return;
      if (this.net && !fromNet) this.net.send({ t: 'pause', on: 0 });
      this.audio.resume(); last = performance.now();
      if (this.net) this.net.lastRx = last;
      this.setState('playing');
    },
    toMenu() { this.dropNet(); this.audio.stop(); this.resetWorld(); this.setState('menu'); refreshHiscore(); resetLobby(); },
    gameOver(msg) {
      this.audio.pause();
      const info = msg ? msg.info : `Reached ${this.director.section.name} · ${U.fmtTime(this.audio.time)} of ${U.fmtTime(this.audio.duration)}`;
      const cp = msg ? msg.cp : this.director.checkpoint && DS.TIMELINE[this.director.checkpoint.idx].name;
      if (msg) this.score = msg.score;
      if (this.isHost) this.net.send({ t: 'over', score: this.score, info, cp });
      saveHiscore(this.score);
      $('over-score').textContent = this.score.toLocaleString();
      $('over-info').textContent = this.isGuest ? info + ' · waiting for the host to choose' : info;
      $('btn-continue').textContent = cp ? `Continue from ${cp}` : 'Continue';
      this.setState('over');
    },
    win(killed) {
      if (this.winT > 0 || this.state !== 'playing') return;
      this.winKilled = killed; this.winT = killed ? 3.4 : 1.2;
      this.canFire = false; this.clearBullets(true);
      this.bg.heatTarget = 0;
      if (killed) this.banner('MEGASTRUCTURE DESTROYED', 'The sun is ours', '#ffe27a', 3.2);
    },
    showWin(msg) {
      if (msg) { this.score = msg.score; this.stats = msg.stats; this.continues = msg.continues; this.winKilled = msg.killed; }
      if (this.isHost) this.net.send({ t: 'win', score: this.score, stats: this.stats, continues: this.continues, killed: this.winKilled });
      const S = this.stats, acc = S.shots ? Math.round((S.hits / S.shots) * 100) : 0;
      let r = S.hitsTaken <= 4 ? 3 : S.hitsTaken <= 10 ? 2 : S.hitsTaken <= 18 ? 1 : 0;
      r -= this.continues; if (!this.winKilled) r -= 1;
      saveHiscore(this.score);
      $('win-kicker').textContent = this.winKilled ? 'Dreadnought destroyed' : 'The Dreadnought outlasted the song';
      $('win-rank').textContent = ['C', 'B', 'A', 'S'][U.clamp(r, 0, 3)];
      $('win-score').textContent = this.score.toLocaleString();
      $('win-stats').innerHTML = [
        ['Enemies destroyed', S.kills],
        ['Kills on the beat', S.kills ? Math.round((S.beatKills / S.kills) * 100) + '%' : '—'],
        ['Peak multiplier', '×' + S.maxMult.toFixed(2)],
        ['Accuracy', acc + '%'],
        ['Hits taken', S.hitsTaken],
        ['Continues', this.continues],
      ].map(([k, v]) => `<li>${k} <b>${v}</b></li>`).join('');
      this.setState('win');
    },
    setState(s) {
      this.state = s;
      for (const el of document.querySelectorAll('.screen')) el.classList.remove('on');
      const map = { menu: 'screen-start', paused: 'screen-pause', over: 'screen-over', win: 'screen-win' };
      if (map[s]) $(map[s]).classList.add('on');
      document.body.classList.toggle('playing', s === 'playing');
    },

    // ---------- frame update: single player, or the host of a co-op game ----------
    update(dt) {
      const p = this.player, r = this.remote;
      this.simDt = dt;
      this.director.update(dt);
      pollInput();
      p.update(dt, input);
      if (r) r.update(dt, input);
      // in co-op the run only ends when both ships are down at once
      if (this.net && p.dead && (!r || r.dead) && this.deadT <= 0 && this.winT <= 0) { this.deadT = 1.6; this.audio.fadeTo(0.2, 1.4); }
      if (this.deadT > 0) { this.deadT -= dt; if (this.deadT <= 0) return this.gameOver(); }
      if (this.winT > 0) { p.inv = 1; this.winT -= dt; if (this.winT <= 0) return this.showWin(); }

      for (const e of this.enemies) {
        e.update(dt, this);
        if (e.alive && !p.dead && rammed(e, p) && p.hit(28)) this.ram(e);
      }
      if (this.boss) { this.boss.update(dt, this); if (this.boss && this.boss.done) this.boss = null; }

      this.gatherTargets();
      DS.updatePlayerBullets(this, dt);
      DS.updateEnemyBullets(this, dt);
      this.hazards = this.hazards.filter((h) => h.update(dt, this));
      this.pickups = this.pickups.filter((k) => k.update(dt, this));
      this.enemies = this.enemies.filter((e) => e.alive);

      this.multT -= dt;
      if (this.multT <= 0) this.mult = Math.max(1, this.mult - 0.4 * dt);
    },

    // ---------- frame update: the guest of a co-op game ----------
    // The guest flies its own ship and judges its own hits, but everything else on screen is
    // a replay of what the host sends: enemies, pickups and the boss glide between updates,
    // bullets and hazards are spawned from host events and then run locally.
    updateGuest(dt) {
      const p = this.player, r = this.remote, step = this.net.step;
      this.simDt = dt;
      pollInput();
      p.update(dt, input);
      if (r) r.update(dt, input);
      if (this.net.winning) p.inv = 1;
      for (const e of this.enemies) {
        e.puppet(dt, this, step);
        if (e.alive && !p.dead && rammed(e, p) && p.hit(28)) this.net.ev.push(['m', e.id]);
      }
      if (this.boss) this.boss.puppet(dt, this, step);
      this.gatherTargets();
      DS.updatePlayerBullets(this, dt); // cosmetic: shots vanish on contact, the host scores them
      DS.updateEnemyBullets(this, dt);
      this.hazards = this.hazards.filter((h) => h.update(dt, this));
      for (const k of this.pickups) k.puppet(dt, step);
      this.enemies = this.enemies.filter((e) => e.alive);
    },

    ram(e) { if (e.light) e.kill(this, false); else e.damage(20, this, null); },
    // everything shootable this frame
    gatherTargets() {
      const T = this.targets;
      T.length = 0;
      for (const e of this.enemies) if (e.alive) T.push(e);
      if (this.boss) for (const q of this.boss.parts) if (q.alive) T.push(q);
    },
  };
  const rammed = (e, p) => { const dx = e.x - p.x, dy = e.y - p.y, rr = e.hullR * 0.8 + 8; return dx * dx + dy * dy < rr * rr; };
  G.hud = new DS.HUD(G);
  G.player = new DS.Player(G);
  G.director = new DS.Director(G);
  DS.G = G;

  // =====================================================================
  // Input
  // =====================================================================
  const input = { mx: 0, my: 0, dash: false, od: false, dragX: 0, dragY: 0 };
  const keys = new Set();
  let dashQ = false, odQ = false, dragging = false, lastPX = 0, lastPY = 0, accX = 0, accY = 0, cssScale = 1;
  let downT = 0, travel = 0; // to tell a quick left click (dash) from a drag (steer)

  function pollInput() {
    input.mx = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
    input.my = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
    input.dash = dashQ; dashQ = false;
    input.od = odQ || keys.has('KeyE'); odQ = false;
    input.dragX = accX; input.dragY = accY; accX = accY = 0;
  }

  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (G.state === 'playing') G.pause(); else if (G.state === 'paused') G.resume();
      return;
    }
    if (G.state !== 'playing') return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat && (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight')) dashQ = true;
    if (DEBUG && !e.repeat && !G.isGuest) {
      if (e.code === 'BracketRight') seekBy(10);
      if (e.code === 'Backslash') seekBy(60);
      if (e.code === 'KeyG') G.god = !G.god;
      if (e.code === 'KeyU') G.addPickup('weapon', G.player.x, G.player.y - 80);
      if (e.code === 'KeyO') G.player.od = 100;
    }
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); dragging = false; if (!NOPAUSE) G.pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !NOPAUSE) G.pause(); });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (G.state !== 'playing') return;
    if (e.button === 2) { odQ = true; return; }
    dragging = true; lastPX = e.clientX; lastPY = e.clientY;
    downT = performance.now(); travel = 0;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    accX += (e.clientX - lastPX) / cssScale; accY += (e.clientY - lastPY) / cssScale;
    travel += Math.abs(e.clientX - lastPX) + Math.abs(e.clientY - lastPY);
    lastPX = e.clientX; lastPY = e.clientY;
  });
  canvas.addEventListener('pointerup', (e) => {
    // The left button steers while held and dragged, so only a quick click that
    // barely moves counts as a dash.
    if (dragging && e.pointerType === 'mouse' && e.button === 0 && travel < 8 && performance.now() - downT < 260 && G.state === 'playing') dashQ = true;
    dragging = false;
  });
  canvas.addEventListener('pointercancel', () => { dragging = false; });

  if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  $('t-dash').addEventListener('pointerdown', (e) => { e.preventDefault(); dashQ = true; });
  $('t-od').addEventListener('pointerdown', (e) => { e.preventDefault(); odQ = true; });
  $('t-pause').addEventListener('pointerdown', (e) => { e.preventDefault(); G.pause(); });

  function seekBy(secs) {
    const A = G.audio, t = Math.min(A.duration - 2, A.time + secs);
    if (A.mode === 'synth') A.synth.seek(t); else A.el.currentTime = t;
    A._resetClock(t);
  }

  // =====================================================================
  // Rendering
  // =====================================================================
  let scale = 1;
  const post = { r: document.createElement('canvas'), c: document.createElement('canvas') };

  function resize() {
    cssScale = Math.min(innerWidth / W, innerHeight / H);
    const px = Math.min(cssScale * Math.min(devicePixelRatio || 1, 2), 2);
    canvas.width = Math.round(W * px); canvas.height = Math.round(H * px);
    canvas.style.width = Math.floor(W * cssScale) + 'px'; canvas.style.height = Math.floor(H * cssScale) + 'px';
    scale = canvas.width / W;
    for (const k of ['r', 'c']) { post[k].width = canvas.width; post[k].height = canvas.height; }
  }
  addEventListener('resize', resize);
  resize();

  // Split the frame into red and cyan copies and re-add them offset: cheap chromatic aberration.
  function chroma(d) {
    const w = canvas.width, h = canvas.height;
    for (const [k, col] of [['r', '#ff0000'], ['c', '#00ffff']]) {
      const c = post[k].getContext('2d');
      c.globalCompositeOperation = 'source-over'; c.drawImage(canvas, 0, 0);
      c.globalCompositeOperation = 'multiply'; c.fillStyle = col; c.fillRect(0, 0, w, h);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const o = d * scale * 0.5;
    ctx.drawImage(post.r, -o, 0); ctx.drawImage(post.c, o, 0);
    ctx.globalCompositeOperation = 'source-over';
  }

  function render() {
    const g = ctx, fx = G.fx, A = G.audio, inGame = G.state !== 'menu';
    const progress = inGame ? U.clamp(A.time / (A.duration || 1), 0, 1) : 0.15;
    g.setTransform(scale, 0, 0, scale, fx.sx * scale, fx.sy * scale);
    G.bg.draw(g, A, progress);

    if (inGame) {
      for (const h of G.hazards) if (h instanceof DS.Flare) h.draw(g);
      for (const k of G.pickups) k.draw(g, G);
      for (const e of G.enemies) e.draw(g, G);
      if (G.boss) G.boss.draw(g, G);
      DS.drawPlayerBullets(g, G);
      if (G.remote) G.remote.draw(g);
      G.player.draw(g);
      for (const h of G.hazards) if (h instanceof DS.Beam) h.draw(g);
      fx.draw(g);
      DS.drawEnemyBullets(g, G); // always on top so they stay readable
    }

    g.setTransform(scale, 0, 0, scale, 0, 0);
    if (fx.flash > 0.01) { g.fillStyle = `rgba(${fx.flashCol},${Math.min(0.85, fx.flash)})`; g.fillRect(0, 0, W, H); }
    if (fx.chroma > 0.6) { chroma(fx.chroma); g.setTransform(scale, 0, 0, scale, 0, 0); }
    if (inGame) G.hud.draw(g);
    if (DEBUG && inGame) {
      g.font = '11px monospace'; g.textAlign = 'left'; g.fillStyle = '#5dffc3';
      g.fillText(`t ${A.time.toFixed(1)} bpm ${(60 / A.period).toFixed(1)} beat ${A.beatIndex} E ${G.enemies.length} B ${G.eb.length} P ${fx.p.length} int ${A.intensity.toFixed(2)}${A.valley ? ' VALLEY' : ''}${G.god ? ' GOD' : ''}`, 16, 146);
    }
  }

  // =====================================================================
  // Main loop
  // =====================================================================
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
  if (DEBUG) DS._frame = frame; // lets a test drive the loop in a background tab
    const real = Math.min(0.05, (now - last) / 1000);
    last = now;
    const fx = G.fx, A = G.audio;
    let dt = 0;
    if (G.state === 'playing') {
      A.update(real);
      // hit-stop: freeze the simulation for a few frames while the music plays on
      if (fx.hitstop > 0) fx.hitstop -= real; else dt = real;
      if (dt > 0) { if (G.isGuest) G.updateGuest(dt); else G.update(dt); }
      if (G.net && G.state === 'playing') G.net.frame(real);
      G.hud.update(real);
      G.bg.update(real, A, 60 * (1 + A.intensity * 1.2 + (G.boss ? 0.6 : 0) + A.pulse * 0.5));
    } else if (G.state === 'menu') {
      G.bg.update(real, A, 40);
    }
    fx.update(G.state === 'playing' ? dt : 0, G.state === 'playing' ? real : 0);
    render();
  }
  requestAnimationFrame(frame);

  // =====================================================================
  // Menus
  // =====================================================================
  let source = null; // { type: 'url' | 'blob', url?, blob?, name }

  function saveHiscore(v) { try { if (v > +(localStorage.getItem('dysondrive.hi') || 0)) localStorage.setItem('dysondrive.hi', v); } catch (e) { /* private mode */ } }
  function refreshHiscore() {
    let hi = 0;
    try { hi = +(localStorage.getItem('dysondrive.hi') || 0); } catch (e) { /* private mode */ }
    $('hiscore').textContent = hi ? 'BEST  ' + hi.toLocaleString() : '';
  }

  function setSource(s, status) {
    source = s;
    $('btn-play').disabled = !s;
    $('btn-play').textContent = s ? '▶ Launch — ' + s.name : '▶ Launch';
    if (status) $('track-status').textContent = status;
  }

  async function probeBundled() {
    if (location.protocol === 'file:') {
      setSource(null, 'Opened straight from disk, so the browser will not auto-load the bundled track. Pick the audio file below (or serve this folder over http).');
      return;
    }
    try {
      const url = encodeURI(DS.TRACK_URL), res = await fetch(url, { method: 'HEAD' });
      if (!res.ok) throw new Error('missing');
      if (!source) setSource({ type: 'url', url, name: 'Dyson Sphere soundtrack' }, 'Bundled track found: “Dyson Sphere – Soundtrack” (6:20).');
    } catch (e) {
      if (!source) setSource(null, 'No bundled track found next to index.html. Load an audio file or use the synth track.');
    }
  }

  async function launch(src) {
    const A = G.audio;
    resetLobby();
    A.init(); A.ctx.resume(); A.loadSamples();
    $('load-text').textContent = src.type === 'synth' ? 'Warming up oscillators…' : 'Loading audio…';
    $('load-bar').style.width = '0%';
    for (const el of document.querySelectorAll('.screen')) el.classList.remove('on');
    $('screen-load').classList.add('on');
    try {
      if (src.type === 'url') await A.loadUrl(src.url, src.name, (p) => { $('load-bar').style.width = Math.round(p * 100) + '%'; });
      else if (src.type === 'blob') await A.loadBlob(src.blob, src.name);
      else A.useSynth();
    } catch (err) {
      G.setState('menu');
      $('track-status').textContent = '⚠ ' + err.message + ' Try another file or the synth track.';
      return;
    }
    const from = +params.get('t') || 0;
    G.start(Math.min(from, A.duration - 5));
  }

  function pickFile(file) {
    if (!file) return;
    const name = file.name.replace(/\.[^.]+$/, '');
    setSource({ type: 'blob', blob: file, name: name.length > 26 ? name.slice(0, 25) + '…' : name }, 'Loaded “' + file.name + '”. The game will choreograph itself to its length and analyse it live.');
  }

  $('btn-play').addEventListener('click', () => source && launch(source));
  $('btn-synth').addEventListener('click', () => launch({ type: 'synth' }));
  $('file-input').addEventListener('change', (e) => pickFile(e.target.files[0]));
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); if (G.state === 'menu') pickFile(e.dataTransfer.files[0]); });

  for (const b of document.querySelectorAll('#diff button')) {
    b.addEventListener('click', () => {
      for (const o of document.querySelectorAll('#diff button')) o.classList.toggle('on', o === b);
      G.diffKey = b.dataset.d; G.diff = DS.DIFFICULTY[G.diffKey];
    });
  }

  $('btn-resume').addEventListener('click', () => G.resume());
  for (const id of ['btn-restart', 'btn-over-restart', 'btn-win-restart']) $(id).addEventListener('click', () => G.restartRun());
  $('btn-continue').addEventListener('click', () => { if (!G.net) G.audio.resume(); G.continueRun(); });
  for (const id of ['btn-menu', 'btn-over-menu', 'btn-win-menu']) $(id).addEventListener('click', () => G.toMenu());

  // =====================================================================
  // Co-op lobby: both players enter the same secret, one hosts, one joins
  // =====================================================================
  const BUNDLED = 'Dyson Sphere soundtrack';
  const LOBBY_IDLE = 'Both players type the same secret. One hosts, the other joins.';
  let lobby = null;

  function lobbyUI(busy, canLaunch, text) {
    if (text) $('coop-status').textContent = text;
    $('coop-secret').disabled = busy;
    $('coop-pick').hidden = busy;
    $('btn-coop-cancel').hidden = !busy;
    $('btn-coop-launch').hidden = !canLaunch;
  }
  function resetLobby(text) {
    if (lobby && lobby !== G.net) lobby.leave();
    lobbyUI(false, false, text || LOBBY_IDLE);
  }

  const coop = {
    status(code, text) { lobbyUI(true, false, text); },
    async paired(role) {
      lobbyUI(true, false, `Connected — you are the ${role}. Loading the soundtrack…`);
      const A = G.audio;
      try {
        if (!(A.mode === 'file' && A.trackName === BUNDLED)) await A.loadUrl(encodeURI(DS.TRACK_URL), BUNDLED);
      } catch (e) { return resetLobby('Co-op needs the bundled soundtrack, and it could not be loaded: ' + e.message); }
      if (lobby && lobby.peer) lobby.ready();
    },
    ready(role) {
      if (G.state !== 'menu') return;
      lobbyUI(true, role === 'host', role === 'host' ? 'Your partner is ready. Pick a difficulty, then launch.' : 'Ready. Waiting for the host to launch…');
    },
    countdown() {
      $('load-text').textContent = 'Get ready…'; $('load-bar').style.width = '100%';
      for (const el of document.querySelectorAll('.screen')) el.classList.remove('on');
      $('screen-load').classList.add('on');
    },
    go(o) {
      if (!lobby || !lobby.peer) return G.toMenu();
      if (o.diff && DS.DIFFICULTY[o.diff]) { G.diffKey = o.diff; G.diff = DS.DIFFICULTY[o.diff]; }
      G.startCoop(lobby, o);
    },
    pause(on) { if (on) G.pause(true); else G.resume(true); },
    over(m) { if (G.net) G.gameOver(m); },
    win(m) { if (G.net) G.showWin(m); },
    left(role) {
      if (G.state === 'menu' || !G.net) return lobbyUI(true, false, 'Your partner left. Waiting for them to come back…');
      if (role === 'host') {
        // carry on alone rather than ending the run
        G.dropNet();
        G.hud.banner('PARTNER DISCONNECTED', 'Flying solo', '#ff4757', 3);
      } else { G.toMenu(); resetLobby('The host disconnected.'); }
    },
    lost() { G.toMenu(); resetLobby('The connection to the host was lost.'); },
  };

  function coopConnect(wantHost) {
    const secret = $('coop-secret').value.trim();
    if (secret.length < 3) return lobbyUI(false, false, 'Type a shared secret of at least 3 characters first.');
    if (location.protocol === 'file:') return lobbyUI(false, false, 'Co-op needs the game opened from a web address, not straight from disk.');
    // start audio inside this click so the browser lets the music play when the host launches
    const A = G.audio;
    A.init(); A.ctx.resume(); A.loadSamples();
    lobby = lobby || new DS.Net(G, coop);
    lobby.connect(secret, wantHost);
  }
  $('btn-host').addEventListener('click', () => coopConnect(true));
  $('btn-join').addEventListener('click', () => coopConnect(false));
  $('btn-coop-cancel').addEventListener('click', () => resetLobby());
  $('btn-coop-launch').addEventListener('click', () => lobby && lobby.go({ from: Math.min(+params.get('t') || 0, 300), diff: G.diffKey }));
  $('coop-secret').addEventListener('keydown', (e) => e.stopPropagation());
  $('vol-music').addEventListener('input', (e) => G.audio.setMusicVol(e.target.value / 100));
  $('vol-sfx').addEventListener('input', (e) => G.audio.setSfxVol(e.target.value / 100));

  refreshHiscore();
  probeBundled();
})();
