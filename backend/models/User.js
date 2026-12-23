const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true },
  passwordHash: { type: String, required: true },
  stats: {
    gamesPlayed: { type: Number, default: 0 },
    gamesWon: { type: Number, default: 0 },
    cardsPlayed: { type: Number, default: 0 },
    // learned preferences: counts of colors/values played
    colorPrefs: { type: Map, of: Number, default: {} },
    valuePrefs: { type: Map, of: Number, default: {} }
  },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('User', UserSchema);
