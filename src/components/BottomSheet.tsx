import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}

const IOS_SHEET_EASE = [0.32, 0.72, 0, 1] as const;

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

export function BottomSheet({
  open,
  title,
  description,
  onClose,
  children,
  maxWidth = 'md:max-w-lg',
}: BottomSheetProps) {
  const isDesktop = useIsDesktop();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const panelVariants = isDesktop
    ? {
        initial: { opacity: 0, scale: 0.96, y: 10 },
        animate: {
          opacity: 1,
          scale: 1,
          y: 0,
          transition: { duration: 0.19, ease: IOS_SHEET_EASE },
        },
        exit: {
          opacity: 0,
          scale: 0.96,
          y: 8,
          transition: { duration: 0.14, ease: [0.4, 0, 1, 1] as const },
        },
      }
    : {
        initial: { y: '100%', opacity: 1 },
        animate: {
          y: 0,
          opacity: 1,
          transition: { duration: 0.24, ease: IOS_SHEET_EASE },
        },
        exit: {
          y: '100%',
          opacity: 1,
          transition: { duration: 0.18, ease: [0.4, 0, 1, 1] as const },
        },
      };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.18, ease: 'easeOut' } }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: 'easeIn' } }}
            className="absolute inset-0"
            style={{
              backgroundColor: 'var(--backdrop)',
              willChange: 'opacity',
            }}
            onClick={onClose}
          />
          <motion.div
            variants={panelVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            drag={isDesktop ? false : 'y'}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.28 }}
            onDragEnd={(_, info) => {
              if (!isDesktop && (info.offset.y > 100 || info.velocity.y > 550)) onClose();
            }}
            className={`liquid-glass-overlay relative z-10 flex max-h-[94dvh] w-full ${maxWidth} flex-col rounded-t-[28px] border-t md:max-h-[88dvh] md:rounded-3xl md:border`}
            style={{
              borderColor: 'var(--border-strong)',
              willChange: 'transform, opacity',
            }}
          >
            {/* Mobile drag handle */}
            <div className="flex justify-center pt-3 pb-1 md:hidden">
              <span
                className="h-1.5 w-10 rounded-full"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
            </div>

            <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-2 md:pt-5">
              <div className="min-w-0">
                <h2
                  className="font-display text-[15.5px] font-bold tracking-tight sm:text-lg"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {title}
                </h2>
                {description && (
                  <p className="mt-1 text-[12px] leading-snug sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] wakeel-scroll">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
