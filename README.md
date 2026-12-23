# UNO Multiplayer Card Game

A full-stack multiplayer UNO-like card game for 2-4 players. Each player gets 7 cards and aims to discard them first to win. Backend stores player data, tracks stats and learns from past games to suggest colors.

![UNO Party](docs/banner.svg)

## Play now: https://uno-kumarharsh.netlify.app

The first visit can take about a minute while the free server wakes up.

## How two players join

![Player 1 creates a room, player 2 joins, player 1 starts](docs/join.svg)

| Step | Player 1 | Player 2 |
|---|---|---|
| 1 | Open the game, press **New player** and register | Do the same with a different name |
| 2 | Press **New game** and send the room code to Player 2 | Type the code in **Friend's code** |
| 3 | Wait for Player 2 to appear | Press **Join** |
| 4 | Press **Start game** | Your 7 cards appear |

Testing alone? Use a normal window for Player 1 and an Incognito window (`Ctrl+Shift+N`) for Player 2. Up to 4 players can join the same room.

## How to play

![Playing a matching card](docs/play.svg)

1. Each player gets 7 cards. Player 1 goes first.
2. On your turn, tap a glowing card. It matches the colour, number or picture of the middle card.
3. No match? Tap the **DRAW** pile. You take one card and your turn ends.
4. The first player with no cards left wins.

| Card | What it does |
|---|---|
| 🚫 Skip | Next player misses a turn |
| 🔄 Reverse | Turns the order around. With 2 players, you play again |
| +2 | Next player takes 2 cards and misses a turn |
| 🌈 Wild | You choose the colour |
| +4 | You choose the colour. Next player takes 4 cards and misses a turn |

Lost your internet or refreshed the page? Open the game again and you return with the same cards. If you are away for 60 seconds on your turn, a card is drawn for you.

![Game screen](docs/game.png)

## Tech Stack
- Frontend: React (Vite)
- Backend: Node.js + Express + Socket.io
- Database: MongoDB (Mongoose)
- Real-time: WebSockets (Socket.io)

## Run locally

### Backend
```
cd backend
cp .env.example .env
npm install
npm start
```

### Frontend
```
cd frontend
npm install
npm run dev
```

Set `VITE_BACKEND_URL` in frontend to point at backend.

## Deploy
- Backend: Render (set MONGO_URI, JWT_SECRET, CLIENT_ORIGIN env vars)
- Frontend: Netlify (set VITE_BACKEND_URL to backend URL)

## Data Science / ML

The `datascience/` folder turns UNO into a simulation + ML project:

- `uno_env.py` — Python UNO environment (multi-player, gym-style).
- `agents.py` — RandomAgent, HeuristicAgent, QLearningAgent (tabular Q-learning).
- `simulate.py` — Monte Carlo simulation of win rates and game length.
- `train.py` — Train the Q-learning agent.
- `analysis.py` — Statistics + plots (game length distributions).

Run:
```
cd datascience
pip install -r requirements.txt
python simulate.py
python train.py
python analysis.py
```

Results are written to `datascience/results.json` and served by the backend at `/api/analysis`.
