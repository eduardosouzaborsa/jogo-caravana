/** Smoke test: `npm run dev -w @forge/server` (or start) must be running. Run: npx tsx apps/server/scripts/smoke.ts */
import WebSocket from 'ws';

const url = process.env.WS_URL ?? 'ws://localhost:8080';
const room = 'room-smoke';

function client(name: string) {
  const ws = new WebSocket(url);
  const c = { ws, id: 0, last: null as any, ticks: 0, err: '' };
  ws.on('open', () => ws.send(JSON.stringify({ type: 'join', roomId: room, name })));
  ws.on('message', (d) => {
    const p = JSON.parse(d.toString());
    if (p.type === 'welcome') c.id = p.playerId;
    if (p.type === 'error') c.err = p.message;
    if (p.type === 'state') {
      c.last = p;
      c.ticks++;
    }
  });
  return c;
}

const a = client('A');
const clients = [a, client('B'), client('C'), client('D')];
let e!: ReturnType<typeof client>;
setTimeout(() => (e = client('E')), 500); // 5th must be rejected (joins after the first four)

let seq = 0;
const iv = setInterval(() => {
  seq++;
  a.ws.readyState === 1 && a.ws.send(JSON.stringify({ type: 'input', seq, dx: 0, dz: 1, dt: 0.05, rotY: 0, action: seq % 10 === 0 ? 'attack' : 'walk' }));
}, 50);

setTimeout(() => {
  clearInterval(iv);
  const s = a.last;
  console.log('ticks received by A:', a.ticks, '(expect ~40 in 2s)');
  console.log('cartZ:', s.cartZ, '(expect ~5)', 'players:', s.players.length, 'phase:', s.phase);
  console.log('A pos:', s.players.find((p: any) => p.id === a.id));
  console.log('5th client error:', e.err || '(none!)');
  const ok = a.ticks > 30 && s.cartZ > 4 && s.players.length === 4 && e.err.includes('full');
  console.log(ok ? 'SMOKE OK' : 'SMOKE FAILED');
  [...clients, e].forEach((c) => c.ws.close());
  process.exit(ok ? 0 : 1);
}, 2200);
