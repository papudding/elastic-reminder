/** 页签之外的跳转（比如从设置进运维面板）。 */
let handler: ((tab: string) => void) | null = null;

export function registerNavigate(fn: ((tab: string) => void) | null): void {
  handler = fn;
}

export function navigateTo(tab: string): void {
  handler?.(tab);
}
