import React, { useId } from 'react';
import { AlertTriangle } from 'lucide-react';
import Modal from './Modal';
import Button from './Button';

/**
 * ConfirmDialog — Terminal confirm. Monochrome chrome, red signal only for destructive icon.
 */
export default function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title = 'Are you sure?',
  message = 'This action cannot be undone.',
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  variant = 'destructive',
  loading = false,
  children,
}) {
  const titleId = useId();
  const descId = useId();

  const handleConfirm = () => {
    onConfirm();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      showClose={false}
      role="alertdialog"
      ariaLabelledBy={titleId}
      ariaDescribedBy={descId}
    >
      <div className="flex flex-col items-center text-center">
        {/* Warning Icon */}
        <div
          className={`
            w-12 h-12 rounded flex items-center justify-center mb-4 border
            ${
              variant === 'destructive'
                ? 'bg-[rgba(255,107,107,0.12)] border-[#ff6b6b]/30 dark:bg-[rgba(255,107,107,0.12)]'
                : 'bg-[var(--color-bg-tertiary)] border-[var(--color-border)] dark:bg-[var(--color-bg-tertiary)] dark:border-[var(--color-border)]'
            }
          `}
        >
          <AlertTriangle
            aria-hidden="true"
            className={`w-6 h-6 ${
              variant === 'destructive'
                ? 'text-[var(--color-negative)]'
                : 'text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]'
            }`}
          />
        </div>

        {/* Title */}
        <h3
          id={titleId}
          className="heading-sm text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)] mb-2"
        >
          {title}
        </h3>

        {/* Message */}
        <p id={descId} className="body-sm max-w-xs mb-6">
          {message}
        </p>

        {children}

        {/* Actions */}
        <div className="flex items-center gap-3 w-full mt-6">
          <Button variant="secondary" size="md" fullWidth onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={variant} size="md" fullWidth onClick={handleConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
