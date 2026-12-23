"""Train a Q-learning agent against random/heuristic opponents."""
import random
from uno_env import UnoEnv
from agents import QLearningAgent, RandomAgent, HeuristicAgent

def play_one_game(agents, num_players=4, q_player=0):
    env = UnoEnv(num_players=num_players)
    obs = env.reset()
    # pending transition for q agent
    pending = None  # (s, a_idx, acts_count)
    # map player->agent
    # agents list length num_players
    while not env.done:
        p = env.current
        agent = agents[p]
        acts = env.legal_actions(p)
        # for q agent, need index of chosen action
        if isinstance(agent, QLearningAgent):
            # choose with exploration
            if random.random() < agent.eps:
                a_idx = random.randrange(len(acts))
                action = acts[a_idx]
            else:
                s = env.state_key(p)
                qs = agent.q.get(s, {})
                best_val = -1e9
                a_idx = 0
                for i, a in enumerate(acts):
                    v = qs.get(i, 0.0)
                    if v > best_val:
                        best_val = v
                        a_idx = i
                action = acts[a_idx]
            # update previous pending transition with current state as s_next
            if pending is not None:
                ps, pa, pc = pending
                # reward 0 for non-terminal so far; finalize at end
                agent.update(ps, pa, 0.0, env.state_key(p), len(acts), False)
                pending = None
            s_now = env.state_key(p)
            # store pending; reward filled later
            pending = (s_now, a_idx, len(acts))
            obs, reward, done, info = env.step(action)
            if done:
                # finalize pending with win reward
                if env.winner == p and isinstance(agent, QLearningAgent):
                    agent.update(pending[0], pending[1], 1.0, None, 0, True)
                elif isinstance(agent, QLearningAgent) and pending is not None:
                    agent.update(pending[0], pending[1], 0.0, None, 0, True)
                pending = None
        else:
            action = agent.act(env, p)
            obs, reward, done, info = env.step(action)
    # decay
    for a in agents:
        if isinstance(a, QLearningAgent):
            a.decay()
    return env.winner

def train(episodes=2000, num_players=4, save_path='qtable.json'):
    q = QLearningAgent()
    agents = [q] + [RandomAgent() for _ in range(num_players-1)]
    wins = {i: 0 for i in range(num_players)}
    for ep in range(episodes):
        w = play_one_game(agents, num_players=num_players, q_player=0)
        wins[w] += 1
        if (ep+1) % 200 == 0:
            print(f"ep {ep+1}: q wins {wins[0]} ({wins[0]/(ep+1)*100:.1f}%)")
    q.save(save_path)
    print("saved", save_path)
    return q

if __name__ == '__main__':
    train(episodes=500)
