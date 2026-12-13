interface ProgressRingProps {
  value: number;
  size?: number;
}

/** 卡片头部的小圆环：中心显示百分比，进度变化走 CSS 过渡。 */
export function ProgressRing({ value, size = 26 }: ProgressRingProps): React.JSX.Element {
  const percent = Math.min(100, Math.max(0, Math.round(value)));
  const stroke = 2.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <span className="progress-ring" style={{ width: size, height: size }} role="img" aria-label={`进度 ${percent}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--line-strong)" strokeWidth={stroke} />
        <circle
          className="progress-ring-arc"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          style={{ strokeDashoffset: circumference * (1 - percent / 100) }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="progress-ring-text">{percent}</span>
    </span>
  );
}
