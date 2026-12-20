import type { ReactElement } from 'react';
import type { TabKey } from '../app/tabs';

const paint = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function svg(children: ReactElement): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" {...paint}>
      {children}
    </svg>
  );
}

export const TAB_ICONS: Record<TabKey, ReactElement> = {
  today: svg(
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.8v2.2M12 19v2.2M2.8 12h2.2M19 12h2.2M5.7 5.7l1.5 1.5M16.8 16.8l1.5 1.5M18.3 5.7l-1.5 1.5M7.2 16.8l-1.5 1.5" />
    </>,
  ),
  pool: svg(
    <>
      <path d="M12 3l8 4.5-8 4.5-8-4.5L12 3z" />
      <path d="M4 12.2l8 4.5 8-4.5M4 16.6l8 4.5 8-4.5" />
    </>,
  ),
  schedule: svg(
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
    </>,
  ),
  routines: svg(
    <>
      <path d="M4 9.5V8a4 4 0 0 1 4-4h9" />
      <path d="M14.6 1.6L17 4l-2.4 2.4" />
      <path d="M20 14.5V16a4 4 0 0 1-4 4H7" />
      <path d="M9.4 22.4L7 20l2.4-2.4" />
    </>,
  ),
  stats: svg(<path d="M5 20V10M12 20V4.5M19 20v-7" />),
  settings: svg(
    <>
      <path d="M3.5 8.5h6M14.5 8.5h6M3.5 16h8M19.5 16h1" />
      <circle cx="12" cy="8.5" r="2.4" />
      <circle cx="16" cy="16" r="2.4" />
    </>,
  ),
  admin: svg(
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3.4v2.2M12 18.4v2.2M3.4 12h2.2M18.4 12h2.2" />
    </>,
  ),
};
