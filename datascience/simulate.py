"""Monte Carlo simulation of UNO: win rates, game length, first-move advantage."""
import random
import numpy as np
from uno_env import UnoEnv
from agents import RandomAgent, HeuristicAgent

def run_games(num_games=2000, num_players=4, agent_factory=None):
    if agent_factory is None:
        agent_factory = lambda: RandomAgent()
    wins = [0]*num_players
    lengths = []
    for _ in range(num_games):
        env = UnoEnv(num_players=num_players)
        agents = [agent_factory() for _ in range(num_players)]
        env.reset()
        while not env.done:
            p = env.current
            action = agents[p].act(env, p)
            env.step(action)
        if env.winner is not None:
            wins[env.winner] += 1
        lengths.append(env.moves)
    return wins, lengths

def main():
    for np_ in [2, 3, 4]:
        wins, lengths = run_games(num_games=1000, num_players=np_)
        print(f"players={np_}: win rates={[round(w/1000,3) for w in wins]}, avg_len={np.mean(lengths):.1f}, min={min(lengths)}, max={max(lengths)}")
    # heuristic vs random
    def hf(): return HeuristicAgent()
    wins, lengths = run_games(num_games=1000, num_players=4, agent_factory=hf)
    print(f"heuristic (all): win rates={[round(w/1000,3) for w in wins]}, avg_len={np.mean(lengths):.1f}")

if __name__ == '__main__':
    main()
