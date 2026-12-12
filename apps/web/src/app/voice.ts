export type VoiceAvailability = 'ready' | 'insecure' | 'unsupported';

interface VoiceScope {
  isSecureContext?: boolean;
  SpeechRecognition?: unknown;
  webkitSpeechRecognition?: unknown;
}

/**
 * 语音识别只在「有接口 + 安全上下文」时可用：
 * 手机上常见两种情况——http 打开（Tailscale IP 直连）时浏览器会拒绝，
 * 以及 Safari 这类压根没实现该接口的浏览器。
 */
export function voiceAvailability(scope: VoiceScope = window as unknown as VoiceScope): VoiceAvailability {
  const hasRecognizer = scope.SpeechRecognition !== undefined || scope.webkitSpeechRecognition !== undefined;
  if (!hasRecognizer) {
    return 'unsupported';
  }
  if (scope.isSecureContext === false) {
    return 'insecure';
  }
  return 'ready';
}

export function voiceHint(availability: VoiceAvailability): string {
  switch (availability) {
    case 'insecure':
      return '语音输入要 https 才启用：现在是 http 打开，先用键盘打字；换成 https 地址后这里会出现语音按钮。';
    case 'unsupported':
      return '这个浏览器没有语音识别接口，直接打字一样能用，AI 解析不受影响。';
    default:
      return '';
  }
}
