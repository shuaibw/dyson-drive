# Dyson Drive

A vertical-scrolling space shooter that plays in time with its music. Enemy waves, bullet patterns and bosses react to the beat as you fight your way toward a megastructure being built around the sun.

Plain HTML and JavaScript. There is nothing to install or build.

## Run

Start a local web server in this folder:

```bash
python3 -m http.server 8765
```

Then open <http://localhost:8765> and press **Launch**.

You can also load your own audio file from the start screen, or pick **Built-in synthwave** to play without one.

## Controls

| Action | Keys |
| --- | --- |
| Fly (the ship fires automatically) | WASD / arrow keys, or drag with mouse / finger |
| Dash (briefly invulnerable) | Space / Shift, or a quick left-click |
| Overdrive beam (when charged) | E / right-click |
| Pause | Esc / P |

## How to play

**Goal.** Survive until the end of the track and destroy the final boss, the Dyson Dreadnought.

**Staying alive.**
- Only the small glowing dot at the centre of your ship can be hit.
- Damage drains your **shield** first, then your **hull**. The shield recharges after a few seconds without being hit; the hull does not.
- When the hull reaches zero the ship is lost. You can continue from the start of the current section (keeping 75% of the score you had there) or restart the run.
- Dashing makes you invulnerable for a moment. Use it to pass through bullets and beams.

**Pickups.**
- **Gold cores** drop from destroyed enemies. They add score and charge the Overdrive meter.
- **Weapon** (cyan) upgrades your guns one tier: Twin Laser → Spread Plasma → Homing Missiles → Wingman Drones.
- **Shield** (blue) refills the shield. **Repair** (green) restores some hull.

**Overdrive.** When the meter is full, fire the beam. It lasts about four seconds, deals heavy damage, pierces shields and erases enemy bullets in its path.

**Score and the rhythm multiplier.**
- Every kill raises the multiplier, up to ×8. Kills that land on the beat raise it four times faster and score 50% more.
- The ring next to the multiplier closes in on each beat to show the timing.
- The multiplier decays if you stop scoring, and is halved each time you are hit.

**Hazards to watch for.**
- **Railguns** show a thin line, then a bright lock-on line, before they fire. Move out of the lane.
- **Solar flares** mark a whole column with warning chevrons before it erupts.
- **Aegis Cruisers** have rotating shield arcs that block your shots. Fire through the gaps.
- **Bosses** have parts that must be destroyed before the core can be damaged.

**Difficulty.** Cadet, Pilot or Sundiver, chosen on the start screen. Higher settings mean more and faster bullets, and more damage taken.

**Rank.** At the end you are graded S to C, based on how many hits you took and how many times you continued.

## Credits

Sound effects are from Kenney (kenney.nl), released under CC0. See `assets/sfx/CREDITS.txt`.
