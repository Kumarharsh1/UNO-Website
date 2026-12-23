"""Analyze UNO telemetry: win rates, game length distributions, action-card impact."""
import json
import numpy as np
import matplotlib.pyplot as plt
from simulate import run_games
from agents import RandomAgent

def main():
    results = {}
    for np_ in [2, 3, 4]:
        wins, lengths = run_games(num_games=2000, num_players=np_)
        results[f'players_{np_}'] = {
            'win_rates': [w/2000 for w in wins],
            'avg_length': float(np.mean(lengths)),
            'std_length': float(np.std(lengths)),
            'min_length': int(min(lengths)),
            'max_length': int(max(lengths)),
        }
        # histogram
        plt.figure()
        plt.hist(lengths, bins=30, color='steelblue', edgecolor='black')
        plt.title(f'Game length distribution ({np_} players)')
        plt.xlabel('moves'); plt.ylabel('count')
        plt.savefig(f'game_length_{np_}players.png')
        plt.close()

    with open('results.json', 'w') as f:
        json.dump(results, f, indent=2)
    print(json.dumps(results, indent=2))

if __name__ == '__main__':
    main()
