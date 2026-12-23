"""UNO game environment (Python) for simulation and RL training."""
import random
from copy import deepcopy

COLORS = ['red', 'blue', 'green', 'yellow']
ACTIONS = ['skip', 'reverse', 'draw2']


def make_deck():
    deck = []
    did = 0
    for color in COLORS:
        deck.append({'id': did, 'color': color, 'value': '0', 'type': 'number'}); did += 1
        for n in range(1, 10):
            for _ in range(2):
                deck.append({'id': did, 'color': color, 'value': str(n), 'type': 'number'}); did += 1
        for a in ACTIONS:
            for _ in range(2):
                deck.append({'id': did, 'color': color, 'value': a, 'type': 'action'}); did += 1
    for _ in range(4):
        deck.append({'id': did, 'color': 'wild', 'value': 'wild', 'type': 'wild'}); did += 1
        deck.append({'id': did, 'color': 'wild', 'value': 'wild_draw4', 'type': 'wild'}); did += 1
    return deck


def shuffle(deck):
    d = list(deck)
    random.shuffle(d)
    return d


def can_play(card, top, chosen_color):
    if card['type'] == 'wild':
        return True
    top_color = chosen_color if chosen_color else top['color']
    if card['color'] == top_color:
        return True
    if card['value'] == top['value']:
        return True
    return False


class UnoEnv:
    """Multi-player UNO environment. Returns (state, reward, done, info)."""

    def __init__(self, num_players=4, seed=None):
        self.num_players = num_players
        if seed is not None:
            random.seed(seed)
        self.reset()

    def reset(self):
        deck = shuffle(make_deck())
        self.hands = [[] for _ in range(self.num_players)]
        for _ in range(7):
            for i in range(self.num_players):
                self.hands[i].append(deck.pop())
        # first discard not wild_draw4
        first = deck.pop()
        while first['value'] == 'wild_draw4':
            deck.insert(0, first)
            first = deck.pop()
        self.discard = [first]
        self.deck = deck
        self.current = 0
        self.direction = 1
        self.chosen_color = None
        self.done = False
        self.winner = None
        self.moves = 0
        self.max_moves = 2000
        return self._obs()

    def _top(self):
        return self.discard[-1]

    def legal_actions(self, player=None):
        if player is None:
            player = self.current
        hand = self.hands[player]
        top = self._top()
        acts = []
        for i, c in enumerate(hand):
            if can_play(c, top, self.chosen_color):
                acts.append(('play', i))
        acts.append(('draw', None))
        return acts

    def step(self, action):
        """action: ('play', idx) or ('draw', None). Optional chosen_color for wild via env auto-pick."""
        if self.done:
            return self._obs(), 0, True, {}
        if self.moves >= self.max_moves:
            self.done = True
            self.winner = None
            return self._obs(), 0, True, {'draw': True}
        player = self.current
        reward = 0
        info = {}
        if action[0] == 'draw':
            if not self.deck:
                self._reshuffle()
            if self.deck:
                self.hands[player].append(self.deck.pop())
            # advance
            self._advance()
            self.moves += 1
            return self._obs(), reward, self.done, info

        # play
        idx = action[1]
        hand = self.hands[player]
        card = hand[idx]
        top = self._top()
        if not can_play(card, top, self.chosen_color):
            # illegal -> treat as draw
            if not self.deck:
                self._reshuffle()
            if self.deck:
                self.hands[player].append(self.deck.pop())
            self._advance()
            self.moves += 1
            return self._obs(), -1, self.done, {'illegal': True}

        hand.pop(idx)
        self.discard.append(card)
        self.chosen_color = None

        # effects
        skip = False
        n = self.num_players
        if card['value'] == 'skip':
            skip = True
        elif card['value'] == 'reverse':
            if n == 2:
                skip = True
            else:
                self.direction *= -1
        elif card['value'] == 'draw2':
            tgt = self._next(self.current)
            for _ in range(2):
                if not self.deck:
                    self._reshuffle()
                if self.deck:
                    self.hands[tgt].append(self.deck.pop())
            skip = True
        elif card['value'] == 'wild':
            # pick most common color in hand
            self.chosen_color = self._pick_color(player)
        elif card['value'] == 'wild_draw4':
            self.chosen_color = self._pick_color(player)
            tgt = self._next(self.current)
            for _ in range(4):
                if not self.deck:
                    self._reshuffle()
                if self.deck:
                    self.hands[tgt].append(self.deck.pop())
            skip = True

        # win check
        if len(hand) == 0:
            self.done = True
            self.winner = player
            reward = 1
            self.moves += 1
            return self._obs(), reward, True, {'winner': player}

        # advance: skip means skip one player
        steps = 2 if skip else 1
        self.current = (self.current + self.direction * steps) % n
        self.moves += 1
        return self._obs(), reward, self.done, info

    def _next(self, i):
        return (i + self.direction) % self.num_players

    def _advance(self):
        self.current = self._next(self.current)

    def _reshuffle(self):
        top = self.discard.pop()
        self.deck = shuffle(self.discard)
        self.discard = [top]

    def _pick_color(self, player):
        counts = {c: 0 for c in COLORS}
        for c in self.hands[player]:
            if c['color'] in counts:
                counts[c['color']] += 1
        return max(counts, key=lambda k: counts[k])

    def _obs(self):
        return {
            'current': self.current,
            'hand_sizes': [len(h) for h in self.hands],
            'top': self._top(),
            'chosen_color': self.chosen_color,
            'direction': self.direction,
        }

    def state_key(self, player=None):
        if player is None:
            player = self.current
        top = self._top()
        return (
            len(self.hands[player]),
            top['color'],
            top['value'],
            self.chosen_color,
            min(len(self.hands[i]) for i in range(self.num_players) if i != player),
        )
