let audioCtx: AudioContext | null = null;
let unlockBound = false;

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

/** Unlock Web Audio on the first user gesture so deadline alarms can ring reliably. */
export function unlockAudio(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore unlock failures on restricted browsers.
  }
}

export function bindAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const onGesture = () => {
    unlockAudio();
    if (audioCtx && audioCtx.state === 'running') {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
      window.removeEventListener('touchstart', onGesture);
    }
  };
  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture, { passive: true });
  window.addEventListener('touchstart', onGesture, { passive: true });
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

/** Clear repeating alarm pattern for due / overdue tasks and reminders. */
export function playAlarmSound(): void {
  const ctx = getCtx();
  if (!ctx) return;
  playTone(ctx, 880, 0, 0.18, 0.14);
  playTone(ctx, 1175, 0.22, 0.18, 0.14);
  playTone(ctx, 880, 0.46, 0.18, 0.14);
  playTone(ctx, 1175, 0.68, 0.28, 0.16);
}
