export const UNSUPPORTED_SPEECH_GUIDE =
  '当前浏览器暂不支持内置语音识别，建议使用 Chrome / Edge，或直接使用系统听写快捷键（Windows 按 Win+H / macOS 连按两次 Fn）。';

export function formatSpeechError(errorCode?: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return '麦克风权限被拒绝：请点击浏览器地址栏左侧权限图标允许本站点使用麦克风，然后重试。';
    case 'no-speech':
      return '未检测到人声输入，请靠近麦克风清晰说话后重试。';
    case 'audio-capture':
      return '未检测到可用麦克风设备，请检查系统音频输入设置或耳机连接。';
    case 'network':
      return '语音识别服务连接异常，请检查网络或改用键盘 / 系统听写（Win+H / macOS 听写）。';
    case 'aborted':
      return '';
    default:
      return '语音识别暂时中断，请重试或改用键盘 / 系统听写（Win+H / macOS 听写）。';
  }
}

export function mergeSpeechTranscript(
  current: string,
  addition: string,
  maxLength = 4_000,
): string {
  const cleanAdd = addition.trim();
  if (!cleanAdd) return current.slice(0, maxLength);
  if (!current) return cleanAdd.slice(0, maxLength);

  const needsSpace = /[A-Za-z0-9]$/.test(current) && /^[A-Za-z0-9]/.test(cleanAdd);
  const joined = needsSpace ? `${current} ${cleanAdd}` : `${current}${cleanAdd}`;
  return joined.slice(0, maxLength);
}
