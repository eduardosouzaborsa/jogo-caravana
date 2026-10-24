import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { SERVER_PORT } from '@forge/shared';
import type { ClientPacket, ServerPacket } from '@forge/shared';
import type { Room } from './room';
import { RoomManager } from './room-manager';

const port = Number(process.env.PORT ?? SERVER_PORT);
const manager = new RoomManager();

const http = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end(`Forge & Forward server - ${manager.roomCount} room(s)\n`);
});
const wss = new WebSocketServer({ server: http, maxPayload: 4096 });

const sendTo = (ws: WebSocket, pkt: ServerPacket) => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(pkt));
};

wss.on('connection', (ws) => {
  let room: Room | null = null;
  let playerId = 0;
  const conn = { send: (d: string) => ws.readyState === ws.OPEN && ws.send(d) };

  ws.on('message', (raw) => {
    let pkt: ClientPacket;
    try {
      pkt = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!pkt || typeof pkt !== 'object') return;

    if (pkt.type === 'join') {
      if (room) return;
      const id = RoomManager.normalizeId(pkt.roomId);
      if (!id) return sendTo(ws, { type: 'error', message: 'Invalid room id' });
      const res = manager.join(id, conn, typeof pkt.name === 'string' ? pkt.name : '');
      if (typeof res === 'string') return sendTo(ws, { type: 'error', message: res });
      room = res.room;
      playerId = res.playerId;
      sendTo(ws, { type: 'welcome', playerId, roomId: id });
      return;
    }

    const player = room?.players.get(playerId);
    if (!room || !player) return;
    switch (pkt.type) {
      case 'input':
        if ([pkt.seq, pkt.dx, pkt.dz, pkt.dt, pkt.rotY].every(Number.isFinite)) room.handleInput(player, pkt);
        break;
      case 'forge':
        room.handleForge(player, pkt);
        break;
      case 'grab':
        room.handleGrab(player);
        break;
      case 'pause':
        if (typeof pkt.paused === 'boolean') room.handlePause(player, pkt.paused);
        break;
      case 'restart':
        room.restart(player);
        break;
    }
  });

  ws.on('close', () => {
    if (room) manager.leave(room, playerId);
  });
  ws.on('error', () => ws.close());
});

manager.start();
http.listen(port, () => console.log(`[forge] WebSocket server listening on ws://localhost:${port}`));
