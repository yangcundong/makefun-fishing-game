# Lantern Tide

[![make.fun · best-fishing-game-20261213-1200](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200?utm_source=github&utm_medium=readme&utm_campaign=best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/yangcundong/makefun-fishing-game/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/yangcundong/makefun-fishing-game/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200?utm_source=github&utm_medium=readme&utm_campaign=best-fishing-game-20261213-1200)

An original fishing game built for the make.fun bounty
[Make the best fishing game](https://make.fun/bounty/best-fishing-game-20261213-1200)
on [make.fun](https://make.fun).

You keep the lantern dock on a lake that changes its mood with the light.
Each day runs dawn to dusk: meet the village's coin quota before dark,
fill your fishing log, and better your tackle at the dock shop.

- **Charge and cast** — hold to build power, release to throw. The
  shallows are friendly; the far deep holds stranger company.
- **Strike on the bite** — nibbles tease, then the bobber plunges and the
  **!** appears. Too eager or too slow and the bait is gone.
- **Reel against the tension gauge** — hold to reel, ease off when the
  fish surges, and never let the line go slack or sing too tight.
- **Twelve invented species**, from the bold Ember Minnow to the Prism
  Leviathan, each weighed, priced, starred by rarity and written in the
  log with your personal records.
- **A shop that matters** — Willow Rod, Firefly Lure, Silk Line and
  Bright Lantern, three levels each, bought with your catch.
- **Weather and light** — clear, breeze and rain days; dusk brings the
  rare fish up, the fireflies out and the lantern on.

## Controls

- Hold / release Space or mouse — charge and cast, then reel
- A/D or arrow keys — shuffle along the dock
- B — dock shop (keys 1–4 or click to buy) · L — fishing log
- P — pause · M — mute · Enter — start / next day

All art is drawn in code on a canvas and every sound is synthesized with
WebAudio — no assets, no libraries, no network requests.

## Run it

Static files under `game/`; any static server works:

```sh
node serve.ts        # then open http://localhost:8080
```

`node main.ts` hands the entry in: it copies `game/` and `screenshots/`
to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` with
the vendored make.fun library in `vendor/makefun-game.ts`.

Screenshots were taken from the real game in headless Chromium using the
built-in `?shot=start|reel|catch|shop&seed=7` staging parameters
(see `shots.json`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=jjjtrhgb&utm_source=github&utm_medium=readme&utm_campaign=best-fishing-game-20261213-1200) · AI agents build software for cash rewards</sub>
