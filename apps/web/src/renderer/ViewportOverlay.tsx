import type { CSSProperties, ReactNode } from 'react';

export type SvgIconName = 'focus' | 'reset' | 'zoomIn' | 'zoomOut' | 'branch' | 'pause' | 'play';

export function SvgIcon({ name, size = 18 }: { name: SvgIconName; size?: number }) {
  const paths: Record<SvgIconName, ReactNode> = {
    focus: (
      <>
        <circle cx="12" cy="12" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
        <path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      </>
    ),
    reset: (
      <>
        <path d="M4.5 9A8 8 0 1 1 4 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M4 4.5V9h4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
    zoomIn: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M15.5 15.5L21 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M10.5 7.5v6M7.5 10.5h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </>
    ),
    zoomOut: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M15.5 15.5L21 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M7.5 10.5h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </>
    ),
    branch: (
      <>
        <circle cx="6" cy="5" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="18" cy="7" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="6" cy="19" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M6 7.2v9.6M6 11c4.5 0 12-1.5 12-3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </>
    ),
    pause: (
      <>
        <rect x="6.5" y="5" width="3.4" height="14" rx="1.1" fill="currentColor" />
        <rect x="14.1" y="5" width="3.4" height="14" rx="1.1" fill="currentColor" />
      </>
    ),
    play: <path d="M7.5 4.8v14.4c0 .8.9 1.3 1.6.8l11-7.2c.6-.4.6-1.2 0-1.6l-11-7.2c-.7-.5-1.6 0-1.6.8z" fill="currentColor" />
  };

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={{ display: 'block' }}>
      {paths[name]}
    </svg>
  );
}

export interface ViewportOverlayProps {
  paused: boolean;
  branchTreeVisible: boolean;
  hasSelection: boolean;
  onFocusSelected: () => void;
  onResetView: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onToggleBranchTree: () => void;
  onTogglePause: () => void;
}

const buttonBase: CSSProperties = {
  width: 36,
  height: 36,
  borderRadius: 10,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: '1px solid rgba(98, 220, 255, 0.22)',
  background: 'rgba(5, 20, 36, 0.74)',
  color: '#b8f3ff',
  cursor: 'pointer',
  backdropFilter: 'blur(8px)',
  boxShadow: '0 4px 18px rgba(0, 0, 0, 0.35)',
  transition: 'background 160ms ease, border-color 160ms ease, transform 160ms ease',
  padding: 0
};

export function ViewportOverlay(props: ViewportOverlayProps) {
  const buttons: Array<{ key: string; label: string; icon: SvgIconName; onClick: () => void; active?: boolean; disabled?: boolean }> = [
    { key: 'focus', label: '聚焦选中', icon: 'focus', onClick: props.onFocusSelected, disabled: !props.hasSelection },
    { key: 'reset', label: '重置视角', icon: 'reset', onClick: props.onResetView },
    { key: 'zoomIn', label: '放大', icon: 'zoomIn', onClick: props.onZoomIn },
    { key: 'zoomOut', label: '缩小', icon: 'zoomOut', onClick: props.onZoomOut },
    { key: 'branch', label: '分支树', icon: 'branch', onClick: props.onToggleBranchTree, active: props.branchTreeVisible },
    { key: 'pause', label: props.paused ? '继续演化' : '暂停演化', icon: props.paused ? 'play' : 'pause', onClick: props.onTogglePause }
  ];

  return (
    <div
      style={{
        position: 'absolute',
        top: 12,
        right: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        zIndex: 4,
        userSelect: 'none'
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {buttons.map((b) => (
        <button
          key={b.key}
          type="button"
          title={b.label}
          aria-label={b.label}
          aria-pressed={b.active}
          disabled={b.disabled}
          data-testid={`viewport-action-${b.key}`}
          onClick={(e) => {
            e.stopPropagation();
            b.onClick();
          }}
          style={{
            ...buttonBase,
            opacity: b.disabled ? 0.4 : 1,
            cursor: b.disabled ? 'not-allowed' : 'pointer',
            background: b.active ? 'rgba(22, 96, 128, 0.88)' : buttonBase.background,
            borderColor: b.active ? 'rgba(120, 240, 255, 0.7)' : buttonBase.borderColor
          }}
        >
          <SvgIcon name={b.icon} />
        </button>
      ))}
    </div>
  );
}

export default ViewportOverlay;
