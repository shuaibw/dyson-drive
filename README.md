# Dyson Drive

A vertical-scrolling space shooter choreographed to *Dyson Sphere – Soundtrack* (6:20, 145 BPM). Plain HTML/JS, no build step, no external assets — every sprite is drawn procedurally at start-up.

## Run

```bash
python3 -m http.server 8765
```

Then open <http://localhost:8765>. Served this way, the bundled MP3 is found automatically.

Opening `index.html` straight from disk also works, but browsers will not let a `file://` page analyse a neighbouring audio file — use **Load audio file…** (or drag the track onto the page), or the **Built-in synthwave** track.

## Controls

| Action | Keys |
| --- | --- |
| Fly (auto-fire) | WASD / arrows, or drag with mouse / finger |
| Phase-shift dash (invulnerable) | Space / Shift |
| Solar Overdrive beam (when charged) | E / right-click |
| Pause | Esc / P |

## How the music drives the game

- `js/audio.js` runs an `AnalyserNode` FFT every frame: spectral-flux onset detectors for kick, snare and hi-hat bands, adaptive band levels, and a beat clock that kicks keep phase-locked.
- Kicks pulse the starfield and sun, make formations surge, and fire cruiser / boss rings. Bar lines trigger wave spawns and railgun shots. Snares launch interceptor lunges and lock railguns. Hi-hats fire weaver and collector volleys. The mid band widens swarm S-curves and speeds orbits and spiral arms.
- `js/config.js` holds the section timeline, written in seconds on the bundled soundtrack and stored as fractions of its length (other tracks get the same arc stretched to fit):

  | Music | Game |
  | --- | --- |
  | 0:00 quiet intro | Launch window, controls reminder |
  | 0:08 beat enters | First Light — swarmers, interceptors |
  | 0:48 lift | Swarm Assembly — weavers, seekers, cruisers, railguns |
  | 1:39 ambient breakdown | Eclipse — mobs dissolve into cores, upgrades drop, slow flare sweeps |
  | 2:05 slow build | Gathering Storm — sparse seekers, weavers and railgun telegraphs |
  | 2:51 the big drop | Helios Warden lands on the drop |
  | 3:36 | Escalation — maximum density |
  | 4:22 | Dyson Dreadnought arrives |
  | 5:08 valley | Solar Storm — the reactor charges, flares sweep the lanes |
  | 5:36 final lift | Supernova Protocol — last phase, paced to fall on the final hit at 6:04 |

- Loudness against its running average scales the spawn budget, and quiet valleys hold spawns back.

## Sound effects

33 short samples in `assets/sfx/` (CC0, from Kenney's Sci-Fi Sounds, Digital Audio and Impact Sounds packs — see `assets/sfx/CREDITS.txt`): three laser variants for the twin guns, plasma, missile launch, enemy shots and ring bursts, railgun, three metal hit ticks, two shield deflects, five explosion sizes with a sub thump, hull and shield damage, dash, overdrive start and sustained beam, flare roar, pickups, a core blip that climbs a pentatonic scale on chains, and alarms.

Each sample's gain was set from its measured loudness so it sits a fixed distance under the soundtrack: shots about 21 dB down, hit ticks 19, small explosions 12, big ones 7, your own damage 5. Variants and random pitch keep repeats from sounding identical, sounds are panned by screen position, and frequent "texture" sounds are dropped first when many voices overlap. Effects follow the music down by up to 5 dB in quiet passages, and music plus effects pass through a limiter so nothing clips. Measured in play, effects average 9–15 dB below the music in the combat sections and 7.5 dB below in the quiet build-up before the drop.

Opened from disk (`file://`) the samples cannot be fetched, so the game falls back to simple synthesised effects.

## Layout

```
index.html        screens and script order
css/style.css     menu styling
js/config.js      palette, difficulty, timeline, helpers
js/synth.js       fallback synthwave sequencer
js/audio.js       playback, analysis, beat clock, sound effects
assets/sfx/       effect samples and credits
js/sprites.js     procedural sprite atlas
js/fx.js          particles, explosions, shake, hit-stop
js/background.js  parallax stars, nebulae, sun, Dyson swarm
js/entities.js    player, six enemy types, hazards, pickups, bullets
js/boss.js        Helios Warden and Dyson Dreadnought
js/director.js    timeline, wave spawning, interludes
js/hud.js         in-canvas HUD and banners
js/main.js        game state, input, loop, rendering, menus
```

Add `?debug` to the URL for an on-screen readout and test keys (`]` +10 s, `\` +60 s, `G` god mode, `U` weapon drop, `O` fill overdrive); `?t=120` starts at that second.
