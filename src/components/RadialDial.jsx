'use client';

const OPTIONS = [
  { value: '0-5', label: '0–5', desc: 'Quiet over', angle: -55 },
  { value: '6-10', label: '6–10', desc: 'Steady over', angle: 0 },
  { value: '11+', label: '11+', desc: 'Big over', angle: 55 },
];

/**
 * Accessible half-circle radial prediction dial.
 * Exposed as a WAI-ARIA radiogroup; supports click/tap and Left/Right arrow keys.
 */
export default function RadialDial({ value, onChange, disabled = false }) {
  const activeIdx = Math.max(
    0,
    OPTIONS.findIndex((o) => o.value === value)
  );
  const active = OPTIONS[activeIdx] || OPTIONS[1];

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(OPTIONS[(activeIdx + 1) % OPTIONS.length].value);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(OPTIONS[(activeIdx - 1 + OPTIONS.length) % OPTIONS.length].value);
    }
  };

  return (
    <div>
      <svg
        viewBox="0 0 260 145"
        style={{ width: '100%', maxWidth: 280, display: 'block', margin: '0 auto' }}
        aria-hidden="true"
      >
        <path
          d="M 25 128 A 105 105 0 0 1 235 128"
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d="M 25 128 A 105 105 0 0 1 88 34"
          fill="none"
          stroke={value === '0-5' ? '#14B8A6' : 'rgba(20,184,166,0.28)'}
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d="M 96 31 A 105 105 0 0 1 164 31"
          fill="none"
          stroke={value === '6-10' ? '#F4B942' : 'rgba(244,185,66,0.28)'}
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d="M 172 34 A 105 105 0 0 1 235 128"
          fill="none"
          stroke={value === '11+' ? '#E83E78' : 'rgba(232,62,120,0.28)'}
          strokeWidth="16"
          strokeLinecap="round"
        />
        {/* Rotating needle */}
        <g
          transform={`translate(130, 128) rotate(${active.angle})`}
          style={{ transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        >
          <line x1="0" y1="0" x2="0" y2="-82" stroke="#FAF6F3" strokeWidth="4" strokeLinecap="round" />
          <circle cx="0" cy="0" r="10" fill="#14B8A6" stroke="#140F12" strokeWidth="3" />
        </g>
        <text x="130" y="108" textAnchor="middle" fill="#FFFFFF" fontFamily="Roboto Condensed, sans-serif" fontSize="22" fontWeight="700">
          {active.label} runs
        </text>
      </svg>

      <div
        role="radiogroup"
        aria-label="Predicted runs in next over"
        onKeyDown={handleKeyDown}
        style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 10 }}
      >
        {OPTIONS.map((opt) => {
          const selected = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className="btn tabular"
              style={{
                background: selected ? 'var(--accent-teal)' : 'var(--card-bg-alt)',
                color: selected ? '#05201c' : 'var(--text-main)',
                borderColor: selected ? 'var(--accent-teal)' : 'var(--card-border)',
                flexDirection: 'column',
                padding: '8px 6px',
                gap: 2,
              }}
            >
              <span style={{ fontSize: 16, fontWeight: 700 }}>{opt.label}</span>
              <span style={{ fontSize: 11, opacity: 0.85 }}>{opt.desc}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
