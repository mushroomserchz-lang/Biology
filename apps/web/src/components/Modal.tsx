import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { useT } from '../i18n';

interface ModalShellProps {
  title: string;
  icon?: IconName;
  onClose: () => void;
  children: ReactNode;
  size?: 'default' | 'wide' | 'compact';
  testId?: string;
  headerExtra?: ReactNode;
}

export function ModalShell({ title, icon, onClose, children, size = 'default', testId, headerExtra }: ModalShellProps) {
  const { t } = useT();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const prevActive = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => {
      closeRef.current?.focus();
    }, 20);

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (ev.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown, true);
      prevActive?.focus?.();
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid={testId ? `${testId}-backdrop` : 'modal-backdrop'}
    >
      <div
        ref={dialogRef}
        className={`modal-dialog${size === 'wide' ? ' modal-wide' : size === 'compact' ? ' modal-compact' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
      >
        <div className="modal-header">
          <div className="modal-title">
            {icon ? <Icon name={icon} size={18} /> : null}
            <span>{title}</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {headerExtra}
            <span className="muted" style={{ fontSize: 10.5 }}>{t('modal.closeHint')}</span>
            <button ref={closeRef} type="button" className="btn btn-icon btn-sm" aria-label={t('action.close')} title={t('action.close')} onClick={onClose}>
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
