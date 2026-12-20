import type { ReactNode } from 'react';

interface PageColumnsProps {
  primary: ReactNode;
  rail: ReactNode;
  railLabel?: string;
}

export function PageColumns({ primary, rail, railLabel }: PageColumnsProps) {
  return (
    <div className="page-columns">
      <div className="page-primary">{primary}</div>
      <aside className="page-rail" aria-label={railLabel}>{rail}</aside>
    </div>
  );
}
