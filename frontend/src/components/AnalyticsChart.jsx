const WIDTH = 720;
const HEIGHT = 250;
const LEFT = 42;
const RIGHT = 16;
const TOP = 22;
const BASELINE = 188;

function formatDate(value) {
  const parsed = new Date(value + "T00:00:00Z");
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC"
  }).format(parsed);
}

export default function AnalyticsChart({ dailyClicks }) {
  const plotWidth = WIDTH - LEFT - RIGHT;
  const plotHeight = BASELINE - TOP;
  const highestCount = Math.max(0, ...dailyClicks.map((entry) => entry.clicks));
  const scale = Math.max(1, highestCount);
  const ticks = Array.from(new Set([0, Math.ceil(scale / 2), scale])).sort((a, b) => a - b);
  const step = dailyClicks.length ? plotWidth / dailyClicks.length : plotWidth;
  const barWidth = Math.min(42, step * 0.52);

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={"0 0 " + WIDTH + " " + HEIGHT}
        role="img"
        aria-label="Daily click activity chart"
        className="block h-auto w-full overflow-visible text-slate-500 dark:text-slate-400"
      >
        {ticks.map((tick) => {
          const y = BASELINE - (tick / scale) * plotHeight;
          return (
            <g key={tick}>
              <line x1={LEFT} x2={WIDTH - RIGHT} y1={y} y2={y} stroke="currentColor" className="text-slate-100 dark:text-slate-800" />
              <text x={LEFT - 10} y={y + 3} textAnchor="end" fontSize="10" fill="currentColor">{tick}</text>
            </g>
          );
        })}
        <line x1={LEFT} x2={WIDTH - RIGHT} y1={BASELINE} y2={BASELINE} stroke="currentColor" className="text-slate-200 dark:text-slate-700" />
        {dailyClicks.map((entry, index) => {
          const count = Math.max(0, entry.clicks);
          const height = count === 0 ? 0 : Math.max(4, (count / scale) * plotHeight);
          const x = LEFT + step * index + (step - barWidth) / 2;
          const y = BASELINE - height;
          const label = formatDate(entry.date);

          return (
            <g key={entry.date}>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={height}
                rx="5"
                fill="#4f46e5"
                className="transition-opacity hover:opacity-80"
              >
                <title>{label + ": " + count + (count === 1 ? " click" : " clicks")}</title>
              </rect>
              <text x={x + barWidth / 2} y={Math.max(TOP - 2, y - 7)} textAnchor="middle" fontSize="10" fontWeight="600" fill="currentColor">
                {count}
              </text>
              <text x={x + barWidth / 2} y={BASELINE + 24} textAnchor="middle" fontSize="10" fill="currentColor">
                {label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
