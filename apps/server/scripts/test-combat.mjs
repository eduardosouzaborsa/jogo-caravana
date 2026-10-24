import WebSocket from 'ws';

const url = 'ws://localhost:8080';
const room = 'room-combat-' + Math.floor(Math.random() * 1000);

const ws = new WebSocket(url);

let myId = 0;
let hitDetected = false;
let myPos = { x: 0, z: 0 };
let enemyPos = { x: 0, z: 0 };
let hasEnemy = false;

ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'join', roomId: room, name: 'Attacker' }));
});

ws.on('message', (data) => {
  const p = JSON.parse(data.toString());
  if (p.type === 'welcome') {
    myId = p.playerId;
  }
  if (p.type === 'state') {
    const me = p.players.find((pl) => pl.id === myId);
    if (me) myPos = { x: me.x, z: me.z };
    if (p.enemies.length > 0) {
      hasEnemy = true;
      enemyPos = { x: p.enemies[0].x, z: p.enemies[0].z };
    }
    for (const ev of p.events) {
      if (ev.kind === 'hit') {
        hitDetected = true;
        console.log('HIT DETECTED EVENT:', JSON.stringify(ev));
      }
    }
  }
});

let seq = 0;
const interval = setInterval(() => {
  seq++;
  if (ws.readyState === WebSocket.OPEN && hasEnemy) {
    // Face the enemy directly:
    // With forward vector being (-sin(rotY), cos(rotY)):
    // We want -sin(rotY) = dx/d, cos(rotY) = dz/d
    // So rotY = atan2(-dx, dz)
    const dx = enemyPos.x - myPos.x;
    const dz = enemyPos.z - myPos.z;
    const rotY = Math.atan2(-dx, dz);
    const d = Math.hypot(dx, dz);

    // Walk towards the enemy and attack when in range (< 2.8m)
    const wantMove = d > 1.2;
    const moveDx = wantMove ? dx / d : 0;
    const moveDz = wantMove ? dz / d : 0;

    ws.send(JSON.stringify({
      type: 'input',
      seq,
      dx: moveDx,
      dz: moveDz,
      dt: 0.05,
      rotY,
      action: 'attack',
    }));
  }
}, 50);

setTimeout(() => {
  clearInterval(interval);
  ws.close();
  console.log('Test finished. Hit detected?', hitDetected);
  process.exit(hitDetected ? 0 : 1);
}, 6000);
