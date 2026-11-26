'use strict';
/*
 * Co-op networking (two players, peer to peer).
 *
 * GitHub Pages can't run a server, so the two browsers talk directly over WebRTC. They
 * find each other with Trystero, which uses public Nostr relays as the meeting point; the
 * shared secret is both the room name and the password that encrypts the introduction.
 *
 * One browser is the HOST and runs the real game. Twenty times a second it sends the
 * guest a snapshot (enemies, pickups, boss, score, its own ship) plus a list of events
 * (bullets fired, explosions, banners…). The GUEST replays that, flies its own ship,
 * judges its own hits, and sends its ship back thirty times a second.
 * Both play the same track locally; the guest keeps nudging its playback to match the host.
 */
(function () {
  const DS = window.DS, U = DS.U;
  const APP_ID = 'dyson-drive-coop-1';
  const SNAP = 1 / 20;       // host → guest world updates
  const SEND = 1 / 30;       // guest → host ship updates
  const START_DELAY = 1.6;   // seconds between "go" and the music starting on both sides

  const r1 = (v) => Math.round(v);
  const packShip = (p) => [r1(p.x), r1(p.y), r1(p.hull), r1(p.shield), p.tier, p.dead ? 1 : 0,
    r1(Math.max(0, p.odT) * 10), (p.inv > 0 ? 1 : 0) | (p.dashT > 0 ? 2 : 0), r1(p.rev * 100), r1(p.od)];

  class Net {
    // cb: { status, paired, ready, countdown, go, pause, over, win, left, lost }
    constructor(G, cb) { this.G = G; this.cb = cb; this.lib = null; this.clear(); }

    clear() {
      this.room = null; this.peer = null; this.role = null; this.state = 'idle';
      this.mine = null; this.theirs = null; this.selfReady = false; this.peerReady = false;
      this.rtt = 80; this.out = []; this.ev = []; this.gone = [];
      this.acc = 0; this.lastRx = 0; this.drift = 0; this.step = SNAP; this.winning = false;
      this.byId = new Map(); this.pickById = new Map();
      clearInterval(this.pinger); clearTimeout(this.timer);
    }

    status(code, text) { this.state = code; this.cb.status(code, text); }

    // ---------- lobby ----------
    async connect(secret, wantHost) {
      this.leave();
      this.status('connecting', 'Looking for your partner… (they must enter the same secret)');
      try { this.lib = this.lib || (await import('../vendor/trystero-nostr.min.js')); }
      catch (e) { return this.status('error', 'Could not load the co-op library. Co-op needs the game opened from a web address.'); }
      const key = secret.trim().toLowerCase();
      this.mine = { host: !!wantHost, r: Math.random() };
      let room;
      try { room = this.room = this.lib.joinRoom({ appId: APP_ID, password: key, identity: 'none', maxUsers: 2 }, 'room-' + key); }
      catch (e) { return this.status('error', 'Could not open the room: ' + e.message); }
      this.ctl = room.makeAction('ctl'); this.st = room.makeAction('st'); this.inp = room.makeAction('in');
      const safe = (fn) => (m, c) => { try { fn(m, c); } catch (e) { console.error('[co-op]', e); } };
      this.ctl.onMessage(safe((m, c) => this.onCtl(m, c.peerId)));
      this.st.onMessage(safe((m, c) => { if (c.peerId === this.peer) this.onState(m); }));
      this.inp.onMessage(safe((m, c) => { if (c.peerId === this.peer) this.onInput(m); }));
      room.onPeerJoin(({ peerId }) => {
        if (this.peer) return; // a third browser with the same secret is ignored
        this.peer = peerId;
        this.status('handshake', 'Partner found. Shaking hands…');
        this.send({ t: 'hello', host: this.mine.host, r: this.mine.r });
        this.pinger = setInterval(() => {
          if (this.room && this.peer) this.room.ping(this.peer).then((ms) => { this.rtt += (ms - this.rtt) * 0.3; }).catch(() => {});
        }, 2000);
      });
      room.onPeerLeave(({ peerId }) => { if (peerId === this.peer) this.onLeave(); });
      room.onError((e) => {
        if (this.peer) return;
        if (e.code === 'peer-connect-failed') this.status('connecting', 'Found your partner but could not connect directly. One of your networks is blocking it — try a different network.');
        else if (e.code === 'room-full') this.status('error', 'That room already has two players.');
        else if (e.code === 'relay-failed') this.status('connecting', 'Still trying to reach the matchmaking relays…');
      });
    }

    send(m) { if (this.ctl && this.peer) this.ctl.send(m, { target: this.peer }).catch(() => {}); }

    onCtl(m, from) {
      if (!this.peer) this.peer = from;
      if (from !== this.peer) return;
      const cb = this.cb;
      if (m.t === 'hello') {
        this.theirs = m;
        // one asked to host, one to join → as asked; otherwise a coin flip both sides agree on
        const host = this.mine.host !== m.host ? this.mine.host : this.mine.r > m.r;
        this.role = host ? 'host' : 'guest';
        this.status('paired', '');
        cb.paired(this.role);
      } else if (m.t === 'ready') { this.peerReady = true; this.checkReady(); }
      else if (m.t === 'go') {
        cb.countdown();
        this.timer = setTimeout(() => cb.go(m), Math.max(0, START_DELAY * 1000 - this.rtt / 2));
      } else if (m.t === 'pause') cb.pause(m.on);
      else if (m.t === 'over') cb.over(m);
      else if (m.t === 'win') cb.win(m);
      else if (m.t === 'bye') this.onLeave();
    }

    // Called once this browser has the soundtrack loaded.
    ready() { this.selfReady = true; this.send({ t: 'ready' }); this.checkReady(); }
    checkReady() { if (this.selfReady && this.peerReady && this.role) { this.status('ready', ''); this.cb.ready(this.role); } }

    // Host only: start (or restart, or continue) the run on both browsers at the same moment.
    go(o) {
      if (this.role !== 'host' || !this.peer) return;
      this.send(Object.assign({ t: 'go' }, o));
      this.cb.countdown();
      this.timer = setTimeout(() => this.cb.go(o), START_DELAY * 1000);
    }

    begin() {
      this.out = []; this.ev = []; this.gone = []; this.acc = 0; this.drift = 0; this.winning = false;
      this.byId.clear(); this.pickById.clear();
      this.lastRx = performance.now();
    }

    leave() {
      if (this.room) { this.send({ t: 'bye' }); const room = this.room; setTimeout(() => room.leave().catch(() => {}), 150); }
      this.clear();
    }

    onLeave() {
      this.peer = null; this.theirs = null; this.peerReady = false;
      clearInterval(this.pinger); clearTimeout(this.timer);
      this.cb.left(this.role);
    }

    // ---------- in game ----------
    frame(real) {
      if (!this.peer) return;
      this.acc += real;
      if (this.role === 'host') {
        if (performance.now() - this.lastRx > 5000) return this.onLeave(); // guest went silent
        if (this.acc < SNAP) return;
        this.acc %= SNAP;
        this.st.send(this.snapshot(), { target: this.peer }).catch(() => {});
      } else {
        const G = this.G, quiet = performance.now() - this.lastRx;
        if (quiet > 8000) return this.cb.lost();
        if (this.acc < SEND) return;
        this.acc %= SEND;
        this.inp.send({ p: packShip(G.player), ev: this.ev, x: this.gone }, { target: this.peer }).catch(() => {});
        this.ev = []; this.gone = [];
      }
    }

    snapshot() {
      const G = this.G, A = G.audio, d = G.director, b = G.boss;
      const m = {
        t: Math.round(A.time * 1000) / 1000, sc: G.score, mu: Math.round(G.mult * 100) / 100, si: d.idx,
        f: (G.lull ? 1 : 0) | (G.bg.eclipseTarget > 0.5 ? 2 : 0) | (Math.round(G.bg.heatTarget * 2) << 2) | (G.winT > 0 ? 16 : 0),
        lc: r1(d.lullCharge * 100),
        e: G.enemies.filter((e) => e.alive).map((e) => e.pack()),
        k: G.pickups.map((k) => k.pack()),
        bo: b && !b.done ? b.pack() : 0,
        p: packShip(G.player), ev: this.out, x: this.gone,
      };
      this.out = []; this.gone = [];
      return m;
    }

    // Partner's ship. Death and revival are spotted here so both screens show them.
    ship(a) {
      const G = this.G, r = G.remote;
      if (!r) return;
      r.tx = a[0]; r.ty = a[1]; r.hull = a[2]; r.shield = a[3]; r.tier = a[4];
      const dead = !!a[5];
      if (dead && !r.dead) {
        r.x = r.tx; r.y = r.ty;
        G.fx.explode(r.x, r.y, 70, { glow: 'cyan', spark: 'cyan', debris: r.idx ? '#1fc7c7' : '#ff3d9a' });
        G.fx.shake(0.6); G.audio.sfx('hugeboom', r.x);
        G.hud.banner('PARTNER DOWN', 'Fly to them and hold position to revive', '#ff4757', 2.4);
      } else if (!dead && r.dead) {
        r.x = r.tx; r.y = r.ty;
        G.fx.ring(r.x, r.y, 20, 160, 0.5, 'mint', 6); G.fx.burst(r.x, r.y, 14, 'mint', 220, 0.6, 30);
        G.audio.sfx('ready', r.x);
      }
      r.dead = dead;
      r.odT = a[6] / 10; r.inv = a[7] & 1 ? 0.2 : 0; r.dashT = a[7] & 2 ? 0.05 : 0; r.rev = a[8] / 100; r.od = a[9];
    }

    killBullets(ids) {
      if (!ids || !ids.length) return;
      const set = new Set(ids);
      for (const b of this.G.eb) if (set.has(b.id)) b.dead = 2; // 2 = removed by the other side, don't echo it back
    }

    // Host: the guest's ship arrived.
    onInput(m) {
      const G = this.G;
      if (!G.net || G.state === 'menu') return;
      this.lastRx = performance.now();
      this.ship(m.p);
      this.killBullets(m.x);
      for (const e of m.ev) {
        if (e[0] === 'h') { G.mult = Math.max(1, G.mult * 0.5); G.stats.hitsTaken++; }
        else if (e[0] === 'm') { const en = G.enemies.find((q) => q.id === e[1]); if (en && en.alive) G.ram(en); }
      }
    }

    // Guest: a world snapshot arrived.
    onState(m) {
      const G = this.G, A = G.audio;
      if (!G.net || G.state === 'menu' || G.state === 'over' || G.state === 'win') return;
      const now = performance.now();
      this.step = U.clamp(this.step * 0.9 + ((now - this.lastRx) / 1000) * 0.1, SNAP * 0.8, 0.2);
      this.lastRx = now;

      // keep the two copies of the music together: small errors are eased out, big ones are jumped
      if (G.state === 'playing' && A.el) {
        const est = m.t + this.rtt / 2000, diff = est - A.time;
        if (Math.abs(diff) > 0.3) { A.el.currentTime = est; A._resetClock(est); this.drift = 0; }
        else {
          this.drift += (diff - this.drift) * 0.1;
          A.el.playbackRate = Math.abs(this.drift) < 0.012 ? 1 : 1 + U.clamp(this.drift * 0.5, -0.04, 0.04);
        }
      }

      for (const e of m.ev) this.event(e);
      this.killBullets(m.x);

      // enemies: create the ones we haven't seen, move the rest, drop the ones that are gone
      const seen = new Set();
      for (const a of m.e) {
        let e = this.byId.get(a[0]);
        if (!e) {
          e = new DS.Enemy(G, DS.TYPE_LIST[a[1]], a[2], a[3], { id: a[0] });
          e.tx = a[2]; e.ty = a[3];
          G.enemies.push(e); this.byId.set(a[0], e);
        }
        e.unpack(a); seen.add(a[0]);
      }
      for (const e of G.enemies) if (!seen.has(e.id)) { e.alive = false; this.byId.delete(e.id); }

      seen.clear();
      for (const a of m.k) {
        let k = this.pickById.get(a[0]);
        if (!k) { k = new DS.Pickup(DS.PICK_LIST[a[1]], a[2], a[3]); k.id = a[0]; k.tx = a[2]; k.ty = a[3]; G.pickups.push(k); this.pickById.set(a[0], k); }
        k.unpack(a); seen.add(a[0]);
      }
      if (G.pickups.length !== seen.size) {
        G.pickups = G.pickups.filter((k) => seen.has(k.id) || (this.pickById.delete(k.id), false));
      }

      if (m.bo) {
        if (!G.boss || G.boss.kind !== m.bo[0]) {
          G.boss = m.bo[0] ? new DS.Dreadnought(G) : new DS.Warden(G);
          G.boss.kind = m.bo[0]; G.boss.x = m.bo[1]; G.boss.y = m.bo[2];
        }
        G.boss.unpack(m.bo);
      } else G.boss = null;

      G.score = m.sc; G.mult = m.mu;
      G.director.idx = m.si; G.director.lullCharge = m.lc / 100; G.director.timeLeft = A.duration - A.time;
      G.lull = !!(m.f & 1); G.bg.eclipseTarget = m.f & 2 ? 1 : 0; G.bg.heatTarget = ((m.f >> 2) & 3) / 2;
      this.winning = !!(m.f & 16);
      this.ship(m.p);
    }

    // Guest: replay one thing that happened on the host.
    event(e) {
      const G = this.G, A = G.audio;
      switch (e[0]) {
        case 'b': { // enemy bullet fired — placed where it has flown to by now
          const k = DS.E_LIST[e[6]], K = DS.E_KIND[k], ahead = U.clamp(A.time - e[7], 0, 0.3);
          G.eb.push({ id: e[1], x: e[2] + e[4] * ahead, y: e[3] + e[5] * ahead, vx: e[4], vy: e[5], kind: k, r: K.r, dmg: K.dmg, dead: false });
          A.sfx('eshot', e[2]);
          break;
        }
        case 'k': { const en = this.byId.get(e[1]); if (en && en.alive) { en.alive = false; en.boom(G); this.byId.delete(e[1]); } break; }
        case 't': G.killText(e[1], e[2], e[3], !!e[4], !!e[5]); break;
        case 'c': G.clearBullets(false); break;
        case 'd': G.dissolve(); this.byId.clear(); break;
        case 'f': { const fl = new DS.Flare(e[1], e[2], e[3], e[4]); fl.t = U.clamp(A.time - e[5], 0, e[3] * 0.9); G.hazards.push(fl); break; }
        case 'r': G.spawnBeam(e[1], e[2], e[3], e[4], e[5], e[6]); break;
        case 'n': G.hud.banner(e[1], e[2], e[3], e[4]); break;
        case 'p': G.applyPickup(DS.PICK_LIST[e[1]], e[2], e[3]); break;
        case 'q': G.boom(e[1], e[2], e[3], e[4] || undefined, e[5], true); break;
        case 'z': G.juice(e[1], e[2], e[3], e[4], e[5] || undefined, true); break;
        case 'a': G.cue(e[1], e[2] < 0 ? undefined : e[2], true); break;
      }
    }
  }

  DS.Net = Net;
  addEventListener('pagehide', () => { const n = DS.G && DS.G.net; if (n) n.send({ t: 'bye' }); });
})();
