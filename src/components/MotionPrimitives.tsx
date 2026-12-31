import { motion, useReducedMotion } from 'framer-motion';
import { BottomSheet } from './BottomSheet';
import { SHIELD_SPRING } from '../lib/motion';

/* ----------------------- Subtle GPU Ambient Backdrop ---------------------- */

export function AmbientBackdrop() {
  const reduced = useReducedMotion();

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      aria-hidden="true"
    >
      {/* Fine architectural dot texture that softens through frosted glass */}
      <div className="glass-backdrop-grid absolute inset-0 opacity-85" />

      {/* Top-left sculpted monochrome orb */}
      <motion.div
        animate={reduced ? undefined : { x: ['-4%', '5%', '-4%'], y: ['-3%', '4%', '-3%'] }}
        transition={{ duration: 20, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -left-28 -top-28 h-[460px] w-[460px] rounded-full"
        style={{
          background: 'radial-gradient(circle at 42% 42%, var(--glass-orb-strong) 0%, var(--glass-orb-soft) 36%, transparent 68%)',
          willChange: reduced ? undefined : 'transform',
        }}
      />

      {/* Top-right luminous refraction orb */}
      <motion.div
        animate={reduced ? undefined : { x: ['4%', '-5%', '4%'], y: ['-2%', '5%', '-2%'] }}
        transition={{ duration: 24, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -right-24 top-[6%] h-[420px] w-[420px] rounded-full"
        style={{
          background: 'radial-gradient(circle at 55% 45%, var(--glass-orb-mid) 0%, var(--glass-orb-soft) 40%, transparent 70%)',
          willChange: reduced ? undefined : 'transform',
        }}
      />

      {/* Mid-canvas floating bokeh sphere behind main cards */}
      <motion.div
        animate={reduced ? undefined : { x: ['-3%', '4%', '-3%'], y: ['2%', '-4%', '2%'], scale: [0.96, 1.06, 0.96] }}
        transition={{ duration: 28, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute left-[38%] top-[28%] h-[360px] w-[360px] rounded-full"
        style={{
          background: 'radial-gradient(circle at 38% 36%, var(--glass-orb-strong) 0%, transparent 66%)',
          willChange: reduced ? undefined : 'transform',
        }}
      />

      {/* Bottom-left frosted depth orb (sits behind sidebar footer & mobile dock) */}
      <motion.div
        animate={reduced ? undefined : { x: ['-3%', '5%', '-3%'], y: ['4%', '-4%', '4%'] }}
        transition={{ duration: 26, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -bottom-32 left-[8%] h-[440px] w-[440px] rounded-full"
        style={{
          background: 'radial-gradient(circle at 46% 52%, var(--glass-orb-mid) 0%, var(--glass-orb-soft) 38%, transparent 68%)',
          willChange: reduced ? undefined : 'transform',
        }}
      />

      {/* Bottom-right sculpted orb behind floating controls & composer */}
      <motion.div
        animate={reduced ? undefined : { x: ['3%', '-5%', '3%'], y: ['4%', '-3%', '4%'] }}
        transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -bottom-24 -right-24 h-[420px] w-[420px] rounded-full"
        style={{
          background: 'radial-gradient(circle at 50% 50%, var(--glass-orb-strong) 0%, var(--glass-orb-soft) 38%, transparent 70%)',
          willChange: reduced ? undefined : 'transform',
        }}
      />

      {/* Delicate diagonal architectural light band for crisp glass edge contrast */}
      <div
        className="absolute -left-[12%] top-[36%] h-[180px] w-[124%] -rotate-6 opacity-45"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, var(--glass-orb-soft) 28%, var(--glass-orb-strong) 50%, var(--glass-orb-soft) 72%, transparent 100%)',
        }}
      />
    </div>
  );
}

/* --------------------- Subtle Task Completion Burst ----------------------- */

const BURST_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

export function CompletionBurst({ active }: { active: boolean }) {
  const reduced = useReducedMotion();
  if (!active || reduced) return null;

  return (
    <span
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
      aria-hidden="true"
    >
      {BURST_ANGLES.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const dx = Math.cos(rad) * 20;
        const dy = Math.sin(rad) * 20;
        return (
          <motion.span
            key={deg}
            initial={{ x: 0, y: 0, scale: 1, opacity: 1 }}
            animate={{ x: dx, y: dy, scale: 0.25, opacity: 0 }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            className="absolute h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        );
      })}
    </span>
  );
}

/* ------------------------ Animated Loading Skeleton ----------------------- */

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <motion.div
          key={i}
          animate={{ opacity: [0.45, 0.85, 0.45] }}
          transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.14, ease: 'easeInOut' }}
          className="rounded-2xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="h-3.5 w-2/3 rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }} />
          <div className="mt-2.5 h-2.5 w-1/3 rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }} />
        </motion.div>
      ))}
    </div>
  );
}

/* ----------------------- Animated Confirmation Sheet ---------------------- */

interface ConfirmSheetProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmSheet({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: ConfirmSheetProps) {
  return (
    <BottomSheet open={open} title={title} description={description} onClose={onCancel}>
      <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          transition={SHIELD_SPRING}
          onClick={onCancel}
          className="min-h-[48px] rounded-full border px-5 text-sm font-medium hover:bg-[var(--bg-hover)]"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          {cancelLabel}
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          transition={SHIELD_SPRING}
          onClick={() => {
            onConfirm();
            onCancel();
          }}
          className="min-h-[48px] rounded-full px-6 text-sm font-semibold"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          {confirmLabel}
        </motion.button>
      </div>
    </BottomSheet>
  );
}
