import type { ReactNode } from 'react';
import { BottomSheet } from './BottomSheet';

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}

const WIDTH_MAP: Record<string, string> = {
  'max-w-sm': 'md:max-w-sm',
  'md:max-w-sm': 'md:max-w-sm',
  'max-w-md': 'md:max-w-md',
  'md:max-w-md': 'md:max-w-md',
  'max-w-lg': 'md:max-w-lg',
  'md:max-w-lg': 'md:max-w-lg',
  'max-w-xl': 'md:max-w-xl',
  'md:max-w-xl': 'md:max-w-xl',
  'max-w-2xl': 'md:max-w-2xl',
  'md:max-w-2xl': 'md:max-w-2xl',
};

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  maxWidth = 'md:max-w-lg',
}: ModalProps) {
  const normalizedWidth = WIDTH_MAP[maxWidth] ?? 'md:max-w-lg';
  return (
    <BottomSheet
      open={open}
      title={title}
      description={description}
      onClose={onClose}
      maxWidth={normalizedWidth}
    >
      {children}
    </BottomSheet>
  );
}
