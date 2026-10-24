import WebSocket from 'ws';

const url = 'ws://localhost:8080';
const room = 'room-combat-diag-' + Math.floor(Math.random() * 1000);

const ws = new WebSocket(url);

let myId = 0;
let enemiesSeen = 0;

ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'join', roomId: room, name: 'Attacker' }));
});

ws.on('message', (data) => {
  const p = JSON.parse(data.toString());
  if (p.type === 'welcome') {
    myId = p.playerId;
  }
  if (p.type === 'state') {
    if (p.enemies.length > 0) enemiesSeen++;
    const me = p.players.find((pl) => pl.id === myId);
    console.log(`Tick ${p.tick}: cartZ=${p.cartZ}, me=(${me?.x}, ${me?.z}), enemies=${p.enemies.length}, events=${p.events.length}`);
    if (p.events.length > 0) {
      console.log('Events:', JSON.stringify(p.events));
    }
  }
});

setTimeout(() => {
  ws.close();
  console.log('Enemies seen total:', enemiesSeen);
  process.exit(0);
}, 6000);
