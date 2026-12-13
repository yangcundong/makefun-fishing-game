// The fish of Lantern Tide: twelve invented species that live in the lake.
// Each one has its own colours, pattern, size, temperament and price, and
// the deeper and farther you cast, the stranger the company gets.
//
// rarity: 0 common, 1 uncommon, 2 rare, 3 epic, 4 legendary
// zone:   0 = near the dock, 1 = mid-water, 2 = the far deep
// weight: kilograms, [smallest, largest] a catch can roll
// value:  base coins for a mid-weight fish; heavier fish pay more
// fight:  how hard it pulls while you reel (surge strength and stamina)

export const SPECIES = [
  {
    id: 'minnow', name: 'Ember Minnow', rarity: 0, zone: 0,
    body: '#f2a65a', belly: '#ffe3b3', fin: '#d97b36', pattern: 'stripe',
    size: 34, weight: [0.1, 0.5], value: 6, fight: 0.5, depth: 0.25,
    note: 'Bold as a spark. First to every hook, proud of it too.',
  },
  {
    id: 'darter', name: 'Silver Darter', rarity: 0, zone: 0,
    body: '#b9c9d6', belly: '#eef6fb', fin: '#7e97a8', pattern: 'stripe',
    size: 40, weight: [0.2, 0.8], value: 9, fight: 0.7, depth: 0.35,
    note: 'Flashes like a coin tossed into the shallows.',
  },
  {
    id: 'carp', name: 'Moss Carp', rarity: 0, zone: 0,
    body: '#7d9b5a', belly: '#d8e6b8', fin: '#55703c', pattern: 'spots',
    size: 58, weight: [0.8, 2.6], value: 14, fight: 0.9, depth: 0.7,
    note: 'An old gardener of the lakebed, whiskers and all.',
  },
  {
    id: 'perch', name: 'Sunny Perch', rarity: 1, zone: 1,
    body: '#f4c542', belly: '#fff0c2', fin: '#e08a2e', pattern: 'bars',
    size: 48, weight: [0.4, 1.4], value: 22, fight: 1.0, depth: 0.4,
    note: 'Wears the morning on its back and fights like noon.',
  },
  {
    id: 'koi', name: 'Coral Koi', rarity: 1, zone: 1,
    body: '#f6f0e6', belly: '#ffffff', fin: '#ef7d6b', pattern: 'patches',
    size: 62, weight: [1.0, 3.4], value: 34, fight: 1.1, depth: 0.5,
    note: 'Said to bring luck. The lake keeps the receipt.',
  },
  {
    id: 'catfish', name: 'Velvet Catfish', rarity: 1, zone: 1,
    body: '#5d6b8a', belly: '#aebad4', fin: '#3e4a66', pattern: 'plain',
    size: 74, weight: [1.6, 5.2], value: 42, fight: 1.4, depth: 0.85,
    note: 'Whiskers first, questions later. Heavy as a wet coat.',
  },
  {
    id: 'trout', name: 'Moon Trout', rarity: 2, zone: 1,
    body: '#8fb8c9', belly: '#e8f4f8', fin: '#5d8aa3', pattern: 'spots',
    size: 56, weight: [0.7, 2.2], value: 58, fight: 1.5, depth: 0.45,
    note: 'Only rises when the light goes silver. Quick, too.',
  },
  {
    id: 'eel', name: 'Lantern Eel', rarity: 2, zone: 2,
    body: '#3f7d74', belly: '#bfe8d8', fin: '#2a5a53', pattern: 'glow',
    size: 84, weight: [0.9, 3.0], value: 76, fight: 1.6, depth: 0.8,
    note: 'Carries its own small lamp into the dark water.',
  },
  {
    id: 'pike', name: 'Crystal Pike', rarity: 2, zone: 2,
    body: '#a8d8e8', belly: '#f2fbff', fin: '#6fb3cc', pattern: 'shards',
    size: 80, weight: [1.8, 5.6], value: 92, fight: 1.9, depth: 0.55,
    note: 'A shard of winter that learned to swim and bite.',
  },
  {
    id: 'salmon', name: 'Aurora Salmon', rarity: 3, zone: 2,
    body: '#7fd1b9', belly: '#ffe9f2', fin: '#e88bb0', pattern: 'aurora',
    size: 72, weight: [2.2, 6.8], value: 150, fight: 2.2, depth: 0.5,
    note: 'Its scales hold colours the sky only borrows.',
  },
  {
    id: 'sturgeon', name: 'Golden Sturgeon', rarity: 3, zone: 2,
    body: '#d9a441', belly: '#f7e3ae', fin: '#a87a28', pattern: 'plates',
    size: 96, weight: [4.0, 11.0], value: 210, fight: 2.5, depth: 0.9,
    note: 'Armoured, ancient, and worth a week of dinners.',
  },
  {
    id: 'leviathan', name: 'Prism Leviathan', rarity: 4, zone: 2,
    body: '#8a7fd6', belly: '#e6e0ff', fin: '#e88bb0', pattern: 'prism',
    size: 112, weight: [6.0, 14.0], value: 420, fight: 3.0, depth: 0.65,
    note: 'The lake dreaming about itself. Handle with awe.',
  },
];

export const RARITY_NAMES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
export const RARITY_COLORS = ['#b9c9d6', '#7fd18a', '#5db9e8', '#c792ea', '#ffc542'];

// Relative chance of each rarity before zone, lure and weather bonuses.
// Far casts and a good lure shift weight toward the deep end of the table.
const RARITY_WEIGHTS = [100, 38, 11, 3.2, 0.5];

export function rollSpecies(rng, zone, rareBonus) {
  const weights = RARITY_WEIGHTS.map((w, rarity) => {
    let weight = w;
    if (rarity >= 2) weight *= 1 + zone * 1.6 + rareBonus;
    if (rarity === 0) weight *= 1 - zone * 0.28;
    if (rarity === 4 && zone < 2) weight = 0; // the Leviathan keeps to the deep
    return weight;
  });
  let total = weights.reduce((sum, w) => sum + w, 0);
  let roll = rng() * total;
  let rarity = 0;
  while (rarity < weights.length - 1 && roll > weights[rarity]) {
    roll -= weights[rarity];
    rarity += 1;
  }
  const pool = SPECIES.filter((s) => s.rarity === rarity);
  // Prefer species whose home zone matches where the bobber landed.
  const zoned = pool.filter((s) => Math.abs(s.zone - zone) <= 1);
  const choices = zoned.length > 0 ? zoned : pool;
  return choices[Math.floor(rng() * choices.length)];
}

export function rollWeight(rng, species) {
  const [lo, hi] = species.weight;
  // Skew toward the small end: a record fish should feel like an event.
  const t = Math.pow(rng(), 1.35);
  return lo + (hi - lo) * t;
}

export function fishValue(species, weightKg, valueBonus) {
  const [lo, hi] = species.weight;
  const mid = (lo + hi) / 2;
  const sizeFactor = 0.65 + 0.7 * (weightKg / Math.max(mid, 0.01)) / 2 + (weightKg / hi) * 0.35;
  return Math.max(2, Math.round(species.value * sizeFactor * (1 + valueBonus)));
}
