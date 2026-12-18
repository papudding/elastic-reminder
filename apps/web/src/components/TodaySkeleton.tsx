export function TodaySkeleton() {
  return (
    <div className="today-skeleton" aria-hidden="true">
      <div className="skeleton-block skeleton-title" />
      <div className="skeleton-block skeleton-sub" />
      <div className="skeleton-block skeleton-strip" />
      {[0, 1, 2].map((index) => (
        <div key={index} className="card skeleton-card">
          <div className="skeleton-row">
            <div className="skeleton-block skeleton-tag" />
            <div className="skeleton-block skeleton-meta" />
          </div>
          <div className="skeleton-block skeleton-line" />
          <div className="skeleton-block skeleton-line skeleton-line-short" />
        </div>
      ))}
    </div>
  );
}
