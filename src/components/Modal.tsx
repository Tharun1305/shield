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

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  maxWidth = 'md:max-w-lg',
}: ModalProps) {
  const normalizedWidth = maxWidth.startsWith('md:') ? maxWidth : `md:${maxWidth}`;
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
