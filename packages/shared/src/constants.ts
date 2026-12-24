/** Gameplay constants shared by client prediction and the authoritative server. */

export const TICK_RATE = 20;
export const TICK_DT = 1 / TICK_RATE;
export const SERVER_PORT = 8085;

export const MAX_PLAYERS = 4;

/** Cart */
export const CART_SPEED = 2.5; // m/s along +Z
export const CART_MAX_HP = 100;
/** Base milestone distance (meters). In Endless Mode the game continues infinitely until defeat. */
export const TARGET_DISTANCE = 500;
export const CART_HALF_X = 1.3;
export const CART_HALF_Z = 2.0;
/** The ox is a second box in front of the cart. */
export const OX_OFFSET_Z = 3.7;
export const OX_HALF_X = 0.55;
export const OX_HALF_Z = 1.0;
/** Mounted anvil (rear) and sword rack (left side), as offsets from the cart centre. */
export const ANVIL_OFFSET = { x: 0, z: -2.5 };
export const RACK_OFFSET = { x: -1.55, z: 0.2 };
export const INTERACT_RANGE = 2.3;

/** World bounds */
export const ROAD_HALF_WIDTH = 4;
export const WALK_LIMIT_X = 6.5;
export const LEASH_BEHIND = 70;
export const LEASH_AHEAD = 65;

/** Players */
export const PLAYER_SPEED = 5;
export const PLAYER_SPRINT_SPEED = 8.5;
export const PLAYER_JUMP_SPEED = 6.8;
export const GRAVITY = 20.0;
export const PLAYER_RADIUS = 0.4;
export const PLAYER_MAX_HP = 100;
export const PLAYER_RESPAWN_SECONDS = 6;
export const MAX_INPUT_DT = 0.05;

/** Combat */
export const WEAPON_MAX_DURABILITY = 20;
export const START_WEAPON_DURABILITY = 12;
export const WEAPON_DAMAGE = 1;
export const ATTACK_RANGE = 3.3; // slightly increased range for cleaner, more forgiving hits
export const ATTACK_ARC_COS = 0.25; // cos of ~75 deg arc in front of camera
export const ATTACK_COOLDOWN = 0.5;
export const ATTACK_ANIM_TIME = 0.38;
export const KNOCKBACK = 0.9;

/** Enemies */
export const ENEMY_STATS = {
  goblin: { hp: 3, speed: 3.2, cartDamage: 3, playerDamage: 6, scrap: 1, cost: 1 },
  bandit: { hp: 5, speed: 2.8, cartDamage: 5, playerDamage: 10, scrap: 2, cost: 3 },
  wolf: { hp: 2, speed: 4.3, cartDamage: 2, playerDamage: 8, scrap: 1, cost: 2 },
  ogre: { hp: 12, speed: 1.8, cartDamage: 14, playerDamage: 18, scrap: 4, cost: 6 },
} as const;
export const ENEMY_AGGRO_RANGE = 20.0;
export const ENEMY_ATTACK_COOLDOWN = 1.0;
export const ENEMY_REACH_PLAYER = 1.4;
export const ENEMY_REACH_CART = 1.1;

/** Economy / forge */
export const START_METAL = 4;
export const SWORD_COST = 3;
export const REPAIR_COST = 2;
export const RACK_MAX_SWORDS = 4;
export const START_RACK_SWORDS = [14];
export const FORGE_HITS_REQUIRED = 3;
export const FORGE_MIN_DURATION_MS = 1500;
export const FORGE_MIN_QUALITY = 0.15;
export const LOOT_PICKUP_RADIUS = 1.5;
export const LOOT_DESPAWN_BEHIND = 60;
export const LOOT_DESPAWN_AHEAD = 75;
export const LOOT_MAX_ACTIVE = 48;

export const ROOM_ID_PATTERN = /^[a-z0-9-]{3,24}$/i;
export const PLAYER_COLORS = [0xd9534f, 0x4a90d9, 0xe8b830, 0x7bbf4a];
