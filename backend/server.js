const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { initGame, applyCard, drawCard, publicState } = require('./gameLogic');
const User = require('./models/User');
const Game = require('./models/Game');

dotenv.config();

// Browsers send the origin without a trailing slash
const ORIGIN = (process.env.CLIENT_ORIGIN || '*').replace(/\/+$/, '');
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}
const JWT_SECRET = process.env.JWT_SECRET || 'secret';
// How long a dropped player has before their turn is played (or their lobby seat freed)
const GRACE_MS = Number(process.env.RECONNECT_GRACE_MS) || 60000;
const IDLE_MS = 10 * 60000; // delete a game nobody is connected to

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: ORIGIN, methods: ['GET','POST'] }
});

app.use(cors({ origin: ORIGIN }));
app.use(express.json());

const PORT = process.env.PORT || 3001;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/uno_game';

// In-memory state for active games & lobbies (lost if the server restarts)
const lobbies = {}; // code -> { players: [{id,name,socketId,timer}], started: bool, gameId, idleTimer }
const games = {};   // gameId -> state

// Mongo connect (optional - app still runs if unavailable)
mongoose.connect(MONGO_URI).then(() => console.log('Mongo connected')).catch(e => console.log('Mongo unavailable:', e.message));

// ---------- Auth routes ----------
app.post('/api/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return res.status(400).json({ msg: 'missing fields' });
    const exists = await User.findOne({ username });
    if (exists) return res.status(400).json({ msg: 'username taken' });
    const hash = await bcrypt.hash(password, 10);
    const user = await User.create({ username, passwordHash: hash });
    const token = jwt.sign({ id: user._id, username }, JWT_SECRET);
    res.json({ token, username, id: user._id });
  } catch (e) {
    res.status(500).json({ msg: e.message });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (typeof username !== 'string' || typeof password !== 'string') return res.status(400).json({ msg: 'missing fields' });
    const user = await User.findOne({ username });
    if (!user) return res.status(400).json({ msg: 'no user' });
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(400).json({ msg: 'bad password' });
    const token = jwt.sign({ id: user._id, username }, JWT_SECRET);
    res.json({ token, username, id: user._id, stats: user.stats });
  } catch (e) {
    res.status(500).json({ msg: e.message });
  }
});

// Data-science endpoints
app.get('/api/analysis', async (req, res) => {
  // Try to read precomputed simulation results
  const fs = require('fs');
  const path = require('path');
  const candidates = [
    path.join(__dirname, '..', 'datascience', 'results.json'),
    path.join(process.cwd(), 'datascience', 'results.json'),
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) {
        return res.json(JSON.parse(fs.readFileSync(c, 'utf8')));
      }
    } catch (e) {}
  }
  // Fallback: aggregate from stored games
  try {
    const games = await Game.find().limit(500);
    const total = games.length;
    const winCounts = {};
    for (const g of games) {
      if (g.winnerId) winCounts[g.winnerId] = (winCounts[g.winnerId] || 0) + 1;
    }
    res.json({ totalGames: total, winCounts, note: 'live aggregate (no simulation file)' });
  } catch (e) {
    res.json({ totalGames: 0, note: 'no data' });
  }
});

app.get('/api/stats', async (req, res) => {
  try {
    const totalGames = await Game.countDocuments();
    const totalUsers = await User.countDocuments();
    const agg = await Game.aggregate([{ $group: { _id: null, avgMoves: { $avg: '$moves' } } }]);
    res.json({ totalGames, totalUsers, avgMoves: agg[0]?.avgMoves || 0 });
  } catch (e) {
    res.json({ totalGames: 0, totalUsers: 0, avgMoves: 0 });
  }
});

app.get('/api/leaderboard', async (req, res) => {
  try {
    const users = await User.find().sort({ 'stats.gamesWon': -1 }).limit(20);
    res.json(users.map(u => ({ username: u.username, gamesPlayed: u.stats.gamesPlayed, gamesWon: u.stats.gamesWon })));
  } catch (e) {
    res.json([]);
  }
});

app.get('/api/profile/:username', async (req, res) => {
  try {
    const user = await User.findOne({ username: req.params.username });
    if (!user) return res.status(404).json({ msg: 'not found' });
    res.json({ username: user.username, stats: user.stats });
  } catch (e) {
    res.status(500).json({ msg: e.message });
  }
});

// Learning endpoint: suggest a color based on past play
app.get('/api/suggest/:username', async (req, res) => {
  try {
    const user = await User.findOne({ username: req.params.username });
    if (!user) return res.json({ color: 'red' });
    const prefs = user.stats.colorPrefs || new Map();
    let best = 'red', bestCount = -1;
    for (const [c, n] of (prefs instanceof Map ? prefs : Object.entries(prefs))) {
      if (n > bestCount) { bestCount = n; best = c; }
    }
    res.json({ color: best });
  } catch (e) {
    res.json({ color: 'red' });
  }
});

// ---------- Socket.io ----------
// Players are identified by their account, never by socket id, so a new socket can take over a seat.
io.use((socket, next) => {
  try {
    const decoded = jwt.verify(socket.handshake.auth.token, JWT_SECRET);
    socket.data.user = { id: String(decoded.id), name: decoded.username };
    next();
  } catch (e) {
    next(new Error('unauthorized'));
  }
});

const findLobby = (userId) => Object.keys(lobbies).find(code => lobbies[code].players.some(p => p.id === userId));
const playerList = (lobby) => lobby.players.map(p => ({ id: p.id, name: p.name, connected: !!p.socketId }));

function sendLobby(code) {
  const lobby = lobbies[code];
  io.to(code).emit('lobbyUpdate', { code, players: playerList(lobby) });
}

function sendGame(code, event = 'stateUpdate') {
  const lobby = lobbies[code];
  const state = games[lobby.gameId];
  const online = new Set(lobby.players.filter(p => p.socketId).map(p => p.id));
  for (const p of lobby.players) {
    if (!p.socketId) continue;
    const ps = publicState(state, p.id);
    ps.players = ps.players.map(x => ({ ...x, connected: online.has(x.id) }));
    io.to(p.socketId).emit(event, { gameId: lobby.gameId, code, state: ps });
  }
}

function deleteLobby(code) {
  const lobby = lobbies[code];
  if (!lobby) return;
  lobby.players.forEach(p => clearTimeout(p.timer));
  clearTimeout(lobby.idleTimer);
  delete games[lobby.gameId];
  delete lobbies[code];
}

// Draw for a disconnected player whose turn it is, so the others are not stuck
function scheduleSkip(code) {
  const lobby = lobbies[code];
  const state = lobby && games[lobby.gameId];
  if (!state || state.status !== 'playing') return;
  const current = lobby.players.find(p => p.id === state.players[state.currentPlayerIndex].id);
  if (!current || current.socketId || current.timer) return;
  if (!lobby.players.some(p => p.socketId)) return;
  current.timer = setTimeout(() => {
    current.timer = null;
    if (drawCard(state, current.id).ok) sendGame(code);
    scheduleSkip(code);
  }, GRACE_MS);
}

function removeFromLobby(code, userId) {
  const lobby = lobbies[code];
  const player = lobby.players.find(p => p.id === userId);
  clearTimeout(player.timer);
  lobby.players = lobby.players.filter(p => p !== player);
  if (lobby.players.length === 0) deleteLobby(code);
  else sendLobby(code);
}

// Explicit leave. Leaving a game in progress ends it, since a hand cannot be removed mid-game.
function leave(userId) {
  const code = findLobby(userId);
  if (!code) return;
  const lobby = lobbies[code];
  const player = lobby.players.find(p => p.id === userId);
  if (player.socketId) io.sockets.sockets.get(player.socketId)?.leave(code);
  if (!lobby.started) return removeFromLobby(code, userId);
  if (games[lobby.gameId].status === 'playing') {
    io.to(code).emit('gameAbandoned', { msg: `${player.name} left the game` });
    return deleteLobby(code);
  }
  lobby.players = lobby.players.filter(p => p !== player);
  if (lobby.players.length === 0) deleteLobby(code);
}

function resume(socket) {
  const code = findLobby(socket.data.user.id);
  if (!code) return socket.emit('noSession');
  const lobby = lobbies[code];
  const player = lobby.players.find(p => p.id === socket.data.user.id);
  clearTimeout(player.timer);
  clearTimeout(lobby.idleTimer);
  player.timer = null;
  player.socketId = socket.id; // the newest tab wins
  socket.join(code);
  if (lobby.started) {
    sendGame(code, 'gameStart');
    scheduleSkip(code);
  } else {
    sendLobby(code);
  }
}

io.on('connection', (socket) => {
  const { id: userId, name } = socket.data.user;
  socket.emit('authed', { id: userId, name });
  resume(socket);

  const on = (event, fn) => socket.on(event, (data) => fn(data || {}));
  const fail = (msg) => socket.emit('error', { msg });
  // Only the socket that currently holds the seat may act
  const seat = (code) => lobbies[code]?.players.find(p => p.id === userId && p.socketId === socket.id);

  on('createLobby', () => {
    leave(userId);
    let code;
    do { code = Math.random().toString(36).substring(2, 8).toUpperCase(); } while (lobbies[code]);
    lobbies[code] = { players: [{ id: userId, name, socketId: socket.id }], started: false };
    socket.join(code);
    socket.emit('lobbyCreated', { code, players: playerList(lobbies[code]) });
  });

  on('joinLobby', ({ code }) => {
    const lobby = Object.hasOwn(lobbies, code) ? lobbies[code] : null;
    if (!lobby) return fail('lobby not found');
    if (lobby.players.some(p => p.id === userId)) return resume(socket);
    if (lobby.started) return fail('game already started');
    if (lobby.players.length >= 4) return fail('lobby full');
    leave(userId);
    lobby.players.push({ id: userId, name, socketId: socket.id });
    socket.join(code);
    sendLobby(code);
  });

  on('leaveLobby', () => leave(userId));

  on('startGame', ({ code }) => {
    if (!seat(code)) return;
    const lobby = lobbies[code];
    if (lobby.started) return;
    if (lobby.players.filter(p => p.socketId).length < 2) return fail('need at least 2 players');
    lobby.players.filter(p => !p.socketId).forEach(p => clearTimeout(p.timer));
    lobby.players = lobby.players.filter(p => p.socketId);
    lobby.started = true;
    lobby.gameId = 'g_' + code + '_' + Date.now();
    games[lobby.gameId] = initGame(lobby.players.map(p => ({ id: p.id, name: p.name })));
    sendGame(code, 'gameStart');
  });

  const move = (gameId, apply) => {
    const code = findLobby(userId);
    if (!code || !seat(code) || !lobbies[code].started || lobbies[code].gameId !== gameId) return fail('game not found');
    const state = games[gameId];
    const res = apply(state);
    if (!res.ok) return fail(res.msg);
    sendGame(code);
    scheduleSkip(code);
    return res;
  };

  on('playCard', ({ gameId, cardIndex, chosenColor }) => {
    const res = move(gameId, state => applyCard(state, userId, cardIndex, chosenColor));
    if (!res) return;
    updateUserPrefs(userId, res, games[gameId]);
    if (res.win) handleWin(gameId, userId, games[gameId]);
  });

  on('drawCard', ({ gameId }) => { move(gameId, state => drawCard(state, userId)); });

  socket.on('disconnect', () => {
    const code = findLobby(userId);
    if (!code || !seat(code)) return; // another tab already took over
    const lobby = lobbies[code];
    const player = lobby.players.find(p => p.id === userId);
    player.socketId = null;
    if (!lobby.started) {
      player.timer = setTimeout(() => removeFromLobby(code, userId), GRACE_MS);
      sendLobby(code);
      return;
    }
    if (!lobby.players.some(p => p.socketId)) {
      lobby.players.forEach(p => { clearTimeout(p.timer); p.timer = null; });
      lobby.idleTimer = setTimeout(() => deleteLobby(code), IDLE_MS);
      return;
    }
    sendGame(code);
    scheduleSkip(code);
  });
});

async function updateUserPrefs(playerId, res, state) {
  try {
    // find the card just played: top of discard
    const top = state.discard[state.discard.length - 1];
    if (!top) return;
    const user = await User.findById(playerId).catch(() => null);
    if (!user) return;
    const cp = user.stats.colorPrefs || new Map();
    const vp = user.stats.valuePrefs || new Map();
    const cObj = cp instanceof Map ? cp : new Map(Object.entries(cp));
    const vObj = vp instanceof Map ? vp : new Map(Object.entries(vp));
    cObj.set(top.color, (cObj.get(top.color) || 0) + 1);
    vObj.set(top.value, (vObj.get(top.value) || 0) + 1);
    user.stats.colorPrefs = cObj;
    user.stats.valuePrefs = vObj;
    user.stats.cardsPlayed = (user.stats.cardsPlayed || 0) + 1;
    await user.save();
  } catch (e) { /* ignore */ }
}

async function handleWin(gameId, winnerId, state) {
  try {
    // record game
    const players = state.players.map(p => ({ userId: p.id, name: p.name, finalHandCount: state.hands[p.id].length }));
    await Game.create({ players, winnerId, endedAt: new Date(), moves: state.discard.length });
    // update user stats
    for (const p of state.players) {
      const user = await User.findById(p.id).catch(() => null);
      if (!user) continue;
      user.stats.gamesPlayed = (user.stats.gamesPlayed || 0) + 1;
      if (p.id === winnerId) user.stats.gamesWon = (user.stats.gamesWon || 0) + 1;
      await user.save();
    }
  } catch (e) { console.log('handleWin err', e.message); }
}

server.listen(PORT, () => console.log(`UNO backend on ${PORT}`));
