let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume = 0.08
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + startOffset + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playWakeChime(): void {
  const ctx = getCtx();
  if (!ctx) return;
  playTone(ctx, 520, 0, 0.14, 0.07);
  playTone(ctx, 740, 0.11, 0.18, 0.07);
}

export function playPromptChime(): void {
  const ctx = getCtx();
  if (!ctx) return;
  playTone(ctx, 440, 0, 0.16, 0.06);
}

export function playConfirmChime(): void {
  const ctx = getCtx();
  if (!ctx) return;
  playTone(ctx, 660, 0, 0.12, 0.06);
  playTone(ctx, 880, 0.1, 0.2, 0.07);
}

export function playAlarmSound(): void {
  const ctx = getCtx();
  if (!ctx) return;
  playTone(ctx, 780, 0, 0.2, 0.1);
  playTone(ctx, 780, 0.28, 0.2, 0.1);
  playTone(ctx, 980, 0.56, 0.35, 0.11);
}
