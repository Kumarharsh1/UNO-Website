import React, { useState, useEffect, useRef } from 'react';
import io from 'socket.io-client';
import axios from 'axios';
import { Mascot, Card, Sky, Confetti } from './art';

const BACKEND = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001';
// The token is read on every (re)connect, so a dropped socket signs itself back in
const socket = io(BACKEND, { autoConnect: false, auth: (cb) => cb({ token: localStorage.getItem('token') }) });

const canPlay = (card, top, chosenColor) =>
  card.type === 'wild' || card.color === (chosenColor || top.color) || card.value === top.value;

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
  const [online, setOnline] = useState(false);

  const clearGame = () => {
    setGameState(null); setGameId(null); setInLobby(false); setLobbyCodeState(''); setColorPick(null);
  };

  useEffect(() => {
    if (!token) return;
    socket.on('connect', () => { setOnline(true); setError(''); });
    socket.on('disconnect', () => setOnline(false));
    socket.on('connect_error', (e) => {
      setOnline(false);
      if (e.message === 'unauthorized') logout();
    });
    socket.on('authed', (d) => setUser({ id: d.id, name: d.name }));
    socket.on('noSession', clearGame);
    socket.on('gameAbandoned', (d) => { clearGame(); setError(d.msg); });
    socket.on('lobbyCreated', (d) => {
      setError('');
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
      setError('');
      setColorPick(null);
      setGameId(d.gameId);
      setLobbyCodeState(d.code);
      setGameState(d.state);
      setInLobby(false);
    });
    socket.on('stateUpdate', (d) => {
      setError('');
      setGameState(d.state);
    });
    socket.on('error', (d) => setError(d.msg));
    socket.connect();
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [token]);

  const atHome = !gameState && !inLobby;
  useEffect(() => {
    if (!atHome) return;
    axios.get(`${BACKEND}/api/leaderboard`).then(r => setLeaderboard(r.data)).catch(() => {});
    axios.get(`${BACKEND}/api/analysis`).then(r => setAnalysis(r.data)).catch(() => {});
    axios.get(`${BACKEND}/api/stats`).then(r => setStats(r.data)).catch(() => {});
  }, [atHome, user]);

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
    } catch (e) {
      setAuthErr(e.response?.data?.msg || 'error');
    }
  };

  const createLobby = () => {
    socket.emit('createLobby');
  };
  const joinLobby = () => {
    if (!joinCode) return;
    socket.emit('joinLobby', { code: joinCode.trim().toUpperCase() });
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

  const myId = () => user?.id;

  const logout = () => {
    localStorage.removeItem('token');
    setToken(null); setUser(null); clearGame();
  };

  const notices = (
    <>
      {!online && token && <div className="toast">⏳ Reconnecting…</div>}
      {error && <div className="toast bad">{error}</div>}
    </>
  );

  // Auth screen
  if (!token || !user) {
    return (
      <div className="app">
        <Sky />
        <div className="heroes">{[0, 1, 2, 3].map(i => <Mascot key={i} type={i} />)}</div>
        <h1 className="logo">UNO <span>Party!</span></h1>
        <form className="panel" onSubmit={e => { e.preventDefault(); doAuth(authMode); }}>
          <div className="tabs">
            <button type="button" className={authMode === 'login' ? 'on' : ''} onClick={() => setAuthMode('login')}>Login</button>
            <button type="button" className={authMode === 'register' ? 'on' : ''} onClick={() => setAuthMode('register')}>New player</button>
          </div>
          <input className="input" placeholder="Your name" value={username} onChange={e => setUsername(e.target.value)} />
          <input className="input" type="password" placeholder="Secret password" value={password} onChange={e => setPassword(e.target.value)} />
          <button className="btn huge">{authMode === 'login' ? "Let's play!" : 'Create player'}</button>
          {authErr && <div className="toast bad">{authErr}</div>}
          {token && <div>Waking up the game… this can take a minute 😴</div>}
        </form>
      </div>
    );
  }

  const me = myId();
  const myHand = gameState?.hands?.[me] || [];
  const isMyTurn = gameState && gameState.players[gameState.currentPlayerIndex]?.id === me;
  const topCard = gameState?.discard?.[gameState.discard.length - 1];

  // Game screen
  if (gameState) {
    const current = gameState.players[gameState.currentPlayerIndex];
    const winner = gameState.players.find(p => p.id === gameState.winner);
    const quit = () => { socket.emit('leaveLobby'); clearGame(); };
    return (
      <div className="app">
        <Sky />
        {notices}
        <div className="seats">
          {gameState.players.map((p, i) => (
            <div key={p.id} className={`seat ${i === gameState.currentPlayerIndex ? 'active' : ''} ${p.connected === false ? 'away' : ''}`}>
              <Mascot type={i} size={70} mood={p.handCount <= 2 ? 'wow' : 'happy'} />
              <b>{p.id === me ? 'You' : p.name}</b>
              <span className="count">🂠 {p.handCount}</span>
              {p.connected === false && <small>💤 away</small>}
            </div>
          ))}
        </div>
        <div key={current?.id} className={`banner ${isMyTurn ? 'mine' : ''}`}>
          {isMyTurn ? '🎉 Your turn!' : `${current?.name} is thinking…`}
        </div>
        <div className={`table ${gameState.chosenColor || topCard?.color}`}>
          <button type="button" className="deck" onClick={draw} disabled={!isMyTurn} aria-label="Draw a card">
            <span>DRAW</span><small>{gameState.deckCount} left</small>
          </button>
          <div key={topCard?.id} className="pile"><Card card={topCard} big /></div>
          <div className="info">
            <span className={`spin ${gameState.direction === 1 ? '' : 'back'}`}>↻</span>
            {gameState.chosenColor && <b className={`chip ${gameState.chosenColor}`}>{gameState.chosenColor}</b>}
          </div>
        </div>
        <div className="hand">
          {myHand.map((c, idx) => {
            const ok = isMyTurn && canPlay(c, topCard, gameState.chosenColor);
            return <Card key={c.id} card={c} playable={ok} dim={isMyTurn && !ok} style={{ '--i': idx }} onClick={() => ok && playCard(idx)} />;
          })}
        </div>
        {isMyTurn && gameState.status === 'playing' && !myHand.some(c => canPlay(c, topCard, gameState.chosenColor)) && (
          <div className="hint">No matching card — tap the DRAW pile 👆</div>
        )}
        <button className="btn grey" onClick={quit}>Quit game</button>

        {colorPick !== null && (
          <div className="modal" onClick={() => setColorPick(null)}>
            <div className="modal-box" onClick={e => e.stopPropagation()}>
              <h2>Pick a colour!</h2>
              <div className="colorpick">
                {['red', 'blue', 'green', 'yellow'].map(c => (
                  <button key={c} type="button" className={`colorbtn ${c}`} onClick={() => confirmColor(c)}>{c}</button>
                ))}
              </div>
              <small>Your favourite: {suggestedColor}</small>
            </div>
          </div>
        )}
        {gameState.status === 'finished' && (
          <div className="modal">
            <Confetti />
            <div className="modal-box">
              <Mascot type={gameState.players.indexOf(winner)} size={140} />
              <h2>{winner?.id === me ? 'You win! 🏆' : `${winner?.name} wins! 🏆`}</h2>
              <button className="btn huge" onClick={quit}>Play again</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Lobby screen
  if (inLobby) {
    const ready = lobbyPlayers.filter(p => p.connected !== false).length >= 2;
    return (
      <div className="app">
        <Sky />
        {notices}
        <h1 className="logo small">Game room</h1>
        <div className="panel wide">
          <div>Tell your friends this code</div>
          <button type="button" className="code" title="Copy code" onClick={() => navigator.clipboard?.writeText(lobbyCodeState)}>
            {lobbyCodeState} 📋
          </button>
          <div className="seats">
            {[0, 1, 2, 3].map(i => {
              const p = lobbyPlayers[i];
              return (
                <div key={p?.id || i} className={`seat ${p ? '' : 'empty'}`}>
                  {p ? <Mascot type={i} /> : <span className="question">?</span>}
                  <b>{p ? p.name : 'Waiting…'}</b>
                  {p?.connected === false && <small>💤 away</small>}
                </div>
              );
            })}
          </div>
          <button className="btn huge" onClick={startGame} disabled={!ready}>{ready ? '🚀 Start game' : 'Need 2 players'}</button>
          <button className="btn grey" onClick={() => { socket.emit('leaveLobby'); clearGame(); }}>Leave</button>
        </div>
      </div>
    );
  }

  // Home screen
  return (
    <div className="app">
      <Sky />
      {notices}
      <div className="topbar">
        <span>👋 Hi, <b>{user.name}</b></span>
        <button className="btn grey" onClick={logout}>Logout</button>
      </div>
      <div className="heroes">{[0, 1, 2, 3].map(i => <Mascot key={i} type={i} />)}</div>
      <h1 className="logo">UNO <span>Party!</span></h1>
      <div className="panel">
        <button className="btn huge" onClick={createLobby}>🎮 New game</button>
        <form className="join" onSubmit={e => { e.preventDefault(); joinLobby(); }}>
          <input className="input" placeholder="Friend's code" value={joinCode} maxLength={6} onChange={e => setJoinCode(e.target.value)} />
          <button className="btn blue">Join</button>
        </form>
      </div>
      <details className="panel wide">
        <summary>❓ How to play</summary>
        <p>Match the colour or the picture of the middle card. 🌈 and +4 go on anything. 🚫 skips a turn, 🔄 turns the order around, +2 and +4 give cards to the next player. Empty your hand first to win!</p>
      </details>
      {leaderboard.length > 0 && (
        <div className="panel wide">
          <h2>🏆 Champions</h2>
          {leaderboard.slice(0, 5).map((u, i) => (
            <div key={u.username} className="row"><span>{['🥇', '🥈', '🥉'][i] || `${i + 1}.`} {u.username}</span><span>{u.gamesWon} wins / {u.gamesPlayed} games</span></div>
          ))}
        </div>
      )}
      <details className="panel wide">
        <summary>🔬 For grown-ups: data science</summary>
        <p>Computer bots played 1,000 practice games for each table size, to see whether some seats win more often. The bots play randomly, so their games run much longer than real ones.</p>
        {stats && <div className="row"><span>Real games: {stats.totalGames}</span><span>Players: {stats.totalUsers}</span></div>}
        {[2, 3, 4].map(n => analysis?.[`players_${n}`] && (
          <div key={n} className="row">
            <span>{n} bots, win % by seat</span>
            <span>{analysis[`players_${n}`].win_rates.map(w => Math.round(w * 100) + '%').join(' · ')}</span>
          </div>
        ))}
      </details>
    </div>
  );
}
