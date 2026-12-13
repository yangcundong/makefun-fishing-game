// Lantern Tide — a one-day-at-a-time fishing game.
//
// You are the keeper of a little lantern dock on a lake that changes its
// mood with the light. Hold to charge a cast, release to throw the bobber,
// wait for the bite, strike in time, then reel the fish in without letting
// the line go slack or snap. Every catch is weighed, priced and written in
// the log; coins buy a better rod, lure, line and lantern at the dock shop.
// A day runs from dawn to dusk: meet the day's coin quota before dark.
//
// Controls: hold/release Space or mouse to cast and reel, A/D or arrows to
// shuffle along the dock, B shop, L log, P pause, M mute, Enter to start.
//
// All art is drawn in code on one canvas and all sound is synthesized in
// audio.js. No assets, no libraries, no network requests.

import { SPECIES, RARITY_NAMES, RARITY_COLORS, rollSpecies, rollWeight, fishValue } from './fish.js';
import { sfx, unlockAudio, toggleMute, isMuted } from './audio.js';

const W = 1280;
const H = 720;
const WATER_Y = 408;          // the lake surface
const DOCK_END = 308;         // right edge of the wooden dock
const CATCH_X = 352;          // reel a fish this close and it is yours
const DAY_SECONDS = 210;      // one dawn-to-dusk day of fishing
const DAY_QUOTA = 320;        // coins of fish the village hopes for each day

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
let seed = Number(params.get('seed')) || 7;

// A small seeded generator so screenshot poses and tests are repeatable;
// normal play reseeds from the clock when a day starts.
function rng() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rand = (lo, hi) => lo + rng() * (hi - lo);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

function say(text) {
  statusEl.textContent = text;
}

// ---------------------------------------------------------------- upgrades
const UPGRADES = [
  {
    id: 'rod', name: 'Willow Rod', icon: 'rod',
    blurb: 'Longer casts, faster reeling.',
    prices: [60, 140, 280],
  },
  {
    id: 'lure', name: 'Firefly Lure', icon: 'lure',
    blurb: 'Fish bite sooner; rarer fish take notice.',
    prices: [50, 120, 240],
  },
  {
    id: 'line', name: 'Silk Line', icon: 'line',
    blurb: 'Forgives a heavy hand on the reel.',
    prices: [45, 110, 220],
  },
  {
    id: 'lantern', name: 'Bright Lantern', icon: 'lantern',
    blurb: 'Catches sell for more; dusk fish come closer.',
    prices: [55, 130, 260],
  },
];

// ------------------------------------------------------------------- state
const game = {
  phase: 'title', // title | idle | charging | casting | waiting | bite |
                  // reeling | caught | shop | log | dayend | paused
  phaseBeforePause: 'idle',
  time: 0,
  day: 1,
  dayClock: 0,              // seconds into the day
  weather: 'clear',         // clear | breeze | rain
  coins: 40,
  dayEarnings: 0,
  dayCatches: 0,
  totalCatches: 0,
  bestCatch: null,          // { species, weight, value }
  upgrades: { rod: 0, lure: 0, line: 0, lantern: 0 },
  log: {},                  // species id -> { count, best }
  anglerX: 238,
  charge: 0,
  chargeDir: 1,
  bobber: null,             // { x, y, vx, vy, landed, dip }
  castZone: 0,
  target: null,             // the fish coming for the bobber
  biteTimer: 0,
  nibbleTimer: 0,
  fight: null,              // reeling state
  caughtCard: null,
  message: '',
  messageTimer: 0,
  toast: '',
  toastTimer: 0,
  fish: [],                 // ambient swimmers
  particles: [],
  ripples: [],
  birds: [],
  buttons: [],              // clickable rects rebuilt every frame
  reelClickTimer: 0,
  birdTimer: 6,
};

for (const species of SPECIES) game.log[species.id] = { count: 0, best: 0 };

function rodLevel() { return game.upgrades.rod; }
function lureLevel() { return game.upgrades.lure; }
function lineLevel() { return game.upgrades.line; }
function lanternLevel() { return game.upgrades.lantern; }

function maxCastDistance() {
  return 560 + rodLevel() * 110; // pixels right of the rod tip
}

function rareBonus() {
  let bonus = lureLevel() * 0.55 + lanternLevel() * 0.18;
  if (game.weather === 'rain') bonus += 0.5;
  if (dayFraction() > 0.8) bonus += 0.45 + lanternLevel() * 0.3; // dusk rise
  return bonus;
}

function dayFraction() {
  return clamp(game.dayClock / DAY_SECONDS, 0, 1);
}

function clockLabel() {
  const minutes = 360 + dayFraction() * 840; // 06:00 to 20:00
  const hh = Math.floor(minutes / 60);
  const mm = Math.floor(minutes % 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function setMessage(text, seconds = 3.2) {
  game.message = text;
  game.messageTimer = seconds;
  say(text);
}

function setToast(text, seconds = 2.6) {
  game.toast = text;
  game.toastTimer = seconds;
}

// -------------------------------------------------------------------- fish
function spawnAmbientFish() {
  game.fish = [];
  for (let i = 0; i < 11; i += 1) {
    const species = SPECIES[Math.floor(rng() * 8)]; // mostly the friendly end
    game.fish.push(makeSwimmer(species, rand(360, 1220)));
  }
}

function makeSwimmer(species, x) {
  const depthY = WATER_Y + 46 + species.depth * 220;
  return {
    species,
    x,
    y: depthY + rand(-16, 16),
    homeY: depthY,
    dir: rng() < 0.5 ? -1 : 1,
    speed: rand(14, 34) * (1.25 - species.size / 140),
    phase: rand(0, Math.PI * 2),
    scale: rand(0.8, 1.15),
    interest: 0, // 0 wandering, 1 coming to look at the bobber
  };
}

function updateAmbientFish(dt) {
  for (const fish of game.fish) {
    fish.phase += dt * (2.2 + fish.speed * 0.05);
    if (fish === game.target && game.bobber && game.phase === 'waiting') {
      // Swim in under the bobber and circle it, deciding.
      const tx = game.bobber.x + Math.sin(game.time * 1.7) * 26;
      const ty = WATER_Y + 34 + fish.species.depth * 60;
      fish.x = lerp(fish.x, tx, dt * 1.6);
      fish.y = lerp(fish.y, ty, dt * 1.6);
      fish.dir = tx >= fish.x ? 1 : -1;
      continue;
    }
    fish.x += fish.dir * fish.speed * dt;
    fish.y = fish.homeY + Math.sin(fish.phase) * 9;
    if (fish.x < 345) { fish.x = 345; fish.dir = 1; }
    if (fish.x > 1245) { fish.x = 1245; fish.dir = -1; }
    if (rng() < dt * 0.05) fish.dir *= -1;
  }
}

// --------------------------------------------------------------- particles
function splash(x, y, count, color = '#dff4ff') {
  for (let i = 0; i < count; i += 1) {
    game.particles.push({
      x, y,
      vx: rand(-70, 70),
      vy: rand(-190, -40),
      life: rand(0.35, 0.8),
      age: 0,
      size: rand(1.6, 3.6),
      color,
      gravity: 520,
    });
  }
  game.ripples.push({ x, y: WATER_Y + 3, radius: 6, age: 0, life: 1.5 });
}

function sparkle(x, y, count, color) {
  for (let i = 0; i < count; i += 1) {
    game.particles.push({
      x: x + rand(-30, 30),
      y: y + rand(-24, 24),
      vx: rand(-24, 24),
      vy: rand(-46, -8),
      life: rand(0.5, 1.1),
      age: 0,
      size: rand(1.8, 3.4),
      color,
      gravity: -30,
    });
  }
}

function updateParticles(dt) {
  for (const p of game.particles) {
    p.age += dt;
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  game.particles = game.particles.filter((p) => p.age < p.life);
  for (const r of game.ripples) {
    r.age += dt;
    r.radius += dt * 46;
  }
  game.ripples = game.ripples.filter((r) => r.age < r.life);
  if (game.weather === 'rain' && rng() < dt * 26) {
    game.ripples.push({
      x: rand(330, 1260), y: WATER_Y + rand(2, 26),
      radius: 2, age: 0, life: 0.9,
    });
  }
}

// ---------------------------------------------------------------- gameplay
function rodTip() {
  // The rod leans back while charging and whips forward on the cast.
  let lean = -0.5;
  if (game.phase === 'charging') lean = -0.5 - game.charge * 0.55;
  if (game.phase === 'casting') lean = 0.45;
  if (game.phase === 'reeling') lean = -0.15 - (game.fight ? game.fight.tension / 320 : 0);
  const handX = game.anglerX + 16;
  const handY = WATER_Y - 78;
  const length = 118 + rodLevel() * 9;
  return {
    handX, handY,
    x: handX + Math.sin(lean + 0.9) * length,
    y: handY - Math.cos(lean + 0.9) * length,
    lean,
  };
}

function startDay() {
  game.dayClock = 0;
  game.dayEarnings = 0;
  game.dayCatches = 0;
  const roll = rng();
  game.weather = roll < 0.55 ? 'clear' : roll < 0.82 ? 'breeze' : 'rain';
  game.bobber = null;
  game.target = null;
  game.fight = null;
  game.caughtCard = null;
  game.phase = 'idle';
  spawnAmbientFish();
  const weatherText = {
    clear: 'A clear dawn. The lake is glass.',
    breeze: 'A breeze ruffles the lake today.',
    rain: 'Soft rain — fish bite boldly in the rain.',
  }[game.weather];
  setMessage(`Day ${game.day}. ${weatherText} Quota: ${DAY_QUOTA} coins of fish.`, 4.5);
}

function beginCharge() {
  if (game.phase !== 'idle') return;
  game.phase = 'charging';
  game.charge = 0;
  game.chargeDir = 1;
  sfx.castCharge();
}

function releaseCast() {
  if (game.phase !== 'charging') return;
  const tip = rodTip();
  const power = 0.22 + game.charge * 0.78;
  const distance = maxCastDistance() * power;
  const drift = game.weather === 'breeze' ? rand(-26, 34) : 0;
  const targetX = clamp(tip.x + distance + drift, 380, 1235);
  // A simple arc: solve the flight time from a fixed launch height.
  const flight = 0.55 + power * 0.45;
  game.bobber = {
    x: tip.x,
    y: tip.y,
    vx: (targetX - tip.x) / flight,
    vy: (WATER_Y - tip.y) / flight - 0.5 * 900 * flight,
    landed: false,
    dip: 0,
    targetX,
  };
  game.castZone = targetX < 640 ? 0 : targetX < 940 ? 1 : 2;
  game.phase = 'casting';
  game.charge = 0;
  sfx.cast();
}

function landBobber() {
  const bobber = game.bobber;
  bobber.landed = true;
  bobber.y = WATER_Y;
  splash(bobber.x, WATER_Y, 16);
  sfx.splash(false);
  game.phase = 'waiting';
  // Who is down there? The zone, lure, weather and light all have a say.
  const species = rollSpecies(rng, game.castZone, rareBonus());
  game.target = makeSwimmer(species, clamp(bobber.x + rand(-190, 190), 360, 1240));
  game.fish.push(game.target);
  const baseWait = rand(2.6, 6.2) - lureLevel() * 0.55;
  game.biteTimer = Math.max(1.1, baseWait * (game.weather === 'rain' ? 0.72 : 1));
  game.nibbleTimer = rand(0.9, 1.8);
  const zoneText = ['the shallows', 'mid-water', 'the far deep'][game.castZone];
  setMessage(`Bobber down in ${zoneText}. Wait for the bite…`, 2.4);
}

function startBite() {
  game.phase = 'bite';
  game.biteTimer = 0.85 - Math.min(0.2, game.target.species.rarity * 0.04);
  if (game.bobber) game.bobber.dip = 1;
  splash(game.bobber.x, WATER_Y, 10);
  sfx.bite();
  setMessage('BITE! Press Space or click — now!', 1.2);
}

function missBite(reason) {
  if (game.target) {
    game.fish = game.fish.filter((f) => f !== game.target);
    game.target = null;
  }
  game.bobber = null;
  game.phase = 'idle';
  sfx.escape();
  setToast(reason);
  setMessage('The bobber bobs, innocent. Cast again.', 2.6);
}

function hookFish() {
  const species = game.target.species;
  const weight = rollWeight(rng, species);
  game.fight = {
    species,
    weight,
    x: game.bobber.x,
    y: WATER_Y + 40 + species.depth * 70,
    tension: 34,
    stamina: 0.5 + species.fight * 0.38,
    surgeTimer: rand(1.4, 2.6),
    surging: 0,
    slackTimer: 0,
    snapTimer: 0,
    reeling: false,
    struggle: rand(0, Math.PI * 2),
  };
  game.phase = 'reeling';
  splash(game.fight.x, WATER_Y, 22);
  sfx.hook();
  sfx.splash(true);
  setMessage(`Hooked! Something ${species.rarity >= 2 ? 'remarkable' : 'lively'} is on the line — hold to reel, ease off when it surges.`, 3.4);
}

function finishCatch() {
  const fight = game.fight;
  const species = fight.species;
  const value = fishValue(species, fight.weight, lanternLevel() * 0.1);
  const entry = game.log[species.id];
  const isNew = entry.count === 0;
  const isRecord = fight.weight > entry.best;
  entry.count += 1;
  entry.best = Math.max(entry.best, fight.weight);
  game.coins += value;
  game.dayEarnings += value;
  game.dayCatches += 1;
  game.totalCatches += 1;
  if (!game.bestCatch || value > game.bestCatch.value) {
    game.bestCatch = { species, weight: fight.weight, value };
  }
  game.caughtCard = {
    species, weight: fight.weight, value, isNew, isRecord, age: 0,
  };
  game.fish = game.fish.filter((f) => f !== game.target);
  game.target = null;
  game.bobber = null;
  game.fight = null;
  game.phase = 'caught';
  splash(CATCH_X, WATER_Y, 26, RARITY_COLORS[species.rarity]);
  sparkle(game.anglerX + 60, WATER_Y - 90, 22, RARITY_COLORS[species.rarity]);
  sfx.catchJingle(species.rarity);
  sfx.coin();
  say(`Caught a ${species.name}, ${fight.weight.toFixed(2)} kilograms, worth ${value} coins.`);
}

function loseFish(reason) {
  if (game.fight) splash(game.fight.x, WATER_Y, 18);
  game.fish = game.fish.filter((f) => f !== game.target);
  game.target = null;
  game.bobber = null;
  game.fight = null;
  game.phase = 'idle';
  if (reason === 'snap') sfx.snap(); else sfx.escape();
  setToast(reason === 'snap' ? 'The line snapped!' : 'It slipped the hook…');
  setMessage(
    reason === 'snap'
      ? 'Too much tension. Ease off while a fish surges.'
      : 'Too much slack. Keep some tension on the line.',
    3,
  );
}

function updateFight(dt) {
  const fight = game.fight;
  if (!fight) return;
  fight.struggle += dt * (5 + fight.species.fight * 2);

  // Surges: telegraphed by the fish flashing and the water boiling.
  fight.surgeTimer -= dt;
  if (fight.surging > 0) fight.surging -= dt;
  if (fight.surgeTimer <= 0 && fight.stamina > 0.12) {
    fight.surging = rand(0.7, 1.25);
    fight.surgeTimer = rand(1.7, 3.1) / (0.7 + fight.species.fight * 0.35);
    splash(fight.x, WATER_Y, 8);
    sfx.surge();
  }
  const surging = fight.surging > 0;
  const strength = fight.species.fight * (0.35 + fight.stamina * 0.85);

  if (fight.reeling) {
    const reelSpeed = (86 + rodLevel() * 16) * (surging ? 0.32 : 1);
    fight.x -= reelSpeed * dt;
    const tensionGain = (13 + strength * 7.5 + (surging ? 22 : 0))
      / (1 + lineLevel() * 0.28);
    fight.tension += tensionGain * dt;
    if (fight.tension > 26 && fight.tension < 86) {
      fight.stamina = Math.max(0, fight.stamina - dt * 0.12);
    }
    game.reelClickTimer -= dt;
    if (game.reelClickTimer <= 0) {
      game.reelClickTimer = 0.09;
      sfx.reelClick();
    }
  } else {
    fight.tension -= 34 * dt;
    // A rested fish takes line back, faster while it surges.
    fight.x += (9 + strength * 7) * (surging ? 2.5 : 1) * dt;
    fight.stamina = Math.min(1.4, fight.stamina + dt * 0.016);
  }
  fight.x = clamp(fight.x, CATCH_X - 6, 1240);
  fight.tension = clamp(fight.tension, 0, 100);
  fight.y = WATER_Y + 34 + fight.species.depth * 66
    + Math.sin(fight.struggle) * 13
    - (surging ? 16 : 0);

  // Danger at both ends of the gauge.
  if (fight.tension >= 99) {
    fight.snapTimer += dt;
    if (fight.snapTimer > 0.55 + lineLevel() * 0.22) {
      loseFish('snap');
      return;
    }
  } else {
    fight.snapTimer = Math.max(0, fight.snapTimer - dt * 2);
  }
  if (fight.tension < 7 && !fight.reeling) {
    fight.slackTimer += dt;
    if (fight.slackTimer > 2.4) {
      loseFish('slack');
      return;
    }
  } else {
    fight.slackTimer = Math.max(0, fight.slackTimer - dt * 2);
  }

  if (fight.x <= CATCH_X) finishCatch();
}

function buyUpgrade(index) {
  const upgrade = UPGRADES[index];
  const level = game.upgrades[upgrade.id];
  if (level >= upgrade.prices.length) {
    sfx.denied();
    setToast(`${upgrade.name} is already the finest on the lake.`);
    return;
  }
  const price = upgrade.prices[level];
  if (game.coins < price) {
    sfx.denied();
    setToast(`Not enough coins — ${upgrade.name} costs ${price}.`);
    return;
  }
  game.coins -= price;
  game.upgrades[upgrade.id] += 1;
  sfx.buy();
  setToast(`${upgrade.name} improved to level ${level + 1}!`);
  say(`Bought ${upgrade.name} level ${level + 1} for ${price} coins.`);
}

function endDay() {
  game.phase = 'dayend';
  game.bobber = null;
  game.target = null;
  game.fight = null;
  sfx.dayEnd();
  say(`Day ${game.day} over. ${game.dayCatches} fish, ${game.dayEarnings} coins.`);
}

function update(dt) {
  game.time += dt;
  if (game.messageTimer > 0) game.messageTimer -= dt;
  if (game.toastTimer > 0) game.toastTimer -= dt;

  const fishing = ['idle', 'charging', 'casting', 'waiting', 'bite', 'reeling', 'caught']
    .includes(game.phase);
  if (fishing && !shotMode) {
    game.dayClock += dt;
    if (game.dayClock >= DAY_SECONDS && game.phase !== 'reeling' && game.phase !== 'caught') {
      endDay();
    }
  }

  // Birds cross the sky now and then, whatever the phase.
  game.birdTimer -= dt;
  if (game.birdTimer <= 0) {
    game.birdTimer = rand(7, 15);
    game.birds.push({ x: -40, y: rand(60, 150), speed: rand(38, 62), phase: rand(0, 6) });
    if (game.weather === 'clear') sfx.bird();
  }
  for (const bird of game.birds) {
    bird.x += bird.speed * dt;
    bird.phase += dt * 9;
  }
  game.birds = game.birds.filter((b) => b.x < W + 50);

  updateAmbientFish(dt);
  updateParticles(dt);

  if (game.phase === 'charging') {
    game.charge += game.chargeDir * dt * 0.85;
    if (game.charge >= 1) { game.charge = 1; game.chargeDir = -1; }
    if (game.charge <= 0) { game.charge = 0; game.chargeDir = 1; }
  }

  if (game.phase === 'casting' && game.bobber) {
    const bobber = game.bobber;
    bobber.vy += 900 * dt;
    bobber.x += bobber.vx * dt;
    bobber.y += bobber.vy * dt;
    if (bobber.y >= WATER_Y && bobber.vy > 0) landBobber();
  }

  if (game.phase === 'waiting') {
    game.biteTimer -= dt;
    game.nibbleTimer -= dt;
    if (game.bobber) game.bobber.dip = Math.max(0, game.bobber.dip - dt * 3);
    if (game.nibbleTimer <= 0 && game.biteTimer > 0.7) {
      game.nibbleTimer = rand(0.8, 1.7);
      if (game.bobber) game.bobber.dip = 0.55;
      game.ripples.push({ x: game.bobber.x, y: WATER_Y + 3, radius: 4, age: 0, life: 1 });
      sfx.nibble();
    }
    if (game.biteTimer <= 0) startBite();
  }

  if (game.phase === 'bite') {
    game.biteTimer -= dt;
    if (game.biteTimer <= 0) missBite('Too slow — it took the bait and left.');
  }

  if (game.phase === 'reeling') updateFight(dt);
  if (game.phase === 'caught' && game.caughtCard) game.caughtCard.age += dt;
}

// ----------------------------------------------------------------- drawing
function hexRgb(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function mixColor(a, b, t) {
  const ca = hexRgb(a);
  const cb = hexRgb(b);
  const c = ca.map((v, i) => Math.round(lerp(v, cb[i], clamp(t, 0, 1))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

// Dawn, noon and dusk palettes; the day slides through them.
const SKY = [
  { top: '#7d6ba8', mid: '#e8907c', low: '#ffd9a0', water: '#3d6b7a', deep: '#1d3a4a', hill: '#5d5a7d' },
  { top: '#4a90c4', mid: '#8fc7e8', low: '#dff2f7', water: '#2e7d96', deep: '#17455c', hill: '#5d8a6b' },
  { top: '#3b3a6b', mid: '#b85c70', low: '#ffb37c', water: '#33566b', deep: '#14283a', hill: '#453f5e' },
];

function palette() {
  const t = dayFraction();
  if (t < 0.5) {
    const k = t * 2;
    return Object.fromEntries(
      Object.keys(SKY[0]).map((key) => [key, mixColor(SKY[0][key], SKY[1][key], k)]),
    );
  }
  const k = (t - 0.5) * 2;
  return Object.fromEntries(
    Object.keys(SKY[1]).map((key) => [key, mixColor(SKY[1][key], SKY[2][key], k)]),
  );
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(str, x, y, { size = 18, color = '#fff', align = 'left', weight = 600, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

function drawSky(pal) {
  const grad = ctx.createLinearGradient(0, 0, 0, WATER_Y);
  grad.addColorStop(0, pal.top);
  grad.addColorStop(0.62, pal.mid);
  grad.addColorStop(1, pal.low);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, WATER_Y);

  // Sun arcs across the day; at dusk the first stars prick through.
  const t = dayFraction();
  const sunX = lerp(180, 1120, t);
  const sunY = 330 - Math.sin(t * Math.PI) * 235;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 130);
  glow.addColorStop(0, 'rgba(255,236,180,0.85)');
  glow.addColorStop(1, 'rgba(255,236,180,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
  ctx.fillStyle = t > 0.82 ? '#ffb37c' : '#fff3c4';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 30, 0, Math.PI * 2);
  ctx.fill();

  if (t > 0.72) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 46; i += 1) {
      const sx = (i * 173) % W;
      const sy = (i * 97) % 240;
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(game.time * 1.4 + i));
      ctx.globalAlpha = (t - 0.72) * 3 * twinkle * 0.8;
      ctx.fillRect(sx, sy, 2.2, 2.2);
    }
    ctx.globalAlpha = 1;
  }

  // Clouds drift slowly; rain days wear a heavier sky.
  ctx.fillStyle = game.weather === 'rain' ? 'rgba(90,100,120,0.75)' : 'rgba(255,255,255,0.72)';
  for (let i = 0; i < 6; i += 1) {
    const cx = ((i * 263 + game.time * (6 + i * 2)) % (W + 260)) - 130;
    const cy = 52 + (i % 3) * 44;
    for (const [ox, oy, r] of [[0, 0, 34], [36, 6, 26], [-38, 8, 24], [8, -14, 24]]) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Two ridges of hills and a pine shore on the far side.
  ctx.fillStyle = pal.hill;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(0, WATER_Y);
  for (let x = 0; x <= W; x += 80) {
    ctx.lineTo(x, WATER_Y - 118 - Math.sin(x * 0.006 + 2) * 52 - (x % 240 === 0 ? 34 : 0));
  }
  ctx.lineTo(W, WATER_Y);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(0, WATER_Y);
  for (let x = 0; x <= W; x += 64) {
    ctx.lineTo(x, WATER_Y - 52 - Math.sin(x * 0.009) * 26);
  }
  ctx.lineTo(W, WATER_Y);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Pines along the far shore.
  ctx.fillStyle = mixColor('#2e4a3a', '#1c2b3a', dayFraction());
  for (let i = 0; i < 26; i += 1) {
    const px = 330 + i * 37 + (i % 3) * 6;
    const ph = 34 + (i % 4) * 9;
    ctx.beginPath();
    ctx.moveTo(px, WATER_Y - 8);
    ctx.lineTo(px + 9, WATER_Y - 8 - ph);
    ctx.lineTo(px + 18, WATER_Y - 8);
    ctx.closePath();
    ctx.fill();
  }

  for (const bird of game.birds) {
    const flap = Math.sin(bird.phase) * 6;
    ctx.strokeStyle = 'rgba(30,40,55,0.8)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(bird.x - 11, bird.y + flap);
    ctx.quadraticCurveTo(bird.x, bird.y - 4, bird.x + 2, bird.y);
    ctx.quadraticCurveTo(bird.x + 6, bird.y - 4, bird.x + 15, bird.y + flap);
    ctx.stroke();
  }
}

function drawWater(pal) {
  const grad = ctx.createLinearGradient(0, WATER_Y, 0, H);
  grad.addColorStop(0, pal.water);
  grad.addColorStop(0.35, mixColor('#2a5a74', '#1a3448', dayFraction()));
  grad.addColorStop(1, pal.deep);
  ctx.fillStyle = grad;
  ctx.fillRect(0, WATER_Y, W, H - WATER_Y);

  // Sun glitter on the surface.
  const t = dayFraction();
  const sunX = lerp(180, 1120, t);
  ctx.fillStyle = 'rgba(255,240,200,0.5)';
  for (let i = 0; i < 34; i += 1) {
    const gx = sunX + Math.sin(i * 12.9898) * 150;
    const gy = WATER_Y + 4 + (i % 7) * 7;
    const wobble = Math.sin(game.time * 2.4 + i * 1.7) * 7;
    ctx.globalAlpha = 0.16 + 0.3 * Math.abs(Math.sin(game.time + i));
    ctx.fillRect(gx + wobble, gy, 16 + (i % 4) * 7, 2.4);
  }
  ctx.globalAlpha = 1;

  // Surface line with a gentle wave.
  ctx.strokeStyle = 'rgba(235,250,255,0.85)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 16) {
    const y = WATER_Y + Math.sin(x * 0.02 + game.time * 1.8) * 2.2;
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Light shafts and the lakebed: rocks, weed, a sunken rowboat silhouette.
  ctx.fillStyle = 'rgba(190,235,255,0.06)';
  for (let i = 0; i < 5; i += 1) {
    const sx = 430 + i * 180 + Math.sin(game.time * 0.4 + i) * 14;
    ctx.beginPath();
    ctx.moveTo(sx, WATER_Y);
    ctx.lineTo(sx + 54, WATER_Y);
    ctx.lineTo(sx + 120, H);
    ctx.lineTo(sx + 30, H);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(12,30,42,0.55)';
  ctx.beginPath();
  ctx.moveTo(300, H);
  for (let x = 300; x <= W; x += 70) {
    ctx.lineTo(x, H - 26 - Math.abs(Math.sin(x * 0.008)) * 30);
  }
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  // Swaying weed.
  ctx.strokeStyle = 'rgba(70,150,110,0.75)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 22; i += 1) {
    const wx = 380 + i * 41 + (i % 3) * 8;
    const wh = 52 + (i % 5) * 17;
    const sway = Math.sin(game.time * 1.2 + i * 1.3) * 9;
    ctx.beginPath();
    ctx.moveTo(wx, H - 18);
    ctx.quadraticCurveTo(wx + sway * 0.4, H - 18 - wh * 0.6, wx + sway, H - 18 - wh);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';

  // Ripples.
  for (const ripple of game.ripples) {
    const fade = 1 - ripple.age / ripple.life;
    ctx.strokeStyle = `rgba(230,248,255,${0.55 * fade})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(ripple.x, ripple.y, ripple.radius, ripple.radius * 0.26, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (game.weather === 'rain') {
    ctx.strokeStyle = 'rgba(200,225,245,0.4)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 90; i += 1) {
      const rx = (i * 149 + game.time * 260) % (W + 60) - 30;
      const ry = (i * 211 + game.time * 620) % H;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 5, ry + 15);
    }
    ctx.stroke();
  }
}

// One fish, drawn from its species card: body, belly, tail, fin, pattern, eye.
// dir is +1 facing right, -1 facing left; wiggle animates the tail.
function drawFish(species, x, y, dir, scale, wiggle, alpha = 1) {
  const size = species.size * scale;
  const h = size * 0.42;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  ctx.globalAlpha = alpha;

  // Tail.
  const tailSwing = Math.sin(wiggle) * size * 0.1;
  ctx.fillStyle = species.fin;
  ctx.beginPath();
  ctx.moveTo(-size * 0.42, 0);
  ctx.lineTo(-size * 0.72, -h * 0.62 + tailSwing);
  ctx.lineTo(-size * 0.62, tailSwing * 0.4);
  ctx.lineTo(-size * 0.72, h * 0.62 + tailSwing);
  ctx.closePath();
  ctx.fill();

  // Body.
  const bodyGrad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  bodyGrad.addColorStop(0, species.body);
  bodyGrad.addColorStop(0.72, species.body);
  bodyGrad.addColorStop(1, species.belly);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(size * 0.52, 0);
  ctx.quadraticCurveTo(size * 0.3, -h * 0.58, -size * 0.18, -h * 0.5);
  ctx.quadraticCurveTo(-size * 0.5, -h * 0.3, -size * 0.5, 0);
  ctx.quadraticCurveTo(-size * 0.5, h * 0.3, -size * 0.18, h * 0.5);
  ctx.quadraticCurveTo(size * 0.3, h * 0.58, size * 0.52, 0);
  ctx.fill();

  // Dorsal fin.
  ctx.fillStyle = species.fin;
  ctx.beginPath();
  ctx.moveTo(size * 0.16, -h * 0.48);
  ctx.quadraticCurveTo(-size * 0.08, -h * 0.92, -size * 0.3, -h * 0.42);
  ctx.closePath();
  ctx.fill();

  // Pattern, clipped to the body.
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.5, h * 0.54, 0, 0, Math.PI * 2);
  ctx.clip();
  if (species.pattern === 'stripe') {
    ctx.fillStyle = species.fin;
    ctx.globalAlpha = alpha * 0.75;
    ctx.fillRect(-size * 0.5, -h * 0.1, size, h * 0.2);
  } else if (species.pattern === 'bars') {
    ctx.fillStyle = species.fin;
    ctx.globalAlpha = alpha * 0.8;
    for (let i = 0; i < 4; i += 1) {
      ctx.fillRect(size * (0.22 - i * 0.2), -h * 0.6, size * 0.09, h * 1.2);
    }
  } else if (species.pattern === 'spots' || species.pattern === 'shards') {
    ctx.fillStyle = species.fin;
    ctx.globalAlpha = alpha * 0.65;
    for (let i = 0; i < 9; i += 1) {
      const px = size * (0.34 - (i % 3) * 0.3);
      const py = h * (-0.3 + Math.floor(i / 3) * 0.3);
      ctx.beginPath();
      ctx.arc(px, py, size * 0.055, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (species.pattern === 'patches') {
    ctx.fillStyle = species.fin;
    ctx.globalAlpha = alpha * 0.9;
    ctx.beginPath();
    ctx.ellipse(size * 0.18, -h * 0.18, size * 0.2, h * 0.3, 0.4, 0, Math.PI * 2);
    ctx.ellipse(-size * 0.26, h * 0.16, size * 0.16, h * 0.26, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (species.pattern === 'glow' || species.pattern === 'prism' || species.pattern === 'aurora') {
    const glowColors = species.pattern === 'glow'
      ? ['#bfe8d8', '#7fd1b9']
      : ['#e88bb0', '#ffc542', '#7fd1b9', '#5db9e8'];
    glowColors.forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha * 0.55;
      ctx.beginPath();
      ctx.ellipse(size * (0.3 - i * 0.22), Math.sin(wiggle + i) * h * 0.12,
        size * 0.13, h * 0.42, 0.25, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (species.pattern === 'plates') {
    ctx.strokeStyle = species.fin;
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = alpha * 0.8;
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      ctx.arc(size * (0.3 - i * 0.22), 0, h * 0.5, -1.1, 1.1);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Pectoral fin and eye.
  ctx.globalAlpha = alpha;
  ctx.fillStyle = species.fin;
  ctx.beginPath();
  ctx.ellipse(size * 0.14, h * 0.3, size * 0.13, h * 0.2, 0.7 + Math.sin(wiggle) * 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(size * 0.34, -h * 0.14, Math.max(3, size * 0.062), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#17222e';
  ctx.beginPath();
  ctx.arc(size * 0.36, -h * 0.14, Math.max(1.8, size * 0.034), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawDockAndAngler() {
  // The dock: posts into the water, planks, a lantern post, a bucket.
  ctx.fillStyle = '#5d4433';
  for (const px of [36, 140, 244, 296]) {
    ctx.fillRect(px, WATER_Y - 6, 14, 120);
  }
  ctx.fillStyle = '#8a6547';
  ctx.fillRect(0, WATER_Y - 16, DOCK_END, 16);
  ctx.fillStyle = '#75553c';
  for (let x = 8; x < DOCK_END; x += 42) ctx.fillRect(x, WATER_Y - 16, 3, 16);
  ctx.fillStyle = 'rgba(255,220,170,0.18)';
  ctx.fillRect(0, WATER_Y - 16, DOCK_END, 4);

  // Lantern post: brighter with the Bright Lantern upgrade, lit at dusk.
  const lx = 52;
  ctx.fillStyle = '#4a3628';
  ctx.fillRect(lx, WATER_Y - 128, 8, 112);
  ctx.fillRect(lx, WATER_Y - 128, 34, 7);
  const lit = dayFraction() > 0.62 || game.phase === 'title';
  if (lit) {
    const radius = 66 + lanternLevel() * 26;
    const glow = ctx.createRadialGradient(lx + 30, WATER_Y - 104, 4, lx + 30, WATER_Y - 104, radius);
    glow.addColorStop(0, 'rgba(255,205,110,0.75)');
    glow.addColorStop(1, 'rgba(255,205,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx + 30 - radius, WATER_Y - 104 - radius, radius * 2, radius * 2);
  }
  ctx.fillStyle = '#2e2a33';
  roundRect(lx + 20, WATER_Y - 122, 20, 30, 4);
  ctx.fill();
  ctx.fillStyle = lit ? '#ffd98a' : '#9db4c4';
  roundRect(lx + 24, WATER_Y - 118, 12, 20, 3);
  ctx.fill();

  // Bucket with the day's catch peeking out once you have one.
  ctx.fillStyle = '#7d8a99';
  ctx.beginPath();
  ctx.moveTo(120, WATER_Y - 16);
  ctx.lineTo(128, WATER_Y - 46);
  ctx.lineTo(160, WATER_Y - 46);
  ctx.lineTo(168, WATER_Y - 16);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5d6b7a';
  ctx.fillRect(126, WATER_Y - 50, 36, 6);
  if (game.dayCatches > 0) {
    drawFish(SPECIES[1], 144, WATER_Y - 52, 1, 0.55, game.time * 6);
  }

  // The angler: hat, coat, boots, and arms that hold the rod.
  const ax = game.anglerX;
  const ay = WATER_Y - 16; // feet on the planks
  const bob = Math.sin(game.time * 1.8) * 1.6;
  ctx.fillStyle = '#3a3f4a'; // boots and legs
  ctx.fillRect(ax - 11, ay - 34, 9, 34);
  ctx.fillRect(ax + 3, ay - 34, 9, 34);
  ctx.fillStyle = '#2b2f38';
  ctx.fillRect(ax - 13, ay - 6, 14, 6);
  ctx.fillRect(ax + 2, ay - 6, 14, 6);
  ctx.fillStyle = '#c65d3d'; // coat
  roundRect(ax - 16, ay - 86 + bob, 34, 56, 9);
  ctx.fill();
  ctx.fillStyle = '#a84c30';
  ctx.fillRect(ax - 16, ay - 44 + bob, 34, 7); // belt
  ctx.fillStyle = '#f2c49b'; // head
  ctx.beginPath();
  ctx.arc(ax + 2, ay - 100 + bob, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8b64c'; // hat
  ctx.beginPath();
  ctx.ellipse(ax + 2, ay - 110 + bob, 24, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  roundRect(ax - 11, ay - 128 + bob, 26, 19, 6);
  ctx.fill();
  ctx.fillStyle = '#17222e'; // eye, looking at the water
  ctx.beginPath();
  ctx.arc(ax + 10, ay - 100 + bob, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Rod and arms.
  const tip = rodTip();
  ctx.strokeStyle = '#6b4a2f';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tip.handX - 14, tip.handY + 16);
  const bend = game.phase === 'reeling' && game.fight
    ? game.fight.tension * 0.14 : 0;
  ctx.quadraticCurveTo(
    (tip.handX + tip.x) / 2, (tip.handY + tip.y) / 2 - 8 + bend,
    tip.x, tip.y + bend,
  );
  ctx.stroke();
  ctx.strokeStyle = '#c65d3d';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(ax + 12, ay - 74 + bob);
  ctx.lineTo(tip.handX, tip.handY + 6);
  ctx.stroke();
  ctx.lineCap = 'butt';
  return { tipX: tip.x, tipY: tip.y + bend };
}

function drawLineAndBobber(tipX, tipY) {
  ctx.strokeStyle = 'rgba(245,250,255,0.9)';
  ctx.lineWidth = 1.8;

  if (game.phase === 'casting' && game.bobber) {
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(
      (tipX + game.bobber.x) / 2, Math.min(tipY, game.bobber.y) - 26,
      game.bobber.x, game.bobber.y,
    );
    ctx.stroke();
    drawBobber(game.bobber.x, game.bobber.y, 0);
  } else if ((game.phase === 'waiting' || game.phase === 'bite') && game.bobber) {
    const dip = game.bobber.dip * 12;
    const bobY = WATER_Y + Math.sin(game.time * 2.2) * 2 + dip;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(
      (tipX + game.bobber.x) / 2, (tipY + bobY) / 2 + 34,
      game.bobber.x, bobY - 8,
    );
    ctx.stroke();
    drawBobber(game.bobber.x, bobY, game.bobber.dip);
    if (game.phase === 'bite') {
      // The strike window, impossible to miss.
      const pulse = 1 + Math.sin(game.time * 14) * 0.16;
      ctx.save();
      ctx.translate(game.bobber.x, WATER_Y - 64);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = '#ffc542';
      ctx.beginPath();
      ctx.arc(0, 0, 27, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#8a5a12';
      ctx.lineWidth = 3;
      ctx.stroke();
      text('!', 0, 2, { size: 38, color: '#5d3d08', align: 'center', weight: 900 });
      ctx.restore();
    }
  } else if (game.phase === 'reeling' && game.fight) {
    const fight = game.fight;
    const danger = fight.tension > 84;
    ctx.strokeStyle = danger
      ? `rgba(255,${90 + Math.sin(game.time * 20) * 40},80,0.95)`
      : 'rgba(245,250,255,0.95)';
    ctx.lineWidth = danger ? 2.6 : 2;
    const sag = clamp(46 - fight.tension * 0.55, 0, 46);
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(
      (tipX + fight.x) / 2, (tipY + fight.y) / 2 + sag,
      fight.x + fight.species.size * 0.42, fight.y - 4,
    );
    ctx.stroke();
  }
}

function drawBobber(x, y, dip) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#e84c3d';
  ctx.beginPath();
  ctx.arc(0, 0, 9, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#f7f3e8';
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI);
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,40,55,0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#2e2a33';
  ctx.fillRect(-1.6, -17 + dip * 4, 3.2, 9);
  ctx.restore();
}

function drawParticles() {
  for (const p of game.particles) {
    ctx.globalAlpha = clamp(1 - p.age / p.life, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Fireflies gather as the light goes.
  if (dayFraction() > 0.68) {
    for (let i = 0; i < 16; i += 1) {
      const fx = 120 + ((i * 211 + Math.sin(game.time * 0.7 + i * 2.4) * 60 + W) % (W - 160));
      const fy = WATER_Y - 30 - ((i * 67) % 130) + Math.cos(game.time * 1.1 + i) * 12;
      ctx.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(game.time * 1.6 + i * 1.9));
      ctx.fillStyle = '#ffe89a';
      ctx.beginPath();
      ctx.arc(fx, fy, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function panel(x, y, w, h, alpha = 0.88) {
  ctx.save();
  ctx.shadowColor = 'rgba(8,18,28,0.45)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = `rgba(18,32,44,${alpha})`;
  roundRect(x, y, w, h, 16);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(190,225,245,0.35)';
  ctx.lineWidth = 1.6;
  roundRect(x, y, w, h, 16);
  ctx.stroke();
}

function coinIcon(x, y, r = 10) {
  ctx.fillStyle = '#ffc542';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#c98f1b';
  ctx.lineWidth = 2;
  ctx.stroke();
  text('c', x, y + 1, { size: r * 1.15, color: '#8a5a12', align: 'center', weight: 900 });
}

function drawHud() {
  // Top-left: day, clock, weather. Top-right: coins and the day's tally.
  panel(18, 16, 318, 64, 0.72);
  const weatherLabel = { clear: 'Clear', breeze: 'Breeze', rain: 'Rain' }[game.weather];
  text(`Day ${game.day} · ${clockLabel()} · ${weatherLabel}`, 38, 38, { size: 20, weight: 800 });
  // Daylight bar with a sun marker.
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRect(38, 58, 278, 8, 4);
  ctx.fill();
  ctx.fillStyle = '#ffc542';
  roundRect(38, 58, 278 * dayFraction(), 8, 4);
  ctx.fill();

  panel(W - 356, 16, 338, 64, 0.72);
  coinIcon(W - 322, 38, 12);
  text(`${game.coins}`, W - 302, 39, { size: 24, weight: 900 });
  text(
    `Today: ${game.dayCatches} fish · ${game.dayEarnings}/${DAY_QUOTA} quota`,
    W - 322, 64, { size: 16, color: '#cfe6f2' },
  );
  if (game.dayEarnings >= DAY_QUOTA) {
    text('Quota met!', W - 40, 39, { size: 17, color: '#7fd18a', align: 'right', weight: 800 });
  }

  // Message line, bottom centre.
  if (game.messageTimer > 0 && game.message) {
    ctx.font = '600 19px system-ui, sans-serif';
    const w = Math.min(W - 120, ctx.measureText(game.message).width + 44);
    panel((W - w) / 2, H - 62, w, 44, 0.78);
    text(game.message, W / 2, H - 39, { size: 19, align: 'center' });
  }
  if (game.toastTimer > 0 && game.toast) {
    text(game.toast, W / 2, 112, {
      size: 26, align: 'center', weight: 900, color: '#ffd98a',
      alpha: clamp(game.toastTimer, 0, 1),
    });
  }

  // Context hint, bottom-left.
  const hints = {
    idle: 'Hold Space / mouse to charge a cast · B shop · L log',
    charging: 'Release to cast — farther water, stranger fish',
    waiting: 'Wait for the bite… A/D shuffles along the dock',
    bite: 'Strike now!',
    reeling: 'Hold to reel · release on a surge',
    caught: 'Press Space or click to keep fishing',
  };
  if (hints[game.phase]) {
    text(hints[game.phase], 24, H - 24, { size: 15, color: 'rgba(235,248,255,0.85)' });
  }
  text(isMuted() ? 'M unmute' : 'M mute · P pause', W - 24, H - 24, {
    size: 15, color: 'rgba(235,248,255,0.7)', align: 'right',
  });
}

function drawChargeBar() {
  if (game.phase !== 'charging') return;
  const x = game.anglerX - 70;
  const y = WATER_Y - 196;
  panel(x - 12, y - 34, 184, 64, 0.8);
  text('CAST POWER', x + 80, y - 16, { size: 14, align: 'center', color: '#cfe6f2', weight: 800 });
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  roundRect(x, y, 160, 16, 8);
  ctx.fill();
  const grad = ctx.createLinearGradient(x, 0, x + 160, 0);
  grad.addColorStop(0, '#7fd18a');
  grad.addColorStop(0.62, '#ffc542');
  grad.addColorStop(1, '#e84c3d');
  ctx.fillStyle = grad;
  roundRect(x, y, 160 * game.charge, 16, 8);
  ctx.fill();
  // Zone ticks: shallows, mid-water, the far deep.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (const t of [0.34, 0.68]) ctx.fillRect(x + 160 * t, y - 3, 2, 22);
}

function drawFightGauges() {
  if (game.phase !== 'reeling' || !game.fight) return;
  const fight = game.fight;
  const x = 398;
  const y = 96;
  const w = 482;
  panel(x - 18, y - 40, w + 36, 104, 0.82);
  text(
    fight.surging > 0 ? 'IT SURGES — EASE OFF!' : 'Reeling…',
    x + w / 2, y - 20,
    { size: 19, align: 'center', weight: 900, color: fight.surging > 0 ? '#ff9a7c' : '#eaf6fc' },
  );

  // Tension gauge with its green keeping-zone.
  text('TENSION', x, y + 6, { size: 13, color: '#cfe6f2', weight: 800 });
  const gx = x + 86;
  const gw = w - 86;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(gx, y - 4, gw, 20, 9);
  ctx.fill();
  ctx.fillStyle = 'rgba(127,209,138,0.55)';
  ctx.fillRect(gx + gw * 0.26, y - 4, gw * 0.6, 20);
  ctx.fillStyle = 'rgba(232,76,61,0.65)';
  ctx.fillRect(gx + gw * 0.86, y - 4, gw * 0.14, 20);
  const tensionColor = fight.tension > 86 ? '#e84c3d' : fight.tension < 12 ? '#5db9e8' : '#ffc542';
  ctx.fillStyle = tensionColor;
  roundRect(gx, y - 4, gw * (fight.tension / 100), 20, 9);
  ctx.fill();
  if (fight.slackTimer > 0.4) {
    text('SLACK!', gx + 8, y + 6, { size: 14, weight: 900, color: '#bfe8ff' });
  }
  if (fight.snapTimer > 0.05) {
    text('SNAPPING!', gx + gw - 8, y + 6, { size: 14, weight: 900, color: '#fff', align: 'right' });
  }

  // Distance to the dock, and the fish tiring.
  text('DISTANCE', x, y + 38, { size: 13, color: '#cfe6f2', weight: 800 });
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(gx, y + 28, gw, 14, 7);
  ctx.fill();
  const progress = clamp(1 - (fight.x - CATCH_X) / 820, 0, 1);
  ctx.fillStyle = '#5db9e8';
  roundRect(gx, y + 28, gw * progress, 14, 7);
  ctx.fill();
  drawFish(fight.species, gx + gw * progress, y + 35, -1, 0.42, game.time * 9);
  text(
    fight.stamina < 0.18 ? 'It is tiring…' : `A ${RARITY_NAMES[fight.species.rarity].toLowerCase()} fight`,
    x + w, y + 56,
    { size: 14, color: RARITY_COLORS[fight.species.rarity], align: 'right', weight: 700 },
  );
}

function drawTitle() {
  if (game.phase !== 'title') return;
  ctx.fillStyle = 'rgba(10,22,34,0.34)';
  ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 360, 96, 720, 392, 0.9);
  text('LANTERN TIDE', W / 2, 168, { size: 64, align: 'center', weight: 900, color: '#ffd98a' });
  text('a fishing game of dawns, dusk and deep water', W / 2, 214, {
    size: 20, align: 'center', color: '#cfe6f2',
  });
  const lines = [
    'Hold Space or the mouse to charge a cast, release to throw.',
    'When the bobber plunges and the ! appears, strike at once.',
    'Hold to reel — but ease off when the fish surges, and never',
    'let the line go slack or sing too tight, or it is gone.',
    'Sell your catch, fill the log, and better your tackle at',
    'the dock shop. Meet the quota before the light fails.',
  ];
  lines.forEach((line, i) => {
    text(line, W / 2, 262 + i * 30, { size: 19, align: 'center', color: '#eaf6fc' });
  });
  const pulse = 0.75 + Math.sin(game.time * 3.2) * 0.25;
  text('Press Enter or click to start Day 1', W / 2, 462, {
    size: 23, align: 'center', weight: 900, color: '#7fd18a', alpha: pulse,
  });
}

function drawCaughtCard() {
  if (game.phase !== 'caught' || !game.caughtCard) return;
  const card = game.caughtCard;
  const species = card.species;
  const pop = clamp(card.age * 3.2, 0, 1);
  const scale = 0.82 + 0.18 * pop;
  ctx.save();
  ctx.translate(W / 2, 300);
  ctx.scale(scale, scale);
  ctx.translate(-W / 2, -300);
  panel(W / 2 - 300, 128, 600, 344, 0.93);
  text(
    card.isNew ? 'NEW SPECIES!' : 'CAUGHT!',
    W / 2, 168,
    { size: 26, align: 'center', weight: 900, color: RARITY_COLORS[species.rarity] },
  );
  // The fish itself, big and pleased with itself.
  ctx.save();
  ctx.translate(W / 2, 246);
  ctx.rotate(Math.sin(game.time * 2.4) * 0.05);
  drawFish(species, 0, 0, 1, 1.9, game.time * 7);
  ctx.restore();
  text(species.name, W / 2, 330, { size: 36, align: 'center', weight: 900 });
  const stars = '★'.repeat(species.rarity + 1) + '☆'.repeat(4 - species.rarity);
  text(`${RARITY_NAMES[species.rarity]}  ${stars}`, W / 2, 364, {
    size: 19, align: 'center', color: RARITY_COLORS[species.rarity], weight: 800,
  });
  text(
    `${card.weight.toFixed(2)} kg${card.isRecord && !card.isNew ? ' — a personal record!' : ''}`,
    W / 2 - 120, 404, { size: 21, align: 'center' },
  );
  coinIcon(W / 2 + 62, 404, 12);
  text(`+${card.value} coins`, W / 2 + 82, 405, { size: 21, weight: 800, color: '#ffd98a' });
  text(species.note, W / 2, 438, { size: 16, align: 'center', color: '#cfe6f2' });
  ctx.restore();
  text('Space / click to keep fishing · B shop · L log', W / 2, 510, {
    size: 17, align: 'center', color: 'rgba(235,248,255,0.9)',
  });
}

function drawShop() {
  if (game.phase !== 'shop') return;
  ctx.fillStyle = 'rgba(10,22,34,0.45)';
  ctx.fillRect(0, 0, W, H);
  panel(190, 84, 900, 528, 0.95);
  text('THE DOCK SHOP', 250, 132, { size: 34, weight: 900, color: '#ffd98a' });
  text('Better tackle, stranger fish. Keys 1–4 or click to buy.', 250, 168, {
    size: 17, color: '#cfe6f2',
  });
  coinIcon(928, 132, 13);
  text(`${game.coins} coins`, 950, 133, { size: 22, weight: 900 });

  UPGRADES.forEach((upgrade, i) => {
    const y = 196 + i * 96;
    const level = game.upgrades[upgrade.id];
    const maxed = level >= upgrade.prices.length;
    const price = maxed ? null : upgrade.prices[level];
    const affordable = !maxed && game.coins >= price;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(230, y, 820, 84, 12);
    ctx.fill();
    text(`${i + 1}`, 262, y + 42, { size: 22, weight: 900, color: '#8fc7e8', align: 'center' });
    text(upgrade.name, 296, y + 28, { size: 23, weight: 800 });
    text(upgrade.blurb, 296, y + 56, { size: 16, color: '#cfe6f2' });
    // Level pips.
    for (let pip = 0; pip < 3; pip += 1) {
      ctx.fillStyle = pip < level ? '#ffc542' : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(678 + pip * 30, y + 42, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    const bx = 800;
    ctx.fillStyle = maxed ? 'rgba(127,209,138,0.3)' : affordable ? '#2e7d4f' : 'rgba(255,255,255,0.14)';
    roundRect(bx, y + 16, 220, 52, 10);
    ctx.fill();
    if (maxed) {
      text('FINEST ON THE LAKE', bx + 110, y + 42, {
        size: 16, align: 'center', weight: 900, color: '#bfe8c8',
      });
    } else {
      coinIcon(bx + 52, y + 42, 11);
      text(`Buy · ${price}`, bx + 122, y + 43, {
        size: 20, align: 'center', weight: 900,
        color: affordable ? '#ffffff' : 'rgba(255,255,255,0.55)',
      });
      game.buttons.push({ x: bx, y: y + 16, w: 220, h: 52, action: () => buyUpgrade(i) });
    }
  });
  text('B or Esc to return to the water', W / 2, 590, {
    size: 17, align: 'center', color: 'rgba(235,248,255,0.85)',
  });
}

function drawLog() {
  if (game.phase !== 'log') return;
  ctx.fillStyle = 'rgba(10,22,34,0.45)';
  ctx.fillRect(0, 0, W, H);
  panel(140, 64, 1000, 568, 0.95);
  const found = SPECIES.filter((s) => game.log[s.id].count > 0).length;
  text('THE FISHING LOG', 200, 112, { size: 34, weight: 900, color: '#ffd98a' });
  text(
    `${found} of ${SPECIES.length} species · ${game.totalCatches} fish landed all told`,
    200, 148, { size: 17, color: '#cfe6f2' },
  );
  if (game.bestCatch) {
    text(
      `Best so far: ${game.bestCatch.species.name}, ${game.bestCatch.weight.toFixed(2)} kg (${game.bestCatch.value} coins)`,
      1080, 112, { size: 17, align: 'right', color: '#ffd98a', weight: 700 },
    );
  }

  SPECIES.forEach((species, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 176 + col * 322;
    const y = 176 + row * 108;
    const entry = game.log[species.id];
    const known = entry.count > 0;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(x, y, 302, 96, 12);
    ctx.fill();
    if (known) {
      drawFish(species, x + 74, y + 44, 1, 0.92, game.time * 5 + i);
      text(species.name, x + 142, y + 26, { size: 18, weight: 800 });
      text(RARITY_NAMES[species.rarity], x + 142, y + 50, {
        size: 14, color: RARITY_COLORS[species.rarity], weight: 800,
      });
      text(`×${entry.count} · best ${entry.best.toFixed(2)} kg`, x + 142, y + 74, {
        size: 15, color: '#cfe6f2',
      });
    } else {
      // A silhouette and a rumour: something is down there.
      drawFish(species, x + 74, y + 44, 1, 0.92, game.time * 3 + i, 0.16);
      text('???', x + 142, y + 26, { size: 18, weight: 800, color: 'rgba(255,255,255,0.55)' });
      const home = ['the shallows', 'mid-water', 'the far deep'][species.zone];
      text(`Rumoured in ${home}`, x + 142, y + 52, {
        size: 14, color: 'rgba(207,230,242,0.7)',
      });
      text(RARITY_NAMES[species.rarity], x + 142, y + 74, {
        size: 14, color: RARITY_COLORS[species.rarity], weight: 700, alpha: 0.8,
      });
    }
  });
  text('L or Esc to return to the water', W / 2, 606, {
    size: 17, align: 'center', color: 'rgba(235,248,255,0.85)',
  });
}

function drawDayEnd() {
  if (game.phase !== 'dayend') return;
  ctx.fillStyle = 'rgba(10,18,34,0.5)';
  ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 330, 120, 660, 420, 0.95);
  const met = game.dayEarnings >= DAY_QUOTA;
  text(`DAY ${game.day} — DUSK`, W / 2, 182, {
    size: 40, align: 'center', weight: 900, color: '#ffb37c',
  });
  text(
    met ? 'The village eats well tonight. Quota met!' : 'The lanterns come on. Tomorrow, then.',
    W / 2, 228, { size: 19, align: 'center', color: '#cfe6f2' },
  );
  const rows = [
    ['Fish landed', `${game.dayCatches}`],
    ['Coins earned today', `${game.dayEarnings} / ${DAY_QUOTA} quota`],
    ['Coins in pocket', `${game.coins}`],
    ['Species in the log', `${SPECIES.filter((s) => game.log[s.id].count > 0).length} of ${SPECIES.length}`],
  ];
  if (game.bestCatch) {
    rows.push(['Best catch ever', `${game.bestCatch.species.name} · ${game.bestCatch.weight.toFixed(2)} kg`]);
  }
  rows.forEach(([label, value], i) => {
    const y = 282 + i * 42;
    text(label, W / 2 - 250, y, { size: 19, color: '#cfe6f2' });
    text(value, W / 2 + 250, y, { size: 20, align: 'right', weight: 800 });
  });
  const pulse = 0.75 + Math.sin(game.time * 3.2) * 0.25;
  text(`Press Enter or click for Day ${game.day + 1}`, W / 2, 502, {
    size: 22, align: 'center', weight: 900, color: '#7fd18a', alpha: pulse,
  });
}

function drawPaused() {
  if (game.phase !== 'paused') return;
  ctx.fillStyle = 'rgba(10,22,34,0.5)';
  ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 250, 240, 500, 220, 0.95);
  text('PAUSED', W / 2, 306, { size: 40, align: 'center', weight: 900, color: '#ffd98a' });
  text('The lake waits. P or Esc to resume.', W / 2, 356, {
    size: 18, align: 'center', color: '#cfe6f2',
  });
  text('B shop · L log · M mute', W / 2, 396, {
    size: 17, align: 'center', color: '#cfe6f2',
  });
}

function draw() {
  game.buttons = [];
  const pal = palette();
  drawSky(pal);

  // Ambient fish under the surface, then the hooked one fighting.
  drawWater(pal);
  for (const fish of game.fish) {
    if (game.phase === 'reeling' && fish === game.target) continue;
    const alpha = fish === game.target ? 0.95 : 0.72;
    drawFish(fish.species, fish.x, fish.y, fish.dir, fish.scale, fish.phase * 3, alpha);
  }
  if (game.phase === 'reeling' && game.fight) {
    const fight = game.fight;
    const flash = fight.surging > 0 && Math.sin(game.time * 16) > 0;
    drawFish(
      fight.species, fight.x, fight.y, -1,
      1.05 + fight.weight * 0.05, fight.struggle * 2.2,
    );
    if (flash) {
      ctx.strokeStyle = 'rgba(255,154,124,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(fight.x, fight.y, fight.species.size * 0.62, fight.species.size * 0.3, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  const { tipX, tipY } = drawDockAndAngler();
  drawLineAndBobber(tipX, tipY);
  drawParticles();

  if (game.phase !== 'title') drawHud();
  drawChargeBar();
  drawFightGauges();
  drawTitle();
  drawCaughtCard();
  drawShop();
  drawLog();
  drawDayEnd();
  drawPaused();
}

// ------------------------------------------------------------------- input
const keys = new Set();
let pointerHeld = false;

function pressAction() {
  unlockAudio();
  switch (game.phase) {
    case 'title':
      seed = Math.floor(Math.random() * 1e9);
      startDay();
      break;
    case 'idle':
      beginCharge();
      break;
    case 'waiting':
      // Striking at shadows: the fish startles and the bait is gone.
      missBite('Too eager — you struck at a nibble.');
      break;
    case 'bite':
      hookFish();
      break;
    case 'reeling':
      if (game.fight) game.fight.reeling = true;
      break;
    case 'caught':
      game.caughtCard = null;
      game.phase = 'idle';
      setMessage('Cast again — the light will not wait.', 2.4);
      break;
    case 'dayend':
      game.day += 1;
      startDay();
      break;
    default:
      break;
  }
}

function releaseAction() {
  if (game.phase === 'charging') releaseCast();
  if (game.phase === 'reeling' && game.fight) game.fight.reeling = false;
}

function openPanel(phase) {
  if (['idle', 'caught', 'paused'].includes(game.phase)) {
    game.phaseBeforePause = game.phase === 'paused' ? game.phaseBeforePause : 'idle';
    game.phase = phase;
    game.caughtCard = null;
    sfx.uiClick();
  } else {
    setToast('Finish with this fish first!');
  }
}

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
    event.preventDefault();
  }
  if (event.repeat) return;
  keys.add(key);
  unlockAudio();

  if (key === 'm') {
    setToast(toggleMute() ? 'Sound off' : 'Sound on');
    return;
  }
  if (key === 'p' || (key === 'escape' && game.phase === 'paused')) {
    if (game.phase === 'paused') {
      game.phase = game.phaseBeforePause;
    } else if (!['title', 'dayend', 'shop', 'log'].includes(game.phase)) {
      game.phaseBeforePause = game.phase;
      game.phase = 'paused';
      if (game.fight) game.fight.reeling = false;
    }
    return;
  }
  if (key === 'escape' && (game.phase === 'shop' || game.phase === 'log')) {
    game.phase = 'idle';
    return;
  }
  if (key === 'b') {
    if (game.phase === 'shop') game.phase = 'idle';
    else openPanel('shop');
    return;
  }
  if (key === 'l') {
    if (game.phase === 'log') game.phase = 'idle';
    else openPanel('log');
    return;
  }
  if (game.phase === 'shop' && ['1', '2', '3', '4'].includes(key)) {
    buyUpgrade(Number(key) - 1);
    return;
  }
  if (key === 'enter' && (game.phase === 'title' || game.phase === 'dayend')) {
    pressAction();
    return;
  }
  if (key === ' ') pressAction();
});

window.addEventListener('keyup', (event) => {
  const key = event.key.toLowerCase();
  keys.delete(key);
  if (key === ' ') releaseAction();
});

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / W, rect.height / H);
  const offsetX = (rect.width - W * scale) / 2;
  const offsetY = (rect.height - H * scale) / 2;
  return {
    x: (event.clientX - rect.left - offsetX) / scale,
    y: (event.clientY - rect.top - offsetY) / scale,
  };
}

canvas.addEventListener('pointerdown', (event) => {
  unlockAudio();
  const point = canvasPoint(event);
  for (const button of game.buttons) {
    if (point.x >= button.x && point.x <= button.x + button.w
      && point.y >= button.y && point.y <= button.y + button.h) {
      button.action();
      return;
    }
  }
  if (game.phase === 'shop' || game.phase === 'log' || game.phase === 'paused') return;
  pointerHeld = true;
  pressAction();
});

window.addEventListener('pointerup', () => {
  if (pointerHeld) {
    pointerHeld = false;
    releaseAction();
  }
});

function updateMovement(dt) {
  if (!['idle', 'waiting'].includes(game.phase)) return;
  let move = 0;
  if (keys.has('a') || keys.has('arrowleft')) move -= 1;
  if (keys.has('d') || keys.has('arrowright')) move += 1;
  game.anglerX = clamp(game.anglerX + move * 130 * dt, 176, 272);
}

// ------------------------------------------------------------- screenshot
// ?shot=start|reel|catch|shop&seed=N stages a real moment of the game —
// the same states and code paths a player reaches — so the entry's
// screenshots can be taken from the running game in a browser.
function stageShot() {
  if (!shotMode) return;
  spawnAmbientFish();
  game.coins = 186;
  game.day = 2;
  game.dayEarnings = 214;
  game.dayCatches = 7;
  game.totalCatches = 19;
  game.upgrades = { rod: 1, lure: 1, line: 0, lantern: 1 };
  const seedLog = [
    ['minnow', 5, 0.44], ['darter', 4, 0.71], ['carp', 3, 2.31],
    ['perch', 3, 1.18], ['koi', 2, 2.86], ['trout', 1, 1.64],
    ['eel', 1, 2.12],
  ];
  for (const [id, count, best] of seedLog) game.log[id] = { count, best };
  game.bestCatch = { species: SPECIES[4], weight: 2.86, value: 74 };

  if (shotMode === 'start') {
    game.phase = 'title';
    game.dayClock = DAY_SECONDS * 0.06;
  } else if (shotMode === 'reel') {
    game.phase = 'reeling';
    game.dayClock = DAY_SECONDS * 0.42;
    const species = SPECIES[8]; // Crystal Pike, mid-fight
    game.target = makeSwimmer(species, 812);
    game.fish.push(game.target);
    game.fight = {
      species, weight: 3.42, x: 812, y: WATER_Y + 66,
      tension: 63, stamina: 0.72, surgeTimer: 9, surging: 0.8,
      slackTimer: 0, snapTimer: 0, reeling: false, struggle: 2.1,
    };
    setMessage('Hooked! Ease off while it surges.', 30);
  } else if (shotMode === 'catch') {
    game.phase = 'caught';
    game.dayClock = DAY_SECONDS * 0.78;
    game.caughtCard = {
      species: SPECIES[10], weight: 7.84, value: 268,
      isNew: true, isRecord: true, age: 1,
    };
    game.dayEarnings = 482;
    game.dayCatches = 8;
  } else if (shotMode === 'shop') {
    game.phase = 'shop';
    game.dayClock = DAY_SECONDS * 0.55;
  } else if (shotMode === 'log') {
    game.phase = 'log';
    game.dayClock = DAY_SECONDS * 0.55;
  }
  // Let the staged scene settle into a lively frame.
  for (let i = 0; i < 90; i += 1) {
    updateAmbientFish(1 / 30);
    updateParticles(1 / 30);
  }
  if (shotMode === 'reel') {
    splash(812, WATER_Y, 18);
    updateParticles(0.12);
  }
}

// -------------------------------------------------------------------- loop
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

stageShot();
if (!shotMode) {
  spawnAmbientFish();
  say('Lantern Tide. Press Enter to start Day 1.');
}

let lastTime = performance.now();
function frame(now) {
  const dt = clamp((now - lastTime) / 1000, 0, 0.05);
  lastTime = now;
  if (game.phase !== 'paused') {
    updateMovement(dt);
    // In shot mode the scene stays staged; only ambient life moves.
    if (shotMode) {
      game.time += dt;
      updateAmbientFish(dt);
      updateParticles(dt);
      if (game.messageTimer > 0) game.messageTimer -= dt;
    } else {
      update(dt);
    }
  }
  const scale = Math.min(canvas.width / W, canvas.height / H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#16222e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
