import type { EnemyState, ForgeItem, GameEvent, LootState, Phase, PlayerAnim, PlayerState } from './types';

/* ----------------------------- client -> server ----------------------------- */

export interface JoinPacket {
  type: 'join';
  roomId: string;
  name: string;
}

/**
 * Movement input. `dx`/`dz` are the movement intent axes (-1..1) in world space,
 * applied by both client (prediction) and server for `dt` seconds.
 */
export interface ClientInputPacket {
  type: 'input';
  seq: number;
  dx: number;
  dz: number;
  dt: number;
  rotY: number;
  action: PlayerAnim;
  y?: number;
  sprint?: boolean;
}

/** Sent when a forge minigame completes. `hitErrors` are 0 (perfect) .. 1 (miss) per strike. */
export interface ForgeActionPacket {
  type: 'forge';
  item: ForgeItem;
  hitErrors: number[];
  durationMs: number;
}

/** Take the best sword from the cart rack. */
export interface GrabPacket {
  type: 'grab';
}

export interface RestartPacket {
  type: 'restart';
}

export interface PausePacket {
  type: 'pause';
  paused: boolean;
}

export type ClientPacket = JoinPacket | ClientInputPacket | ForgeActionPacket | GrabPacket | RestartPacket | PausePacket;

/* ----------------------------- server -> client ----------------------------- */

export interface WelcomePacket {
  type: 'welcome';
  playerId: number;
  roomId: string;
}

export interface ErrorPacket {
  type: 'error';
  message: string;
}

export interface ServerWorldStatePacket {
  type: 'state';
  tick: number;
  phase: Phase;
  paused?: boolean;
  pausedBy?: string;
  cartZ: number;
  cartHp: number;
  metal: number;
  /** Durability of each sword waiting on the cart rack. */
  rack: number[];
  players: PlayerState[];
  enemies: EnemyState[];
  loot: LootState[];
  events: GameEvent[];
}

export type ServerPacket = WelcomePacket | ErrorPacket | ServerWorldStatePacket;
