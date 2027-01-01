import { useWorkbenchStore } from '../store/workbench';
import type { ToastTone } from '../contracts';
import { Icon, type IconName } from '../icons/Icon';

const TONE_ICON: Record<ToastTone, IconName> = {
  info: 'info',
  success: 'check',
  warning: 'warning',
  error: 'error'
};

const TONE_COLOR: Record<ToastTone, string> = {
  info: 'var(--cyan)',
  success: 'var(--teal)',
  warning: 'var(--amber)',
  error: 'var(--coral)'
};

export function ToastStack() {
  const toasts = useWorkbenchStore((s) => s.toasts);
  const dismissToast = useWorkbenchStore((s) => s.dismissToast);

  return (
    <div className="toast-stack" role="region" aria-label="通知消息" data-testid="toast-stack">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast-item ${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          <span style={{ color: TONE_COLOR[toast.tone], marginTop: 1 }}>
            <Icon name={TONE_ICON[toast.tone]} size={16} />
          </span>
          <div className="toast-message">{toast.message}</div>
          <button
            type="button"
            className="toast-close"
            aria-label="关闭通知"
            title="关闭通知"
            onClick={() => dismissToast(toast.id)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export default ToastStack;
