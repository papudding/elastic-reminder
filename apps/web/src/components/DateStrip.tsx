const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

function shift(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days)).toISOString().slice(0, 10);
}

/** 以 date 所在周为一条：周一到周日。 */
export function DateStrip({ date, onChange }: { date: string; onChange: (next: string) => void }) {
  const base = new Date(`${date}T00:00:00Z`);
  const offset = (base.getUTCDay() + 6) % 7;
  const monday = shift(date, -offset);
  const days = Array.from({ length: 7 }, (_, index) => shift(monday, index));

  return (
    <div className="date-strip" role="group" aria-label="选择日期">
      {days.map((day) => {
        const value = new Date(`${day}T00:00:00Z`);
        const on = day === date;
        return (
          <button
            key={day}
            type="button"
            className={on ? 'date-cell date-cell-on' : 'date-cell'}
            aria-pressed={on}
            onClick={() => onChange(day)}
          >
            <span className="date-cell-week">{WEEKDAY_SHORT[value.getUTCDay()]}</span>
            <span className="date-cell-day">{value.getUTCDate()}</span>
          </button>
        );
      })}
    </div>
  );
}
