import { motion } from 'framer-motion';

interface ShieldLogoProps {
  size?: number;
  className?: string;
  animated?: boolean;
}

export function ShieldLogo({ size = 28, className = '', animated = false }: ShieldLogoProps) {
  if (!animated) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <rect x="1" y="1" width="30" height="30" rx="9" fill="var(--accent)" />
        <path
          d="M16 6.8L23.5 9.6V15.4C23.5 20.1 20.3 23.6 16 25.2C11.7 23.6 8.5 20.1 8.5 15.4V9.6L16 6.8Z"
          stroke="var(--accent-ink)"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M12.7 15.8L15 18.1L19.6 13.4"
          stroke="var(--accent-ink)"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size + 14, height: size + 14 }}
      aria-hidden="true"
    >
      {/* Subtle breathing accent ring */}
      <motion.span
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: [1, 1.12, 1], opacity: [0.35, 0.14, 0.35] }}
        transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute inset-0 rounded-[18px]"
        style={{ backgroundColor: 'var(--accent)' }}
      />
      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        initial={{ scale: 0.78, rotate: -6, opacity: 0 }}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 320, damping: 22 }}
        className="relative z-10"
      >
        <rect x="1" y="1" width="30" height="30" rx="9" fill="var(--accent)" />
        <motion.path
          d="M16 6.8L23.5 9.6V15.4C23.5 20.1 20.3 23.6 16 25.2C11.7 23.6 8.5 20.1 8.5 15.4V9.6L16 6.8Z"
          stroke="var(--accent-ink)"
          strokeWidth="2.1"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        />
        <motion.path
          d="M12.7 15.8L15 18.1L19.6 13.4"
          stroke="var(--accent-ink)"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.4, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
        />
      </motion.svg>
    </div>
  );
}
