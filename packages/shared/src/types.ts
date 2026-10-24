export type Phase = 'playing' | 'victory' | 'defeat';
export type PlayerAnim = 'idle' | 'walk' | 'attack' | 'forge' | 'down';
export type EnemyKind = 'goblin' | 'bandit' | 'wolf' | 'ogre';
export type ForgeItem = 'sword' | 'repair';

export interface PlayerState {
  id: number;
  name: string;
  colorIndex: number;
  x: number;
  y?: number;
  z: number;
  rotY: number;
  anim: PlayerAnim;
  hp: number;
  /** 0 = no weapon (shattered / none). */
  weaponDur: number;
  /** Highest input sequence number the server has applied for this player. */
  lastSeq: number;
}

export interface EnemyState {
  id: number;
  kind: EnemyKind;
  x: number;
  z: number;
  rotY: number;
  hp: number;
  attacking: boolean;
}

export interface LootState {
  id: number;
  x: number;
  z: number;
  value: number;
}

export type GameEventKind = 'hit' | 'shatter' | 'cartHit' | 'playerHit' | 'forged' | 'pickup' | 'info' | 'milestone';

export interface GameEvent {
  kind: GameEventKind;
  x: number;
  z: number;
  msg?: string;
}
