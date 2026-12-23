const mongoose = require('mongoose');

const GameSchema = new mongoose.Schema({
  players: [{ userId: String, name: String, finalHandCount: Number }],
  winnerId: String,
  startedAt: { type: Date, default: Date.now },
  endedAt: Date,
  moves: { type: Number, default: 0 }
});

module.exports = mongoose.model('Game', GameSchema);
