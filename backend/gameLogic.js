// UNO Game - Game Logic (JavaScript)

const COLORS = ['red', 'blue', 'green', 'yellow'];
const NUMBERS = ['0','1','2','3','4','5','6','7','8','9'];
const ACTIONS = ['skip', 'reverse', 'draw2'];
const WILDS = ['wild', 'wild_draw4'];

function createDeck() {
  const deck = [];
  let id = 0;
  // Number cards: one 0 per color, two of 1-9
  for (const color of COLORS) {
    deck.push({ id: id++, color, value: '0', type: 'number' });
    for (let n = 1; n <= 9; n++) {
      deck.push({ id: id++, color, value: String(n), type: 'number' });
      deck.push({ id: id++, color, value: String(n), type: 'number' });
    }
    // Action cards: two each
    for (const a of ACTIONS) {
      deck.push({ id: id++, color, value: a, type: 'action' });
      deck.push({ id: id++, color, value: a, type: 'action' });
    }
  }
  // Wilds: 4 each
  for (let i = 0; i < 4; i++) {
    deck.push({ id: id++, color: 'wild', value: 'wild', type: 'wild' });
    deck.push({ id: id++, color: 'wild', value: 'wild_draw4', type: 'wild' });
  }
  return deck;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function canPlay(card, topCard, chosenColor) {
  if (card.type === 'wild') return true;
  const topColor = chosenColor || topCard.color;
  if (card.color === topColor) return true;
  if (card.value === topCard.value) return true;
  return false;
}

function initGame(players) {
  let deck = shuffle(createDeck());
  const hands = {};
  for (const p of players) hands[p.id] = [];
  for (let i = 0; i < 7; i++) {
    for (const p of players) {
      hands[p.id].push(deck.pop());
    }
  }
  let first;
  // Start on a number card: a wild on top with no chosen colour would block every coloured card
  while (deck[deck.length - 1].type !== 'number') deck.unshift(deck.pop());
  first = deck.pop();
  const discard = [first];
  return {
    players: players.map(p => ({ id: p.id, name: p.name, handCount: 7 })),
    hands,
    deck,
    discard,
    currentPlayerIndex: 0,
    direction: 1,
    chosenColor: null,
    status: 'playing',
    winner: null,
    log: []
  };
}

function nextIndex(state) {
  const n = state.players.length;
  let idx = state.currentPlayerIndex;
  idx = (idx + state.direction + n) % n;
  return idx;
}

function reshuffle(state) {
  const top = state.discard.pop();
  state.deck = shuffle(state.discard);
  state.discard = [top];
}

function applyCard(state, playerId, cardIndex, chosenColor) {
  const player = state.players.find(p => p.id === playerId);
  if (!player) return { ok: false, msg: 'player not found' };
  const idx = state.players.findIndex(p => p.id === playerId);
  if (idx !== state.currentPlayerIndex) return { ok: false, msg: 'not your turn' };
  const hand = state.hands[playerId];
  if (state.status !== 'playing') return { ok: false, msg: 'game is over' };
  if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= hand.length) return { ok: false, msg: 'bad card index' };
  const card = hand[cardIndex];
  const top = state.discard[state.discard.length - 1];
  if (!canPlay(card, top, state.chosenColor)) return { ok: false, msg: 'cannot play this card' };

  if (card.type === 'wild' && !COLORS.includes(chosenColor)) return { ok: false, msg: 'pick a color' };

  hand.splice(cardIndex, 1);
  state.discard.push(card);
  state.chosenColor = null;

  let skipNext = false;
  const n = state.players.length;
  if (card.value === 'skip') {
    skipNext = true;
  } else if (card.value === 'reverse') {
    if (n === 2) skipNext = true;
    else state.direction *= -1;
  } else if (card.value === 'draw2') {
    const targetIdx = nextIndex(state);
    const target = state.players[targetIdx];
    for (let i = 0; i < 2; i++) {
      if (state.deck.length === 0) reshuffle(state);
      if (state.deck.length) state.hands[target.id].push(state.deck.pop());
    }
    skipNext = true;
  } else if (card.value === 'wild') {
    state.chosenColor = chosenColor;
  } else if (card.value === 'wild_draw4') {
    state.chosenColor = chosenColor;
    const targetIdx = nextIndex(state);
    const target = state.players[targetIdx];
    for (let i = 0; i < 4; i++) {
      if (state.deck.length === 0) reshuffle(state);
      if (state.deck.length) state.hands[target.id].push(state.deck.pop());
    }
    skipNext = true;
  }

  if (hand.length === 0) {
    state.status = 'finished';
    state.winner = playerId;
    for (const p of state.players) p.handCount = state.hands[p.id].length;
    return { ok: true, state, win: true };
  }

  let next = nextIndex(state);
  if (skipNext) {
    next = (next + state.direction + n) % n;
  }
  state.currentPlayerIndex = next;

  for (const p of state.players) p.handCount = state.hands[p.id].length;

  return { ok: true, state };
}

function drawCard(state, playerId) {
  const idx = state.players.findIndex(p => p.id === playerId);
  if (state.status !== 'playing') return { ok: false, msg: 'game is over' };
  if (idx !== state.currentPlayerIndex) return { ok: false, msg: 'not your turn' };
  if (state.deck.length === 0) reshuffle(state);
  if (state.deck.length === 0) return { ok: false, msg: 'no cards' };
  const card = state.deck.pop();
  state.hands[playerId].push(card);
  const n = state.players.length;
  state.currentPlayerIndex = (state.currentPlayerIndex + state.direction + n) % n;
  for (const p of state.players) p.handCount = state.hands[p.id].length;
  return { ok: true, state, drawn: card };
}

function publicState(state, forPlayerId) {
  const hands = {};
  for (const pid of Object.keys(state.hands)) {
    hands[pid] = pid === forPlayerId ? state.hands[pid] : state.hands[pid].map(c => ({ hidden: true }));
  }
  return {
    players: state.players,
    hands,
    deckCount: state.deck.length,
    discard: state.discard,
    currentPlayerIndex: state.currentPlayerIndex,
    direction: state.direction,
    chosenColor: state.chosenColor,
    status: state.status,
    winner: state.winner
  };
}

module.exports = { createDeck, shuffle, canPlay, initGame, applyCard, drawCard, publicState };
