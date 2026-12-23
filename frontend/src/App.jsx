import React, { useState, useEffect, useRef } from 'react';
import io from 'socket.io-client';
import axios from 'axios';

const BACKEND = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001';
const socket = io(BACKEND);

function cardLabel(card) {
  if (!card || card.hidden) return '?';
  if (card.value === 'skip') return '⊘';
  if (card.value === 'reverse') return '↔';
  if (card.value === 'draw2') return '+2';
  if (card.value === 'wild') return 'W';
  if (card.value === 'wild_draw4') return '+4';
  return card.value;
}

function colorClass(card) {
  if (!card || card.hidden) return 'wild';
  return card.color === 'wild' ? 'wild' : card.color;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('token'));
  const [authMode, setAuthMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authErr, setAuthErr] = useState('');

  const [lobbyCode, setLobbyCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [lobbyPlayers, setLobbyPlayers] = useState([]);
  const [inLobby, setInLobby] = useState(false);
  const [gameState, setGameState] = useState(null);
  const [gameId, setGameId] = useState(null);
  const [lobbyCodeState, setLobbyCodeState] = useState('');
  const [error, setError] = useState('');
  const [colorPick, setColorPick] = useState(null); // pending card index needing color
  const [leaderboard, setLeaderboard] = useState([]);
  const [analysis, setAnalysis] = useState(null);
  const [stats, setStats] = useState(null);
  const [suggestedColor, setSuggestedColor] = useState('red');

  useEffect(() => {
    if (token) {
      socket.emit('auth', { token });
    }
    socket.on('authed', (d) => {
      if (d.ok) setUser({ name: d.name });
    });
    socket.on('lobbyCreated', (d) => {
      setLobbyCodeState(d.code);
      setLobbyPlayers(d.players);
      setInLobby(true);
    });
    socket.on('lobbyUpdate', (d) => {
      setLobbyCodeState(d.code);
      setLobbyPlayers(d.players);
      setInLobby(true);
    });
    socket.on('gameStart', (d) => {
      setGameId(d.gameId);
      setLobbyCodeState(d.code);
      setGameState(d.state);
      setInLobby(false);
    });
    socket.on('stateUpdate', (d) => {
      setGameState(d.state);
    });
    socket.on('error', (d) => setError(d.msg));
    return () => {
      socket.off('authed'); socket.off('lobbyCreated'); socket.off('lobbyUpdate');
      socket.off('gameStart'); socket.off('stateUpdate'); socket.off('error');
    };
  }, [token]);

  useEffect(() => {
    axios.get(`${BACKEND}/api/leaderboard`).then(r => setLeaderboard(r.data)).catch(() => {});
    axios.get(`${BACKEND}/api/analysis`).then(r => setAnalysis(r.data)).catch(() => {});
    axios.get(`${BACKEND}/api/stats`).then(r => setStats(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (user && user.name) {
      axios.get(`${BACKEND}/api/suggest/${user.name}`).then(r => setSuggestedColor(r.data.color)).catch(() => {});
    }
  }, [user]);

  const doAuth = async (mode) => {
    setAuthErr('');
    try {
      const url = mode === 'login' ? '/api/login' : '/api/register';
      const r = await axios.post(`${BACKEND}${url}`, { username, password });
      localStorage.setItem('token', r.data.token);
      setToken(r.data.token);
      setUser({ name: r.data.username });
      socket.emit('auth', { token: r.data.token });
    } catch (e) {
      setAuthErr(e.response?.data?.msg || 'error');
    }
  };

  const createLobby = () => {
    socket.emit('createLobby', { name: user ? user.name : 'Guest' });
  };
  const joinLobby = () => {
    if (!joinCode) return;
    socket.emit('joinLobby', { code: joinCode.toUpperCase(), name: user ? user.name : 'Guest' });
  };
  const startGame = () => {
    socket.emit('startGame', { code: lobbyCodeState });
  };

  const playCard = (idx) => {
    const card = gameState.hands[myId()]?.[idx];
    if (!card || card.hidden) return;
    if (card.type === 'wild') {
      setColorPick(idx);
      return;
    }
    socket.emit('playCard', { gameId, cardIndex: idx });
  };
  const confirmColor = (color) => {
    socket.emit('playCard', { gameId, cardIndex: colorPick, chosenColor: color });
    setColorPick(null);
  };
  const draw = () => socket.emit('drawCard', { gameId });

  const myId = () => {
    // find self by name match
    if (user) {
      const p = gameState?.players?.find(p => p.name === user.name);
      if (p) return p.id;
    }
    return socket.id;
  };

  const logout = () => {
    localStorage.removeItem('token');
    setToken(null); setUser(null); setGameState(null); setInLobby(false);
  };

  // Auth screen
  if (!token || !user) {
    return (
      <div className="app">
        <h1>UNO Multiplayer</h1>
        <div className="lobby">
          <div>
            <button className="btn" onClick={() => setAuthMode('login')}>Login</button>
            <button className="btn secondary" onClick={() => setAuthMode('register')}>Register</button>
          </div>
          <div>
            <input className="input" placeholder="username" value={username} onChange={e => setUsername(e.target.value)} />
            <input className="input" type="password" placeholder="password" value={password} onChange={e => setPassword(e.target.value)} />
          </div>
          <button className="btn" onClick={() => doAuth(authMode)}>{authMode}</button>
          {authErr && <div className="error">{authErr}</div>}
          <div style={{ marginTop: 20, fontSize: 12, opacity: 0.7 }}>You can also play as Guest by creating a lobby without login.</div>
        </div>
      </div>
    );
  }

  const me = myId();
  const myHand = gameState?.hands?.[me] || [];
  const isMyTurn = gameState && gameState.players[gameState.currentPlayerIndex]?.id === me;
  const topCard = gameState?.discard?.[gameState.discard.length - 1];

  // Game screen
  if (gameState) {
    return (
      <div className="app">
        <h1>UNO</h1>
        {error && <div className="error">{error}</div>}
        <div className="players">
          {gameState.players.map((p, i) => (
            <div key={p.id} className={`player ${i === gameState.currentPlayerIndex ? 'active' : ''}`}>
              {p.name} ({p.handCount}) {p.id === me ? '(you)' : ''}
            </div>
          ))}
        </div>
        <div className="center">
          <div>Direction: {gameState.direction === 1 ? '→' : '←'} {gameState.chosenColor ? `Color: ${gameState.chosenColor}` : ''}</div>
          <div style={{ margin: 8 }}>
            <span style={{ marginRight: 8 }}>Top:</span>
            {topCard && <div className={`card ${colorClass(topCard)} topcard`} style={{ display: 'inline-flex' }}>{cardLabel(topCard)}</div>}
            <span style={{ marginLeft: 8 }}>Deck: {gameState.deckCount}</span>
          </div>
          {gameState.status === 'finished' && (
            <div className="modal">
              <div className="modal-box">
                <h2>{gameState.players.find(p => p.id === gameState.winner)?.name} wins!</h2>
                <button className="btn" onClick={() => { setGameState(null); setGameId(null); }}>Back to Lobby</button>
              </div>
            </div>
          )}
        </div>
        <div className="hand">
          {myHand.map((c, idx) => (
            <div key={idx} className={`card ${colorClass(c)}`} onClick={() => isMyTurn && playCard(idx)}>
              {cardLabel(c)}
            </div>
          ))}
        </div>
        <div className="center" style={{ marginTop: 12 }}>
          {isMyTurn && <button className="btn" onClick={draw}>Draw</button>}
          {!isMyTurn && <span>Waiting for turn...</span>}
        </div>
        {colorPick !== null && (
          <div className="modal">
            <div className="modal-box">
              <h3>Pick a color</h3>
              <div className="colorpick">
                {['red','blue','green','yellow'].map(c => (
                  <div key={c} className={`colorbtn ${c}`} style={{ background: c }} onClick={() => confirmColor(c)} />
                ))}
              </div>
              <div style={{ marginTop: 8, fontSize: 12 }}>Suggested: {suggestedColor}</div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Lobby screen
  if (inLobby) {
    return (
      <div className="app">
        <h1>Lobby {lobbyCodeState}</h1>
        {error && <div className="error">{error}</div>}
        <div className="players">
          {lobbyPlayers.map(p => <div key={p.id} className="player">{p.name}</div>)}
        </div>
        <div className="center">
          <button className="btn" onClick={startGame}>Start Game</button>
          <button className="btn secondary" onClick={() => { setInLobby(false); setLobbyCodeState(''); }}>Leave</button>
        </div>
      </div>
    );
  }

  // Home screen
  return (
    <div className="app">
      <h1>UNO Multiplayer</h1>
      <div style={{ textAlign: 'right' }}>
        <span>{user.name}</span>
        <button className="btn secondary" onClick={logout}>Logout</button>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="lobby">
        <button className="btn" onClick={createLobby}>Create Lobby</button>
        <div>
          <input className="input" placeholder="lobby code" value={joinCode} onChange={e => setJoinCode(e.target.value)} />
          <button className="btn" onClick={joinLobby}>Join</button>
        </div>
      </div>
      <h2 style={{ marginTop: 24 }}>Leaderboard</h2>
      <div className="players">
        {leaderboard.map((u, i) => (
          <div key={i} className="player">{i+1}. {u.username} — {u.gamesWon} wins / {u.gamesPlayed} games</div>
        ))}
      </div>
      <h2 style={{ marginTop: 24 }}>Data Science (UNO Simulation)</h2>
      {stats && <div className="player">Games played: {stats.totalGames} | Users: {stats.totalUsers} | Avg moves: {Number(stats.avgMoves).toFixed(1)}</div>}
      {analysis && analysis.players_4 && (
        <div className="player">Sim 4 players win rates: {analysis.players_4.win_rates.map(w => (w*100).toFixed(1)+'%').join(', ')} | avg length {analysis.players_4.avg_length.toFixed(1)} moves</div>
      )}
      {analysis && analysis.players_3 && (
        <div className="player">Sim 3 players win rates: {analysis.players_3.win_rates.map(w => (w*100).toFixed(1)+'%').join(', ')} | avg length {analysis.players_3.avg_length.toFixed(1)} moves</div>
      )}
      {analysis && analysis.players_2 && (
        <div className="player">Sim 2 players win rates: {analysis.players_2.win_rates.map(w => (w*100).toFixed(1)+'%').join(', ')} | avg length {analysis.players_2.avg_length.toFixed(1)} moves</div>
      )}
    </div>
  );
}
