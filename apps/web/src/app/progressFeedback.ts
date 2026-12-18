/** 今日卡进度的本地反馈文案：纯函数，方便单测。 */

/** 进度夹在 0–100，避免连点冲过头。 */
export function clampProgress(current: number, delta: number): number {
  return Math.min(100, Math.max(0, current + delta));
}

/** toast 的正负号跟 delta 走，负号用减号字形。 */
export function progressToast(delta: number): { text: string; actionLabel: string } {
  return { text: delta > 0 ? `已 +${delta}` : `已 −${Math.abs(delta)}`, actionLabel: '撤销' };
}

/** 写入失败时的就地提示：说清这次改动只在本机生效。 */
export function saveFailureMessage(delta: number): string {
  if (delta === 0) {
    return '存不了：这次改动只在本机这次会话里生效。';
  }
  const sign = delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
  return `存不了：${sign} 只在本机这次会话里生效。`;
}
