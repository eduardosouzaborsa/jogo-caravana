import { SERVER_PORT } from '@forge/shared';
import type {
  ClientInputPacket,
  ClientPacket,
  EnemyState,
  ForgeActionPacket,
  LootState,
  PlayerState,
  ServerPacket,
  ServerWorldStatePacket,
} from '@forge/shared';

export const INTERP_DELAY_MS = 100; // two server ticks

interface Stamped {
  t: number;
  s: ServerWorldStatePacket;
}

export interface NetHandlers {
  onWelcome(playerId: number, roomId: string): void;
  onState(s: ServerWorldStatePacket): void;
  onError(msg: string): void;
  onStatus(connected: boolean): void;
}

function serverUrl(): string {
  const env = import.meta.env.VITE_WS_URL as string | undefined;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.hostname}:${SERVER_PORT}`;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export class Network {
  private ws: WebSocket | null = null;
  private buffer: Stamped[] = [];
  latest: Stamped | null = null;

  constructor(
    private roomId: string,
    private name: string,
    private h: NetHandlers,
  ) {}

  setName(name: string): void {
    this.name = name;
  }

  get isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  connect(): void {
    const ws = new WebSocket(serverUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.h.onStatus(true);
      this.send({ type: 'join', roomId: this.roomId, name: this.name });
    };
    ws.onclose = () => {
      this.h.onStatus(false);
      setTimeout(() => this.ws === ws && this.connect(), 2000);
    };
    ws.onmessage = (ev) => {
      const pkt = JSON.parse(ev.data as string) as ServerPacket;
      if (pkt.type === 'welcome') this.h.onWelcome(pkt.playerId, pkt.roomId);
      else if (pkt.type === 'error') {
        this.h.onError(pkt.message);
        this.ws = null; // do not auto-reconnect into a full room
        ws.close();
      } else if (pkt.type === 'state') {
        const st = { t: performance.now(), s: pkt };
        this.latest = st;
        this.buffer.push(st);
        if (this.buffer.length > 12) this.buffer.shift();
        this.h.onState(pkt);
      }
    };
  }

  private send(p: ClientPacket): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(p));
  }
  sendInput(p: Omit<ClientInputPacket, 'type'>): void {
    this.send({ type: 'input', ...p });
  }
  sendForge(p: Omit<ForgeActionPacket, 'type'>): void {
    this.send({ type: 'forge', ...p });
  }
  sendGrab(): void {
    this.send({ type: 'grab' });
  }
  sendRestart(): void {
    this.send({ type: 'restart' });
  }
  sendPause(paused: boolean): void {
    this.send({ type: 'pause', paused });
  }

  /** Find the two snapshots bracketing `renderTime` (delayed) and the blend factor. */
  private bracket(now: number): { a: ServerWorldStatePacket; b: ServerWorldStatePacket; k: number } | null {
    const buf = this.buffer;
    if (buf.length === 0) return null;
    const rt = now - INTERP_DELAY_MS;
    if (rt <= buf[0].t) return { a: buf[0].s, b: buf[0].s, k: 0 };
    for (let i = buf.length - 1; i > 0; i--) {
      if (buf[i - 1].t <= rt && rt <= buf[i].t) {
        return { a: buf[i - 1].s, b: buf[i].s, k: (rt - buf[i - 1].t) / (buf[i].t - buf[i - 1].t || 1) };
      }
    }
    const last = buf[buf.length - 1].s; // no extrapolation
    return { a: last, b: last, k: 0 };
  }

  /** LERP-interpolated remote entities between 20 Hz ticks. */
  interpolated(now: number): { players: PlayerState[]; enemies: EnemyState[]; loot: LootState[] } | null {
    const br = this.bracket(now);
    if (!br) return null;
    const { a, b, k } = br;
    const pa = new Map(a.players.map((p) => [p.id, p]));
    const ea = new Map(a.enemies.map((e) => [e.id, e]));
    return {
      players: b.players.map((p) => {
        const o = pa.get(p.id);
        return o ? { ...p, x: lerp(o.x, p.x, k), y: lerp(o.y ?? 0, p.y ?? 0, k), z: lerp(o.z, p.z, k), rotY: lerpAngle(o.rotY, p.rotY, k) } : p;
      }),
      enemies: b.enemies.map((e) => {
        const o = ea.get(e.id);
        return o ? { ...e, x: lerp(o.x, e.x, k), z: lerp(o.z, e.z, k), rotY: lerpAngle(o.rotY, e.rotY, k) } : e;
      }),
      loot: b.loot,
    };
  }
}
