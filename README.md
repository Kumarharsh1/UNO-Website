# UNO Multiplayer Card Game

A full-stack multiplayer UNO-like card game for 3-4 players. Each player gets 7 cards and aims to discard them first to win. Backend stores player data, tracks stats and learns from past games to suggest colors.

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
