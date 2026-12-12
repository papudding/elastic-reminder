import { describe, expect, it } from 'vitest';
import { voiceAvailability, voiceHint } from '../src/app/voice';

describe('voiceAvailability', () => {
  it('有接口且在安全上下文里可用', () => {
    expect(voiceAvailability({ isSecureContext: true, SpeechRecognition: class {} })).toBe('ready');
    expect(voiceAvailability({ isSecureContext: true, webkitSpeechRecognition: class {} })).toBe('ready');
  });

  it('没有接口判为不支持', () => {
    expect(voiceAvailability({ isSecureContext: true })).toBe('unsupported');
  });

  it('有接口但走 http 判为不安全上下文', () => {
    expect(voiceAvailability({ isSecureContext: false, webkitSpeechRecognition: class {} })).toBe('insecure');
  });

  it('提示文案能区分两种情况', () => {
    expect(voiceHint('insecure')).toContain('https');
    expect(voiceHint('unsupported')).toContain('没有语音识别接口');
    expect(voiceHint('ready')).toBe('');
  });
});
