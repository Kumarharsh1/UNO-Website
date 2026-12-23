"""Agents for UNO: random, heuristic, and tabular Q-learning."""
import random
from uno_env import UnoEnv


class RandomAgent:
    def act(self, env, player):
        acts = env.legal_actions(player)
        return random.choice(acts)


class HeuristicAgent:
    """Play highest-value action cards first; prefer matching color; draw if none."""
    PRIORITY = {'wild_draw4': 5, 'draw2': 4, 'skip': 3, 'reverse': 2, 'wild': 1}

    def act(self, env, player):
        acts = env.legal_actions(player)
        plays = [a for a in acts if a[0] == 'play']
        if not plays:
            return ('draw', None)
        # score each playable card
        def score(a):
            card = env.hands[player][a[1]]
            base = self.PRIORITY.get(card['value'], 0)
            # prefer to keep hand small: playing any card is good
            return base
        plays.sort(key=score, reverse=True)
        return plays[0]


class QLearningAgent:
    def __init__(self, alpha=0.1, gamma=0.95, eps=0.3, eps_decay=0.9995, eps_min=0.05):
        self.q = {}  # state -> {action_index: value}
        self.alpha = alpha
        self.gamma = gamma
        self.eps = eps
        self.eps_decay = eps_decay
        self.eps_min = eps_min

    def _state(self, env, player):
        return env.state_key(player)

    def act(self, env, player):
        acts = env.legal_actions(player)
        if random.random() < self.eps:
            return random.choice(acts)
        s = self._state(env, player)
        qs = self.q.get(s, {})
        # map action to index
        best_val = -1e9
        best = acts[0]
        for i, a in enumerate(acts):
            v = qs.get(i, 0.0)
            if v > best_val:
                best_val = v
                best = a
        return best

    def update(self, s, a_idx, reward, s_next, acts_next_count, done):
        qs = self.q.setdefault(s, {})
        old = qs.get(a_idx, 0.0)
        if done:
            target = reward
        else:
            nqs = self.q.get(s_next, {})
            max_next = max([nqs.get(i, 0.0) for i in range(acts_next_count)], default=0.0)
            target = reward + self.gamma * max_next
        qs[a_idx] = old + self.alpha * (target - old)

    def decay(self):
        self.eps = max(self.eps_min, self.eps * self.eps_decay)

    def save(self, path):
        import json
        with open(path, 'w') as f:
            json.dump({str(k): v for k, v in self.q.items()}, f)

    def load(self, path):
        import json
        with open(path) as f:
            raw = json.load(f)
        self.q = {eval(k): v for k, v in raw.items()}
