interface RadarSeries {
  label: string;
  color: string;
  values: {
    strength: number;
    speed: number;
    durability: number;
    intelligence: number;
    energyProjection: number;
    combatSkills: number;
  };
}

const AXES: Array<{ key: keyof RadarSeries['values']; label: string }> = [
  { key: 'strength', label: 'STR' },
  { key: 'speed', label: 'SPD' },
  { key: 'durability', label: 'DUR' },
  { key: 'intelligence', label: 'INT' },
  { key: 'energyProjection', label: 'ENG' },
  { key: 'combatSkills', label: 'CMB' },
];

export function RadarChart({ series, size = 280 }: { series: RadarSeries[]; size?: number }) {
  const center = size / 2;
  const radius = Math.round(size * 0.365);
  const levels = [25, 50, 75, 100];

  const pointAt = (index: number, value: number) => {
    const angle = (Math.PI * 2 * index) / AXES.length - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, value)) / 100) * radius;
    return {
      x: center + Math.cos(angle) * r,
      y: center + Math.sin(angle) * r,
    };
  };

  return (
    <div className="flex flex-col items-center">
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-auto" style={{ maxWidth: `${size + 20}px` }} role="img" aria-label="Attribute radar comparison">
        {levels.map((lvl) => {
          const pts = AXES.map((_, idx) => {
            const p = pointAt(idx, lvl);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          }).join(' ');
          return (
            <polygon
              key={lvl}
              points={pts}
              fill="none"
              stroke="rgba(152,163,184,0.16)"
              strokeWidth="1"
            />
          );
        })}

        {AXES.map((axis, idx) => {
          const edge = pointAt(idx, 100);
          const labelPos = pointAt(idx, 120);
          return (
            <g key={axis.key}>
              <line
                x1={center}
                y1={center}
                x2={edge.x}
                y2={edge.y}
                stroke="rgba(152,163,184,0.16)"
                strokeWidth="1"
              />
              <text
                x={labelPos.x}
                y={labelPos.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#98A3B8"
                fontSize="11"
                fontWeight="600"
                className="font-mono"
              >
                {axis.label}
              </text>
            </g>
          );
        })}

        {series.map((s) => {
          const pts = AXES.map((axis, idx) => {
            const p = pointAt(idx, s.values[axis.key]);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          }).join(' ');
          return (
            <g key={s.label}>
              <polygon
                points={pts}
                fill={s.color}
                fillOpacity="0.22"
                stroke={s.color}
                strokeWidth="2.2"
              />
              {AXES.map((axis, idx) => {
                const p = pointAt(idx, s.values[axis.key]);
                return (
                  <circle
                    key={`${s.label}-${axis.key}`}
                    cx={p.x}
                    cy={p.y}
                    r="3.2"
                    fill={s.color}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>

      <div className="flex flex-wrap items-center justify-center gap-4 mt-2 text-xs text-[#98A3B8]">
        {series.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
            <span className="text-[#F5F6FA] font-medium">{s.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
