export interface PlaceholderItem {
  code: string;
  text: string;
}

interface PagePlaceholderProps {
  title: string;
  description: string;
  items: PlaceholderItem[];
}

export function PagePlaceholder({ title, description, items }: PagePlaceholderProps) {
  return (
    <section className="page">
      <h2 className="page-title">{title}</h2>
      <p className="page-description">{description}</p>

      <div className="empty-state">骨架阶段：页面与数据层尚未接通</div>

      <ul className="fr-list">
        {items.map((item) => (
          <li key={item.code}>
            <span className="fr-code">{item.code}</span>
            <span>{item.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
