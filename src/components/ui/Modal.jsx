import React, { useEffect, useRef, useCallback, useId } from 'react';
import { X } from 'lucide-react';

let activeScrollLocks = 0;
let previousBodyOverflow = '';

/**
 * Modal — Terminal overlay. Surface #141414, 1px #262626, sharp 6px.
 */
export default function Modal({
  isOpen,
  onClose,
  title,
  size = 'md',
  showClose = true,
  role = 'dialog',
  ariaLabelledBy,
  ariaDescribedBy,
  children,
  className = '',
}) {
  const overlayRef = useRef(null);
  const contentRef = useRef(null);
  const previousActiveRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const generatedTitleId = useId();
  const titleId = ariaLabelledBy || (title ? generatedTitleId : undefined);

  const sizes = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  };

  const getFocusable = useCallback(() => {
    if (!contentRef.current) return [];
    return Array.from(
      contentRef.current.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);
  }, []);

  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key === 'Tab') {
        const focusable = getFocusable();
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    },
    [getFocusable]
  );

  useEffect(() => {
    if (!isOpen) return;

    previousActiveRef.current = document.activeElement;
    document.addEventListener('keydown', handleKeyDown, true);

    if (activeScrollLocks === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activeScrollLocks += 1;

    const rafId = requestAnimationFrame(() => {
      const focusable = getFocusable();
      if (focusable?.length) focusable[0].focus();
    });

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      activeScrollLocks = Math.max(0, activeScrollLocks - 1);
      if (activeScrollLocks === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
      cancelAnimationFrame(rafId);
      if (previousActiveRef.current && previousActiveRef.current.focus) {
        previousActiveRef.current.focus();
      }
    };
  }, [isOpen, handleKeyDown, getFocusable]);

  const handleBackdropClick = (e) => {
    if (e.target === overlayRef.current) {
      onCloseRef.current?.();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      ref={overlayRef}
      className="backdrop-overlay flex items-center justify-center p-4 max-md:items-end max-md:p-0 max-md:pb-0"
      onClick={handleBackdropClick}
      role="presentation"
    >
      <div
        ref={contentRef}
        className={`
          w-full ${sizes[size]}
          bg-[var(--color-bg-secondary)] dark:bg-[var(--color-bg-secondary)]
          border border-[var(--color-border)] dark:border-[var(--color-border)]
          overflow-y-auto
          md:rounded-md md:max-h-[90vh] md:animate-fade-in-scale motion-reduce:animate-none
          max-md:rounded-t-md max-md:rounded-b-none max-md:max-h-[95vh] max-md:animate-slide-up motion-reduce:animate-none
          ${className}
        `}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={ariaDescribedBy || undefined}
      >
        {(title || showClose) && (
          <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-[var(--color-border)] dark:border-[var(--color-border)]">
            {title && (
              <h2
                id={titleId}
                className="heading-sm text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
              >
                {title}
              </h2>
            )}
            {showClose && (
              <button
                type="button"
                onClick={() => onCloseRef.current?.()}
                className="
                  p-1.5 rounded
                  text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)]
                  dark:hover:text-[var(--color-text-primary)] dark:hover:bg-[var(--color-bg-tertiary)]
                  transition-colors duration-150
                "
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        )}

        <div className="px-6 pb-6 pt-5">{children}</div>
      </div>
    </div>
  );
}
