export const SHIELD_SPRING = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 30,
  mass: 0.85,
};

export const SHIELD_SOFT_SPRING = {
  type: 'spring' as const,
  stiffness: 280,
  damping: 26,
};

export const SHIELD_EASE = [0.22, 1, 0.36, 1] as const;

export const PAGE_TRANSITION = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
  transition: { duration: 0.11, ease: SHIELD_EASE },
};

export const STAGGER_CONTAINER = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.025,
      delayChildren: 0.01,
    },
  },
};

export const STAGGER_ITEM = {
  hidden: { opacity: 0, y: 8, scale: 0.99 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 440, damping: 32, mass: 0.8 },
  },
};
