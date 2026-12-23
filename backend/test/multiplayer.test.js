const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const { io } = require('socket.io-client');
const { canPlay, initGame } = require('../gameLogic');

const PORT = 3999, SECRET = 'test-secret', URL = `http://localhost:${PORT}`;
const COLORS = ['red', 'blue', 'green', 'yellow'];
let server;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

test.before(async () => {
  server = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT, JWT_SECRET: SECRET, RECONNECT_GRACE_MS: 300, MONGO_URI: 'mongodb://127.0.0.1:1/x' },
  });
  await new Promise(r => server.stdout.on('data', d => String(d).includes('UNO backend') && r()));
});
test.after(() => server.kill());

function client(id) {
  const c = { id };
  c.socket = io(URL, { transports: ['websocket'], reconnection: false,
    auth: { token: jwt.sign({ id, username: id }, SECRET) } });
  c.socket.on('lobbyCreated', d => { c.code = d.code; });
  c.socket.on('lobbyUpdate', d => { c.code = d.code; c.lobby = d.players; });
  c.socket.on('gameStart', d => { c.gameId = d.gameId; c.state = d.state; });
  c.socket.on('stateUpdate', d => { c.state = d.state; });
  c.socket.on('gameAbandoned', () => { c.abandoned = true; });
  c.socket.on('error', d => { c.error = d.msg; });
  return c;
}

async function start(prefix, n) {
  const players = Array.from({ length: n }, (_, i) => client(`${prefix}${i}`));
  await sleep(100);
  players[0].socket.emit('createLobby');
  await sleep(50);
  for (const p of players.slice(1)) p.socket.emit('joinLobby', { code: players[0].code });
  await sleep(100);
  players[0].socket.emit('startGame', { code: players[0].code });
  await sleep(100);
  return players;
}
const current = (players) => players.find(p => p.id === players[0].state.players[players[0].state.currentPlayerIndex].id);
const close = (players) => players.forEach(p => p.socket.disconnect());

for (const n of [2, 3, 4]) {
  test(`${n} players can play a game to the end with hands kept private`, async () => {
    const players = await start(`full${n}_`, n);
    for (const p of players) {
      assert.equal(p.state.hands[p.id].length, 7);
      for (const q of players) if (q !== p) assert.ok(p.state.hands[q.id].every(c => c.hidden));
    }
    for (let turn = 0; turn < 3000 && players[0].state.status === 'playing'; turn++) {
      const p = current(players);
      const s = p.state, hand = s.hands[p.id], top = s.discard.at(-1);
      const i = hand.findIndex(c => canPlay(c, top, s.chosenColor));
      const before = JSON.stringify([s.hands, s.currentPlayerIndex, s.discard.length]);
      if (i < 0) p.socket.emit('drawCard', { gameId: p.gameId });
      else p.socket.emit('playCard', { gameId: p.gameId, cardIndex: i, chosenColor: COLORS[turn % 4] });
      while (JSON.stringify([p.state.hands, p.state.currentPlayerIndex, p.state.discard.length]) === before) await sleep(2);
      await sleep(5);
    }
    assert.equal(players[0].state.status, 'finished');
    close(players);
  });
}

test('a dropped player gets the same hand back', async () => {
  const players = await start('re', 2);
  const [a, b] = players;
  const hand = b.state.hands[b.id];
  b.socket.disconnect();
  await sleep(50);
  assert.equal(a.state.players.find(p => p.id === b.id).connected, false);
  const again = client(b.id);
  await sleep(150);
  assert.deepEqual(again.state.hands[b.id], hand);
  assert.equal(a.state.players.find(p => p.id === b.id).connected, true);
  close([a, again]);
});

test('turn of an absent player is drawn after the grace period', async () => {
  const players = await start('skip', 3);
  const gone = current(players);
  const other = players.find(p => p !== gone);
  gone.socket.disconnect();
  await sleep(600);
  const g = other.state.players.find(p => p.id === gone.id);
  assert.equal(g.handCount, 8);
  assert.notEqual(other.state.players[other.state.currentPlayerIndex].id, gone.id);
  close(players);
});

test('lobby seat survives a short drop and is freed after the grace period', async () => {
  const a = client('lob0'), b = client('lob1');
  await sleep(100);
  a.socket.emit('createLobby');
  await sleep(50);
  b.socket.emit('joinLobby', { code: a.code });
  await sleep(50);
  b.socket.disconnect();
  await sleep(50);
  assert.equal(a.lobby.length, 2);
  await sleep(500);
  assert.equal(a.lobby.length, 1);
  close([a]);
});

test('quitting ends the game, bad messages and bad tokens are rejected', async () => {
  const players = await start('bad', 2);
  const p = current(players);
  for (const e of ['createLobby', 'joinLobby', 'startGame', 'playCard', 'drawCard']) p.socket.emit(e);
  p.socket.emit('joinLobby', { code: '__proto__' });
  await sleep(100);
  assert.equal(server.exitCode, null);
  const q = await start('quit', 2);
  q[0].socket.emit('leaveLobby');
  await sleep(100);
  assert.ok(q[1].abandoned);
  const bad = io(URL, { auth: { token: 'nope' }, reconnection: false });
  const err = await new Promise(r => bad.on('connect_error', r));
  assert.equal(err.message, 'unauthorized');
  close([...players, ...q]);
});

test('a game always opens on a number card', () => {
  for (let i = 0; i < 2000; i++) assert.equal(initGame([{ id: 'a' }, { id: 'b' }]).discard[0].type, 'number');
});
