// What people in the store wear. Pure data, no three.js.
// A shopper's look comes from their age and a seed, through a small generator of its own:
// dressing people never draws from the gameplay dice, so the same seed still plays the same day.

export type HairStyle = 'short' | 'long' | 'bun' | 'pony' | 'curly' | 'buzz' | 'bald';
export type TopStyle = 'tee' | 'long' | 'jacket' | 'hoodie' | 'dress';
export type BottomStyle = 'pants' | 'shorts' | 'skirt' | 'dress';
export type HatStyle = 'sunhat' | 'cap' | 'beanie';
export type BagStyle = 'backpack' | 'tote';
export type Build = 'slim' | 'mid' | 'broad';
export type Facial = 'beard' | 'mous';
/** Everything a person is built from (world/people.ts). Colours are hex strings. */
export interface Look {
  skin: string; hair: string; hairStyle: HairStyle;
  facial?: Facial | null; glasses?: boolean;
  top: TopStyle; shirt: string; jacket?: string;
  bottom: BottomStyle; pants: string; shoes: string;
  hat?: HatStyle | null; hatColor?: string;
  bag?: BagStyle | null; bagColor?: string;
  build: Build;
  scale?: number;     // height, 1 = adult
  stoop?: number;     // forward lean of a senior's back, radians
  vest?: string; hivis?: boolean; badge?: boolean; lanyard?: string; tie?: string;   // work clothes
}
/** A shopper's look always says everything: no hat is null, not missing. */
export interface ShopperLook extends Look {
  facial: Facial | null; glasses: boolean; jacket: string;
  hat: HatStyle | null; hatColor: string; bag: BagStyle | null; bagColor: string;
  scale: number; stoop: number;
}
export interface StaffLook extends Look { name: string; role: string }

const SKIN = ['#f6d7c3', '#f1c27d', '#e0ac69', '#d29f6f', '#c68642', '#a86b3c', '#8d5524', '#5c3a1e'];
const HAIR = ['#0f0f0f', '#2d1b0e', '#4a2c17', '#6b3e1f', '#a0522d', '#c58a4a', '#d4a76a', '#e8d2a6'];
const GREY = ['#b9b6b0', '#d6d3cc', '#8f8c87', '#ece9e2'];
// shoppers never wear the staff colours (tomato vest, hi-vis yellow), so staff stay easy to spot
const TOPS = ['#2d6cdf', '#16a085', '#8e44ad', '#e67e22', '#2c3e50', '#8e2a2a', '#f1c40f', '#1abc9c', '#e84393', '#6c5ce7', '#00a8ff', '#f5f1e8', '#7f8c8d', '#27ae60', '#3d3d6b', '#b9a7d8'];
const OUTER = ['#3d4a5c', '#5b4636', '#2f3e2f', '#6e2a2a', '#24324a', '#8a7f6a', '#1f1f24', '#4f5b3a'];
const PANTS = ['#2d3436', '#34495e', '#3b5b92', '#4a6fa5', '#596275', '#6d4c41', '#c2b280', '#1e272e', '#55555e'];
const SHOES = ['#22252b', '#f2f2f2', '#5a3b22', '#3d3d45', '#9a3328', '#2d6cdf'];
const BAGS = ['#3d4a5c', '#8e2a2a', '#2f6b4f', '#e0c9a6', '#6c5ce7', '#1f1f24', '#c58a4a'];
const HATS = ['#8e2a2a', '#2c3e50', '#16a085', '#f1c40f', '#e8e2d0', '#1f1f24', '#6c5ce7'];

const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** colour distance (0–441): hair close to the skin tone reads as a bald head from the game camera */
const apart = (a: string, b: string) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));

/** mulberry32: a tiny seeded generator, used only for looks */
export function lookRng(seed: number): () => number {
  let a = (seed >>> 0) ^ 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A shopper's clothes, hair and build. Teens (under 18) dress casually and often carry a backpack;
 * seniors (65 and over) go grey, wear glasses more often and may walk with a slight stoop.
 */
export function shopperLook(age: number, seed: number): ShopperLook {
  const r = lookRng(seed);
  const pick = <T extends string>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const chance = (p: number) => r() < p;
  const teen = age < 18, senior = age >= 65;
  const hairStyle = pick(senior ? ['short', 'short', 'bald', 'bun', 'curly', 'buzz', 'long']
    : teen ? ['short', 'long', 'pony', 'curly', 'buzz', 'long', 'bun']
      : ['short', 'long', 'bun', 'pony', 'curly', 'buzz', 'bald', 'short', 'long']);
  const top = pick(teen ? ['tee', 'hoodie', 'tee', 'hoodie', 'long'] : ['tee', 'long', 'jacket', 'hoodie', 'dress', 'tee', 'long', 'jacket']);
  const skin = pick(SKIN);
  const hairs = (senior ? GREY : HAIR).filter(c => apart(c, skin) >= 80);
  const look: ShopperLook = {
    skin,
    hair: pick(hairs.length ? hairs : HAIR),
    hairStyle,
    facial: !teen && hairStyle !== 'long' && chance(0.22) ? pick<Facial>(['beard', 'mous', 'beard']) : null,
    glasses: chance(senior ? 0.6 : teen ? 0.12 : 0.2),
    top,
    shirt: pick(TOPS),
    jacket: pick(OUTER),
    bottom: top === 'dress' ? 'dress' : pick(teen ? ['pants', 'pants', 'shorts'] : ['pants', 'pants', 'pants', 'shorts', 'skirt']),
    pants: pick(PANTS),
    shoes: pick(SHOES),
    hat: null,
    hatColor: pick(HATS),
    bag: null,
    bagColor: pick(BAGS),
    build: pick(['slim', 'mid', 'mid', 'broad']),
    scale: teen ? 0.86 + r() * 0.1 : senior ? 0.92 + r() * 0.08 : 0.94 + r() * 0.13,
    stoop: senior && chance(0.5) ? 0.14 : 0,
  };
  // hats sit on short hair; curls and buns would poke through them
  if (!['curly', 'bun'].includes(hairStyle)) {
    if (senior && chance(0.25)) look.hat = 'sunhat';
    else if (chance(teen ? 0.3 : 0.14)) look.hat = pick<HatStyle>(['cap', 'cap', 'beanie']);
  }
  if (teen ? chance(0.55) : chance(0.12)) look.bag = 'backpack';
  else if (!teen && chance(0.16)) look.bag = 'tote';
  return look;
}

/** The staff on shift, dressed for their jobs. Name and role show on a label when you walk up to them. */
export type StaffId = 'mia' | 'dana' | 'leo' | 'omar';
export const STAFF_LOOKS: Record<StaffId, StaffLook> = {
  mia: {
    name: 'Mia Santos', role: 'Cashier, Lane 2',
    skin: '#e0ac69', hair: '#3b2414', hairStyle: 'pony', top: 'long', shirt: '#ffffff', vest: '#ff4b2b',
    bottom: 'pants', pants: '#2b2f3a', shoes: '#22252b', badge: true, build: 'slim',
  },
  dana: {
    name: 'Dana Reyes', role: 'Store manager',
    skin: '#8d5524', hair: '#0f0f0f', hairStyle: 'bun', glasses: true, top: 'jacket', shirt: '#f5f1e8', jacket: '#2b3a55',
    bottom: 'pants', pants: '#1e2230', shoes: '#22252b', lanyard: '#ff4b2b', build: 'mid',
  },
  leo: {
    name: 'Leo Park', role: 'Stock associate',
    skin: '#f1c27d', hair: '#2d1b0e', hairStyle: 'buzz', facial: 'beard', top: 'tee', shirt: '#5a5c63', vest: '#d7f22a', hivis: true,
    bottom: 'pants', pants: '#3b4250', shoes: '#5a3b22', badge: true, build: 'broad',
  },
  omar: {
    name: 'Omar Haddad', role: 'Finance',
    skin: '#b5835a', hair: '#1a1a1a', hairStyle: 'short', facial: 'mous', glasses: true, top: 'long', shirt: '#dfe8f5', tie: '#b3120f',
    bottom: 'pants', pants: '#3a3f4a', shoes: '#3b2a1e', lanyard: '#1b4fb8', build: 'mid',
  },
};

/** You: the store uniform (white shirt, tomato vest, name badge) and a tomato cap. */
export const PLAYER_LOOK: Look = {
  skin: '#c68642', hair: '#1f140b', hairStyle: 'short', top: 'long', shirt: '#ffffff', vest: '#ff4b2b',
  bottom: 'pants', pants: '#2b2f3a', shoes: '#22252b', badge: true, hat: 'cap', hatColor: '#ff4b2b', build: 'mid',
};
