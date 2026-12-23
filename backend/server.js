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

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_ORIGIN || '*', methods: ['GET','POST'] }
});

app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
app.use(express.json());

const PORT = process.env.PORT || 3001;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/uno_game';

// In-memory state for active games & lobbies
const lobbies = {}; // code -> { players: [{id,name,socketId}], started: bool, gameId }
const games = {};   // gameId -> state
const socketToUser = {}; // socketId -> { userId, name }

// Mongo connect (optional - app still runs if unavailable)
mongoose.connect(MONGO_URI).then(() => console.log('Mongo connected')).catch(e => console.log('Mongo unavailable:', e.message));

// ---------- Auth routes ----------
app.post('/api/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ msg: 'missing fields' });
    const exists = await User.findOne({ username });
    if (exists) return res.status(400).json({ msg: 'username taken' });
    const hash = await bcrypt.hash(password, 10);
    const user = await User.create({ username, passwordHash: hash });
    const token = jwt.sign({ id: user._id, username }, process.env.JWT_SECRET || 'secret');
    res.json({ token, username, id: user._id });
  } catch (e) {
    res.status(500).json({ msg: e.message });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username });
    if (!user) return res.status(400).json({ msg: 'no user' });
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(400).json({ msg: 'bad password' });
    const token = jwt.sign({ id: user._id, username }, process.env.JWT_SECRET || 'secret');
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
io.on('connection', (socket) => {
  socket.on('auth', (data) => {
    try {
      const decoded = jwt.verify(data.token, process.env.JWT_SECRET || 'secret');
      socketToUser[socket.id] = { userId: decoded.id, name: decoded.username };
      socket.emit('authed', { ok: true, name: decoded.username });
    } catch (e) {
      socket.emit('authed', { ok: false });
    }
  });

  socket.on('createLobby', ({ name }) => {
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    const user = socketToUser[socket.id] || { userId: socket.id, name: name || 'Guest' };
    lobbies[code] = { players: [{ id: user.userId, name: user.name, socketId: socket.id }], started: false };
    socket.join(code);
    socket.emit('lobbyCreated', { code, players: lobbies[code].players.map(p => ({ id: p.id, name: p.name })) });
  });

  socket.on('joinLobby', ({ code, name }) => {
    const lobby = lobbies[code];
    if (!lobby) { socket.emit('error', { msg: 'lobby not found' }); return; }
    if (lobby.started) { socket.emit('error', { msg: 'game already started' }); return; }
    if (lobby.players.length >= 4) { socket.emit('error', { msg: 'lobby full' }); return; }
    const user = socketToUser[socket.id] || { userId: socket.id, name: name || 'Guest' };
    if (lobby.players.find(p => p.id === user.userId)) { socket.emit('error', { msg: 'already in lobby' }); return; }
    lobby.players.push({ id: user.userId, name: user.name, socketId: socket.id });
    socket.join(code);
    const list = lobby.players.map(p => ({ id: p.id, name: p.name }));
    io.to(code).emit('lobbyUpdate', { code, players: list });
  });

  socket.on('startGame', ({ code }) => {
    const lobby = lobbies[code];
    if (!lobby) return;
    if (lobby.players.length < 2) { socket.emit('error', { msg: 'need at least 2 players' }); return; }
    if (lobby.started) return;
    lobby.started = true;
    const gameId = 'g_' + Date.now();
    lobby.gameId = gameId;
    const players = lobby.players.map(p => ({ id: p.id, name: p.name }));
    const state = initGame(players);
    games[gameId] = state;
    // send private state to each player
    for (const p of lobby.players) {
      const ps = publicState(state, p.id);
      io.to(p.socketId).emit('gameStart', { gameId, code, state: ps });
    }
  });

  socket.on('playCard', ({ gameId, cardIndex, chosenColor }) => {
    const state = games[gameId];
    if (!state) return;
    const user = socketToUser[socket.id];
    const playerId = user ? user.userId : socket.id;
    const res = applyCard(state, playerId, cardIndex, chosenColor);
    if (!res.ok) { socket.emit('error', { msg: res.msg }); return; }
    // learn: update user prefs
    updateUserPrefs(playerId, res, state);
    // broadcast per-player state
    broadcastState(gameId);
    if (res.win) {
      handleWin(gameId, playerId, state);
    }
  });

  socket.on('drawCard', ({ gameId }) => {
    const state = games[gameId];
    if (!state) return;
    const user = socketToUser[socket.id];
    const playerId = user ? user.userId : socket.id;
    const res = drawCard(state, playerId);
    if (!res.ok) { socket.emit('error', { msg: res.msg }); return; }
    broadcastState(gameId);
  });

  socket.on('disconnect', () => {
    delete socketToUser[socket.id];
  });
});

function broadcastState(gameId) {
  const state = games[gameId];
  if (!state) return;
  // find lobby players
  let lobby = null;
  for (const code in lobbies) {
    if (lobbies[code].gameId === gameId) { lobby = lobbies[code]; break; }
  }
  const targets = lobby ? lobby.players : [];
  for (const p of targets) {
    const ps = publicState(state, p.id);
    io.to(p.socketId).emit('stateUpdate', { gameId, state: ps });
  }
}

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
