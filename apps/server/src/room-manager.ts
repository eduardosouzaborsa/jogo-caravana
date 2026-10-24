import { MAX_PLAYERS, ROOM_ID_PATTERN, TICK_RATE } from '@forge/shared';
import { Room, type Connection } from './room';

/** In-memory room registry plus a single drift-corrected fixed-rate tick loop. */
export class RoomManager {
  private rooms = new Map<string, Room>();
  private timer: NodeJS.Timeout | null = null;

  static normalizeId(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const id = raw.trim().replace(/^#/, '').toLowerCase();
    return ROOM_ID_PATTERN.test(id) ? id : null;
  }

  /** Joins (creating if needed). Returns an error string on failure. */
  join(roomId: string, conn: Connection, name: string): { room: Room; playerId: number } | string {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = new Room(roomId);
      this.rooms.set(roomId, room);
    }
    if (room.isFull) return `Room is full (max ${MAX_PLAYERS} players)`;
    const p = room.addPlayer(conn, name);
    return { room, playerId: p.id };
  }

  leave(room: Room, playerId: number): void {
    room.removePlayer(playerId);
    if (room.players.size === 0) this.rooms.delete(room.id);
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  start(): void {
    const stepMs = 1000 / TICK_RATE;
    let next = performance.now() + stepMs;
    const loop = () => {
      const now = performance.now();
      // catch up if we fell behind, but never spiral
      let steps = 0;
      while (next <= now && steps < 5) {
        for (const room of this.rooms.values()) room.tick();
        next += stepMs;
        steps++;
      }
      if (steps === 5) next = now + stepMs;
      this.timer = setTimeout(loop, Math.max(0, next - performance.now()));
    };
    loop();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}
