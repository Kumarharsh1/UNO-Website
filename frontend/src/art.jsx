import React from 'react';

// Original cartoon characters, drawn in SVG so there are no image files to load
const LOOKS = [
  { body: '#ff8a5b', ears: 'cat' },
  { body: '#7ed957', ears: 'frog' },
  { body: '#6ec6ff', ears: 'antenna' },
  { body: '#c59bff', ears: 'bunny' },
];

export function Mascot({ type = 0, mood = 'happy', size = 80 }) {
  const { body, ears } = LOOKS[type % LOOKS.length];
  const ink = '#2b2350';
  const line = { stroke: ink, strokeWidth: 4, strokeLinejoin: 'round', fill: body };
  return (
    <svg className={`mascot ${mood}`} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      {ears === 'cat' && <path d="M18 45 L20 10 L45 28 M55 28 L80 10 L82 45" {...line} />}
      {ears === 'frog' && <><circle cx="30" cy="28" r="15" {...line} /><circle cx="70" cy="28" r="15" {...line} /></>}
      {ears === 'antenna' && <><path d="M50 30 V10" {...line} /><circle cx="50" cy="10" r="7" {...line} fill="#ffd93d" /></>}
      {ears === 'bunny' && <><ellipse cx="33" cy="22" rx="10" ry="20" {...line} /><ellipse cx="67" cy="22" rx="10" ry="20" {...line} /></>}
      <ellipse cx="50" cy="60" rx="40" ry="34" {...line} />
      <g className="eyes">
        <circle cx="36" cy="52" r="9" fill="#fff" /><circle cx="64" cy="52" r="9" fill="#fff" />
        <circle cx="37" cy="53" r="5" fill={ink} /><circle cx="63" cy="53" r="5" fill={ink} />
        <circle cx="39" cy="51" r="1.8" fill="#fff" /><circle cx="65" cy="51" r="1.8" fill="#fff" />
      </g>
      <circle cx="23" cy="66" r="6" fill="#ff5d8f" opacity=".45" /><circle cx="77" cy="66" r="6" fill="#ff5d8f" opacity=".45" />
      {mood === 'wow'
        ? <ellipse cx="50" cy="73" rx="7" ry="9" fill={ink} />
        : <path d="M38 68 Q50 84 62 68 Z" fill={ink} />}
    </svg>
  );
}

const SYMBOL = { skip: '🚫', reverse: '🔄', draw2: '+2', wild: '🌈', wild_draw4: '+4' };
const NAME = { skip: 'skip', reverse: 'reverse', draw2: 'draw two', wild: 'wild', wild_draw4: 'wild draw four' };

export function Card({ card, big, playable, dim, onClick, style }) {
  if (!card) return null;
  const symbol = SYMBOL[card.value] || card.value;
  return (
    <button
      type="button"
      className={`card ${card.color} ${big ? 'big' : ''} ${playable ? 'playable' : ''} ${dim ? 'dim' : ''}`}
      aria-label={`${card.color} ${NAME[card.value] || card.value}`}
      onClick={onClick}
      style={style}
    >
      <span className="corner top">{symbol}</span>
      <span className="bubble">{symbol}</span>
      <span className="corner bottom">{symbol}</span>
    </button>
  );
}

export function Sky() {
  return (
    <div className="sky" aria-hidden="true">
      <span className="sun" />
      {[1, 2, 3].map(i => <span key={i} className={`cloud c${i}`} />)}
      {['★', '●', '▲', '★', '●', '▲'].map((s, i) => <span key={i} className={`shape s${i}`}>{s}</span>)}
    </div>
  );
}

export function Confetti() {
  const colors = ['#ff5d5d', '#ffd93d', '#4ecb71', '#4aa8ff', '#c59bff'];
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 80 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, background: colors[i % 5], animationDelay: `${(i % 20) / 10}s` }} />
      ))}
    </div>
  );
}
