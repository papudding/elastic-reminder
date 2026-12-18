export interface ToastInput {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastMessage extends ToastInput {
  id: number;
}

export interface ToastState {
  current: ToastMessage | null;
}

export const emptyToastState: ToastState = { current: null };

/** 同一时刻只显示一条：新消息直接顶掉旧的。 */
export function pushToast(_state: ToastState, input: ToastInput, id: number): ToastState {
  return { current: { ...input, id } };
}

export function dismissToast(state: ToastState, id: number): ToastState {
  return state.current !== null && state.current.id === id ? emptyToastState : state;
}
