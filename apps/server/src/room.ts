import {
  ATTACK_ANIM_TIME,
  ATTACK_ARC_COS,
  ATTACK_COOLDOWN,
  ATTACK_RANGE,
  CART_MAX_HP,
  CART_SPEED,
  ENEMY_AGGRO_RANGE,
  ENEMY_ATTACK_COOLDOWN,
  ENEMY_REACH_CART,
  ENEMY_REACH_PLAYER,
  ENEMY_STATS,
  FORGE_HITS_REQUIRED,
  FORGE_MIN_DURATION_MS,
  FORGE_MIN_QUALITY,
  INTERACT_RANGE,
  KNOCKBACK,
  LEASH_BEHIND,
  LOOT_DESPAWN_AHEAD,
  LOOT_DESPAWN_BEHIND,
  LOOT_MAX_ACTIVE,
  LOOT_PICKUP_RADIUS,
  MAX_INPUT_DT,
  MAX_PLAYERS,
  PLAYER_MAX_HP,
  PLAYER_RESPAWN_SECONDS,
  RACK_MAX_SWORDS,
  REPAIR_COST,
  START_METAL,
  START_RACK_SWORDS,
  START_WEAPON_DURABILITY,
  SWORD_COST,
  TARGET_DISTANCE,
  TICK_DT,
  WALK_LIMIT_X,
  WEAPON_DAMAGE,
  WEAPON_MAX_DURABILITY,
  anvilPos,
  closestCartPoint,
  dist2D,
  forgeQuality,
  rackPos,
  resolvePlayer,
  roadCenterX,
  roadHalfWidth,
  stepPlayer,
} from '@forge/shared';
import type {
  ClientInputPacket,
  EnemyKind,
  EnemyState,
  ForgeActionPacket,
  GameEvent,
  LootState,
  Phase,
  PlayerAnim,
  PlayerState,
  ServerPacket,
  ServerWorldStatePacket,
} from '@forge/shared';

/** Minimal socket surface the room needs (keeps Room independent of `ws`). */
export interface Connection {
  send(data: string): void;
}

interface ServerPlayer extends PlayerState {
  conn: Connection;
  /** Seconds of input time the player may still spend (anti speed-hack). */
  budget: number;
  swingCd: number;
  swingAnim: number;
  respawn: number;
  lastForgeAt: number;
  moving: boolean;
  clientAction: PlayerAnim;
}

interface ServerEnemy extends EnemyState {
  attackCd: number;
  attackAnim: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Room {
  readonly players = new Map<number, ServerPlayer>();
  private enemies = new Map<number, ServerEnemy>();
  private loot = new Map<number, LootState>();
  private events: GameEvent[] = [];
  private nextPlayerId = 1;
  private nextEntityId = 1;

  private tickCount = 0;
  private phase: Phase = 'playing';
  private paused = false;
  private pausedBy = '';
  private cartZ = 0;
  private cartHp = CART_MAX_HP;
  private metal = START_METAL;
  private rack: number[] = [...START_RACK_SWORDS];
  private spawnTimer = 1.0;
  private debrisTimer = 2;

  constructor(readonly id: string) {}

  get isFull(): boolean {
    return this.players.size >= MAX_PLAYERS;
  }

  /* ------------------------------ membership ------------------------------ */

  addPlayer(conn: Connection, name: string): ServerPlayer {
    const used = new Set([...this.players.values()].map((p) => p.colorIndex));
    let colorIndex = 0;
    while (used.has(colorIndex)) colorIndex++;
    const p: ServerPlayer = {
      id: this.nextPlayerId++,
      name: name.slice(0, 16) || `Player${this.nextPlayerId}`,
      colorIndex,
      x: 0,
      y: 0,
      z: 0,
      rotY: 0,
      anim: 'idle',
      hp: PLAYER_MAX_HP,
      weaponDur: START_WEAPON_DURABILITY,
      lastSeq: 0,
      conn,
      budget: 0.25,
      swingCd: 0,
      swingAnim: 0,
      respawn: 0,
      lastForgeAt: 0,
      moving: false,
      clientAction: 'idle',
    };
    this.placeAtCart(p);
    this.players.set(p.id, p);
    return p;
  }

  removePlayer(id: number): void {
    const leaving = this.players.get(id);
    this.players.delete(id);
    if (this.paused && (this.players.size === 0 || leaving?.name === this.pausedBy)) {
      this.paused = false;
      this.pausedBy = '';
      this.events.push({ kind: 'info', x: 0, z: this.cartZ, msg: 'Jogo retomado (jogador desconectou).' });
    }
  }

  private placeAtCart(p: ServerPlayer): void {
    // spawn on alternating sides of the cart along the curved road
    p.z = this.cartZ - 1.5 + (p.colorIndex >> 1) * 2.2;
    p.x = roadCenterX(p.z) + (p.colorIndex % 2 === 0 ? 2.4 : -2.4);
    resolvePlayer(p, this.cartZ);
  }

  reset(): void {
    this.enemies.clear();
    this.loot.clear();
    this.events = [];
    this.phase = 'playing';
    this.paused = false;
    this.pausedBy = '';
    this.cartZ = 0;
    this.cartHp = CART_MAX_HP;
    this.metal = START_METAL;
    this.rack = [...START_RACK_SWORDS];
    this.lastMilestone = 0;
    this.waveState = 'calm';
    this.waveTimer = 18.0;
    this.waveBudget = 0;
    this.spawnTimer = 3;
    this.debrisTimer = 2;
    for (const p of this.players.values()) {
      p.hp = PLAYER_MAX_HP;
      p.y = 0;
      p.weaponDur = START_WEAPON_DURABILITY;
      p.respawn = 0;
      p.swingCd = 0;
      p.swingAnim = 0;
      this.placeAtCart(p);
    }
  }

  restart(p?: ServerPlayer): void {
    this.reset();
    this.events.push({
      kind: 'info',
      x: 0,
      z: this.cartZ,
      msg: p ? `${p.name} reiniciou a partida!` : 'A partida foi reiniciada!',
    });
  }

  handlePause(p: ServerPlayer, paused: boolean): void {
    if (this.phase !== 'playing') return;
    if (this.paused === paused) return;
    this.paused = paused;
    this.pausedBy = paused ? p.name : '';
    this.events.push({
      kind: 'info',
      x: p.x,
      z: p.z,
      msg: paused ? `Jogo pausado por ${p.name}` : `Jogo retomado por ${p.name}`,
    });
  }

  /* -------------------------------- inputs -------------------------------- */

  handleInput(p: ServerPlayer, pkt: ClientInputPacket): void {
    if (pkt.seq <= p.lastSeq) return;
    p.lastSeq = pkt.seq;
    if (this.phase !== 'playing' || p.hp <= 0 || this.paused) return;

    const dt = Math.min(Math.max(pkt.dt, 0), MAX_INPUT_DT, p.budget);
    p.budget -= dt;
    const before = { x: p.x, z: p.z };
    stepPlayer(p, pkt.dx, pkt.dz, dt, this.cartZ, pkt.sprint);
    p.moving = Math.hypot(p.x - before.x, p.z - before.z) > 1e-4;
    if (Number.isFinite(pkt.rotY)) p.rotY = pkt.rotY;
    if (Number.isFinite(pkt.y)) p.y = Math.max(0, Math.min(4, pkt.y!));
    p.clientAction = pkt.action;

    if (pkt.action === 'attack') this.trySwing(p);
  }

  private trySwing(p: ServerPlayer): void {
    if (p.swingCd > 0 || p.weaponDur <= 0) return;
    p.swingCd = ATTACK_COOLDOWN;
    p.swingAnim = ATTACK_ANIM_TIME;
    // With rotY, the forward facing direction is (sin(rotY), cos(rotY))
    const fx = Math.sin(p.rotY);
    const fz = Math.cos(p.rotY);
    for (const e of [...this.enemies.values()]) {
      if (p.weaponDur <= 0) break;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > ATTACK_RANGE) continue;
      // Generous hit arc in front of the player (cos(65 deg) ~ 0.42)
      if (d > 0.01 && (dx * fx + dz * fz) / d < ATTACK_ARC_COS) continue;
      e.hp -= WEAPON_DAMAGE;
      p.weaponDur -= 1;
      this.events.push({ kind: 'hit', x: r2(e.x), z: r2(e.z) });
      if (e.hp <= 0) {
        this.enemies.delete(e.id);
        this.spawnLoot(e.x, e.z, ENEMY_STATS[e.kind].scrap);
      } else if (d > 0.01) {
        e.x += (dx / d) * KNOCKBACK;
        e.z += (dz / d) * KNOCKBACK;
      }
      if (p.weaponDur <= 0) {
        p.weaponDur = 0;
        this.events.push({ kind: 'shatter', x: r2(p.x), z: r2(p.z), msg: `${p.name}'s blade shattered!` });
      }
    }
  }

  handleGrab(p: ServerPlayer): void {
    if (this.phase !== 'playing' || p.hp <= 0 || this.paused || this.rack.length === 0) return;
    if (dist2D(p, rackPos(this.cartZ)) > INTERACT_RANGE + 0.5) return;
    let best = 0;
    for (let i = 1; i < this.rack.length; i++) if (this.rack[i] > this.rack[best]) best = i;
    if (this.rack[best] <= p.weaponDur) return;
    p.weaponDur = this.rack.splice(best, 1)[0];
    this.events.push({ kind: 'info', x: p.x, z: p.z, msg: `${p.name} grabbed a fresh blade` });
  }

  handleForge(p: ServerPlayer, pkt: ForgeActionPacket): void {
    if (this.phase !== 'playing' || p.hp <= 0 || this.paused) return;
    const at = anvilPos(this.cartZ);
    // Cart moves continuously while player is forging, so allow a generous distance (INTERACT_RANGE + 3.0m)
    if (dist2D(p, at) > INTERACT_RANGE + 3.0) {
      this.events.push({ kind: 'info', x: at.x, z: at.z, msg: 'Você ficou muito longe da bigorna!' });
      return;
    }
    if (pkt.item !== 'sword' && pkt.item !== 'repair') return;
    if (!Array.isArray(pkt.hitErrors) || pkt.hitErrors.length !== FORGE_HITS_REQUIRED) return;
    if (!pkt.hitErrors.every((e) => typeof e === 'number' && e >= 0 && e <= 1)) return;
    const now = Date.now();
    // Allow responsive forging without clock drift issues
    if (now - p.lastForgeAt < 500) return;
    const cost = pkt.item === 'sword' ? SWORD_COST : REPAIR_COST;
    if (this.metal < cost) {
      this.events.push({ kind: 'info', x: at.x, z: at.z, msg: `Metal insuficiente! Necessário: ${cost}` });
      return;
    }
    if (pkt.item === 'sword' && this.rack.length >= RACK_MAX_SWORDS) {
      this.events.push({ kind: 'info', x: at.x, z: at.z, msg: 'O suporte de espadas já está cheio!' });
      return;
    }
    if (pkt.item === 'repair' && this.cartHp >= CART_MAX_HP) {
      this.events.push({ kind: 'info', x: at.x, z: at.z, msg: 'A carroça já está 100% reparada!' });
      return;
    }

    p.lastForgeAt = now;
    this.metal -= cost;
    const q = forgeQuality(pkt.hitErrors);
    const pct = Math.round(q * 100);
    if (q < FORGE_MIN_QUALITY) {
      this.events.push({ kind: 'info', x: at.x, z: at.z, msg: `Forge failed! Metal wasted.` });
      return;
    }
    if (pkt.item === 'sword') {
      const dur = Math.round(8 + (WEAPON_MAX_DURABILITY - 8) * q);
      this.rack.push(dur);
      this.events.push({ kind: 'forged', x: at.x, z: at.z, msg: `Sword forged (${pct}% quality, ${dur} durability)` });
    } else {
      const heal = Math.round(6 + 18 * q);
      this.cartHp = Math.min(CART_MAX_HP, this.cartHp + heal);
      this.events.push({ kind: 'forged', x: at.x, z: at.z, msg: `Cart repaired +${heal} HP (${pct}%)` });
    }
  }

  /* -------------------------------- spawning ------------------------------- */

  private spawnLoot(x: number, z: number, value: number): void {
    if (this.loot.size >= LOOT_MAX_ACTIVE) return;
    const id = this.nextEntityId++;
    this.loot.set(id, { id, x, z, value });
  }

  private pickEnemyKindForWave(remainingBudget: number): EnemyKind | null {
    // Determine available enemy roster based on cart distance
    const unlocked: EnemyKind[] = ['goblin'];
    if (this.cartZ >= 180) unlocked.push('bandit');
    if (this.cartZ >= 420) unlocked.push('wolf');
    if (this.cartZ >= 750) unlocked.push('ogre');

    // Filter by what we can afford with remaining budget
    const affordable = unlocked.filter((k) => ENEMY_STATS[k].cost <= remainingBudget);
    if (affordable.length === 0) return null;

    // Weight selection according to enemy tier & distance
    const weights: Record<EnemyKind, number> = {
      goblin: 1.0,
      bandit: this.cartZ >= 250 ? 1.5 : 0.6,
      wolf: this.cartZ >= 500 ? 1.3 : 0.7,
      ogre: this.cartZ >= 850 ? 0.9 : 0.4,
    };

    let totalWeight = 0;
    for (const k of affordable) totalWeight += weights[k];
    let roll = Math.random() * totalWeight;
    for (const k of affordable) {
      roll -= weights[k];
      if (roll <= 0) return k;
    }
    return affordable[affordable.length - 1];
  }

  private spawnEnemy(preferredKind?: EnemyKind): boolean {
    const kind = preferredKind || (Math.random() < 0.3 ? 'bandit' : 'goblin');
    // Wolves & Goblins flank from far sides or from behind; Ogres appear straight down the road from the forest edge
    const side = Math.random() < 0.5 ? -1 : 1;
    let ahead = Math.random() < 0.75;

    if (kind === 'ogre') {
      // Ogres emerge directly ahead from the verges
      ahead = true;
    } else if (kind === 'wolf') {
      // Wolves ambush from flanks or from behind the caravan
      ahead = Math.random() < 0.45;
    }

    const z = ahead ? this.cartZ + rand(10, 24) : this.cartZ - rand(5, 14);
    const rw = roadHalfWidth(z);
    const offset = kind === 'ogre' ? side * (rw + rand(3.0, 6.5)) : side * (rw + rand(7.5, 13.0));
    const x = roadCenterX(z) + offset;
    const rotY = Math.atan2(roadCenterX(this.cartZ) - x, this.cartZ - z);
    const id = this.nextEntityId++;
    this.enemies.set(id, {
      id,
      kind,
      x: r2(x),
      z: r2(z),
      rotY: r2(rotY),
      hp: ENEMY_STATS[kind].hp,
      attacking: false,
      attackCd: 0,
      attackAnim: 0,
    });
    return true;
  }

  // Pacing & Wave state machine
  private waveState: 'calm' | 'warning' | 'wave' = 'calm';
  private waveTimer = 18.0; // Starts with a calm 18s window for initial forge/prep
  private waveBudget = 0;
  private waveEnemiesSpawned = 0;
  private waveTotalSpawnTarget = 0;
  private waveSpawnInterval = 0;
  private lastMilestone = 0;

  /* --------------------------------- tick --------------------------------- */

  tick(): void {
    this.tickCount++;
    if (this.phase === 'playing' && this.players.size > 0 && !this.paused) this.simulate();
    this.broadcast();
  }

  private simulate(): void {
    const dt = TICK_DT;
    this.cartZ += CART_SPEED * dt;

    // Endless Mode: difficulty scale based on distance units (250m increments)
    const scale = this.cartZ / 250;

    // Distance Milestone every 250 meters
    const currentMilestone = Math.floor(this.cartZ / 250);
    if (currentMilestone > this.lastMilestone) {
      this.lastMilestone = currentMilestone;
      const meters = currentMilestone * 250;
      this.events.push({
        kind: 'milestone',
        x: r2(roadCenterX(this.cartZ)),
        z: this.cartZ,
        msg: `Marco alcançado: ${meters} metros percorridos! A estrada fica mais perigosa!`,
      });
    }

    // Pacing Director: cycles between Calm (forge/repair) -> Warning -> Wave (combat)
    this.waveTimer -= dt;

    if (this.waveState === 'calm') {
      // Calm phase: occasional single goblin/bandit scout so players stay alert, but plenty of time to forge
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = rand(9.0, 14.0);
        if (this.enemies.size < 2) {
          const scoutKind: EnemyKind = Math.random() < 0.75 ? 'goblin' : (this.cartZ >= 300 ? 'wolf' : 'bandit');
          this.spawnEnemy(scoutKind);
        }
      }

      if (this.waveTimer <= 0) {
        // Transition to Warning Phase (3 seconds of warning so players can finish forging)
        this.waveState = 'warning';
        this.waveTimer = 3.2;

        const hasOgreAhead = this.cartZ >= 750 && Math.random() < 0.45;
        const warningMsg = hasOgreAhead
          ? 'O chão treme pelas matas! Um Ogro Brutamonte se aproxima com a horda!'
          : 'Galhos quebrando na floresta! Emboscada se aproximando!';
        this.events.push({
          kind: 'info',
          x: 0,
          z: this.cartZ,
          msg: warningMsg,
        });
      }
    } else if (this.waveState === 'warning') {
      if (this.waveTimer <= 0) {
        // Trigger Wave Phase!
        this.waveState = 'wave';
        // Wave duration: 16s to 22s of high intensity
        this.waveTimer = Math.min(22, 16 + scale * 0.8);

        // Calculate wave threat budget based on distance and player team size
        // 1 player: 5 to 14 credits; 4 players: 12 to 32 credits
        const teamMultiplier = 1 + (this.players.size - 1) * 0.55;
        this.waveBudget = Math.round((5 + Math.min(24, scale * 3.5)) * teamMultiplier);
        this.waveEnemiesSpawned = 0;
        this.waveSpawnInterval = 0; // Spawn first batch immediately

        this.events.push({
          kind: 'info',
          x: r2(roadCenterX(this.cartZ)),
          z: this.cartZ,
          msg: 'A horda ataca! Defendam a carroça!',
        });
      }
    } else if (this.waveState === 'wave') {
      // Spawn wave enemies progressively from the budget
      this.waveSpawnInterval -= dt;
      const hardCap = Math.min(18, 5 + this.players.size * 2 + Math.floor(scale * 2));

      if (this.waveSpawnInterval <= 0 && this.waveBudget > 0 && this.enemies.size < hardCap) {
        const nextKind = this.pickEnemyKindForWave(this.waveBudget);
        if (nextKind) {
          this.spawnEnemy(nextKind);
          this.waveBudget -= ENEMY_STATS[nextKind].cost;
          this.waveEnemiesSpawned++;
          // Stagger spawns so they pour out of the trees naturally (0.6s - 1.2s between each)
          this.waveSpawnInterval = rand(0.6, 1.2);
        } else {
          this.waveBudget = 0; // Can't afford anything else
        }
      }

      // Check if wave is defeated or timed out
      const waveBudgetSpent = this.waveBudget <= 0;
      const enemiesCleanedUp = this.enemies.size <= 1;

      if ((waveBudgetSpent && enemiesCleanedUp) || this.waveTimer <= 0) {
        // Return to Calm Phase for looting and forging
        this.waveState = 'calm';
        // Calm duration gives ample breathing room (18s to 24s)
        this.waveTimer = rand(18, 24);
        this.spawnTimer = rand(6, 10);
        this.events.push({
          kind: 'info',
          x: r2(roadCenterX(this.cartZ)),
          z: this.cartZ,
          msg: 'A horda recuou! Aproveitem para forjar e reparar na bigorna.',
        });
      }
    }

    // Metal debris drops along the road (more frequent during calm phases to ensure metal supply)
    this.debrisTimer -= dt;
    if (this.debrisTimer <= 0) {
      this.debrisTimer = this.waveState === 'calm' ? rand(5, 8) : rand(9, 15);
      const lz = this.cartZ + rand(22, 42);
      const rw = roadHalfWidth(lz);
      this.spawnLoot(roadCenterX(lz) + rand(-(rw - 0.6), rw - 0.6), lz, 1);
    }

    // players
    for (const p of this.players.values()) {
      p.budget = Math.min(0.25, p.budget + dt);
      p.swingCd = Math.max(0, p.swingCd - dt);
      p.swingAnim = Math.max(0, p.swingAnim - dt);
      if (p.hp <= 0) {
        p.anim = 'down';
        p.respawn -= dt;
        if (p.respawn <= 0) {
          p.hp = PLAYER_MAX_HP;
          this.placeAtCart(p);
          this.events.push({ kind: 'info', x: p.x, z: p.z, msg: `${p.name} se recuperou e voltou!` });
        }
        continue;
      }
      if (p.clientAction === 'forge') {
        const at = anvilPos(this.cartZ);
        p.z += CART_SPEED * dt;
        // Keep them comfortably behind the anvil
        p.x = at.x;
        p.z = at.z - 0.7;
      }
      resolvePlayer(p, this.cartZ); // the moving cart can push players
      p.anim = p.swingAnim > 0 ? 'attack' : p.clientAction === 'forge' ? 'forge' : p.moving ? 'walk' : 'idle';
      p.moving = false;
      // loot pickup
      for (const l of [...this.loot.values()]) {
        if (Math.hypot(l.x - p.x, l.z - p.z) <= LOOT_PICKUP_RADIUS) {
          this.loot.delete(l.id);
          this.metal += l.value;
          this.events.push({ kind: 'pickup', x: l.x, z: l.z });
        }
      }
    }

    // loot cleanup
    for (const l of [...this.loot.values()]) {
      if (l.z < this.cartZ - LOOT_DESPAWN_BEHIND || l.z > this.cartZ + LOOT_DESPAWN_AHEAD) this.loot.delete(l.id);
    }

    // enemies
    for (const e of [...this.enemies.values()]) this.updateEnemy(e, dt);

    // End condition: endless survival until the cart is overrun and destroyed
    if (this.cartHp <= 0) {
      this.cartHp = 0;
      this.phase = 'defeat';
    }
  }

  private updateEnemy(e: ServerEnemy, dt: number): void {
    const stats = ENEMY_STATS[e.kind];
    e.attackCd = Math.max(0, e.attackCd - dt);
    e.attackAnim = Math.max(0, e.attackAnim - dt);
    if (e.z < this.cartZ - (LEASH_BEHIND + 15)) {
      this.enemies.delete(e.id);
      return;
    }

    // Targeting behavior by enemy kind:
    // - Ogres prioritize destroying the wooden cart and ox
    // - Wolves prioritize hunting the nearest isolated/distracted player
    // - Goblins & Bandits attack nearest player in aggro range, or cart
    let target: { x: number; z: number } | null = null;
    let targetPlayer: ServerPlayer | null = null;

    if (e.kind === 'ogre') {
      // Ogre always hammers the cart directly unless a player is right in front of its club (< 2.2m)
      let closePlayer: ServerPlayer | null = null;
      let closeD = 2.2;
      for (const p of this.players.values()) {
        if (p.hp <= 0) continue;
        const d = dist2D(e, p);
        if (d < closeD) {
          closeD = d;
          closePlayer = p;
        }
      }
      if (closePlayer) {
        targetPlayer = closePlayer;
        target = closePlayer;
      } else {
        target = closestCartPoint(e, this.cartZ);
      }
    } else {
      // Nearest living player in aggro range
      let best = ENEMY_AGGRO_RANGE;
      for (const p of this.players.values()) {
        if (p.hp <= 0) continue;
        const d = dist2D(e, p);
        if (d < best) {
          best = d;
          targetPlayer = p;
        }
      }
      if (targetPlayer) target = targetPlayer;
      else target = closestCartPoint(e, this.cartZ);
    }

    const reach = targetPlayer ? ENEMY_REACH_PLAYER : ENEMY_REACH_CART;
    const dx = target.x - e.x;
    const dz = target.z - e.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01) e.rotY = Math.atan2(dx, dz);

    if (d > reach) {
      e.x += (dx / d) * stats.speed * dt;
      e.z += (dz / d) * stats.speed * dt;
      e.attacking = e.attackAnim > 0;
      return;
    }
    if (e.attackCd <= 0) {
      e.attackCd = ENEMY_ATTACK_COOLDOWN;
      e.attackAnim = 0.35;
      if (targetPlayer) {
        targetPlayer.hp -= stats.playerDamage;
        this.events.push({ kind: 'playerHit', x: r2(targetPlayer.x), z: r2(targetPlayer.z) });
        if (targetPlayer.hp <= 0) {
          targetPlayer.hp = 0;
          targetPlayer.respawn = PLAYER_RESPAWN_SECONDS;
          this.events.push({ kind: 'info', x: targetPlayer.x, z: targetPlayer.z, msg: `${targetPlayer.name} foi nocauteado!` });
        }
      } else {
        this.cartHp -= stats.cartDamage;
        this.events.push({ kind: 'cartHit', x: r2(target.x), z: r2(target.z) });
      }
    }
    e.attacking = e.attackAnim > 0;
  }

  /* ------------------------------- broadcast ------------------------------- */

  private snapshot(): ServerWorldStatePacket {
    return {
      type: 'state',
      tick: this.tickCount,
      phase: this.phase,
      paused: this.paused,
      pausedBy: this.pausedBy,
      cartZ: r2(this.cartZ),
      cartHp: Math.round(this.cartHp * 10) / 10,
      metal: this.metal,
      rack: this.rack,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        colorIndex: p.colorIndex,
        x: r2(p.x),
        y: r2(p.y ?? 0),
        z: r2(p.z),
        rotY: r2(p.rotY),
        anim: p.anim,
        hp: p.hp,
        weaponDur: p.weaponDur,
        lastSeq: p.lastSeq,
      })),
      enemies: [...this.enemies.values()].map((e) => ({
        id: e.id,
        kind: e.kind,
        x: r2(e.x),
        z: r2(e.z),
        rotY: r2(e.rotY),
        hp: e.hp,
        attacking: e.attacking,
      })),
      loot: [...this.loot.values()],
      events: this.events,
    };
  }

  private broadcast(): void {
    if (this.players.size === 0) return;
    const data = JSON.stringify(this.snapshot());
    this.events = [];
    for (const p of this.players.values()) p.conn.send(data);
  }

  send(p: ServerPlayer, pkt: ServerPacket): void {
    p.conn.send(JSON.stringify(pkt));
  }
}
