import type { ReactNode } from 'react';

export type IconName =
  | 'play' | 'pause' | 'step' | 'fastForward' | 'dna' | 'atom' | 'brain' | 'body' | 'cell'
  | 'layers' | 'flask' | 'gacha' | 'box' | 'tree' | 'branch' | 'clock' | 'cloud' | 'market'
  | 'trophy' | 'settings' | 'help' | 'close' | 'plus' | 'minus' | 'search' | 'upload' | 'download'
  | 'copy' | 'trash' | 'pin' | 'maximize' | 'minimize' | 'left' | 'right' | 'up' | 'down'
  | 'check' | 'info' | 'warning' | 'error' | 'lock' | 'unlock' | 'globe' | 'leaf' | 'skull'
  | 'sun' | 'drop' | 'grid' | 'code' | 'user' | 'key' | 'refresh' | 'chevronDown' | 'chevronRight'
  | 'save' | 'sliders' | 'wrench' | 'book' | 'eye' | 'link' | 'spawn' | 'target' | 'shield' | 'edit';

const PATHS: Record<IconName, ReactNode> = {
  play: <path d="M7 4.8v14.4c0 .7.8 1.1 1.4.7l10.8-7.2c.5-.3.5-1 0-1.4L8.4 4.1c-.6-.4-1.4 0-1.4.7z" fill="currentColor" stroke="none" />,
  pause: <><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" /><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" /></>,
  step: <><path d="M5 5l9 7-9 7V5z" fill="currentColor" stroke="none" /><rect x="16" y="5" width="3" height="14" rx="1" fill="currentColor" stroke="none" /></>,
  fastForward: <><path d="M3.5 6l8 6-8 6V6zM12 6l8 6-8 6V6z" fill="currentColor" stroke="none" /></>,
  dna: <><path d="M7 3c0 5 10 6 10 12 0 3-2 5-3 6M17 3c0 5-10 6-10 12 0 3 2 5 3 6" /><path d="M8.5 6.5h7M7.5 10h9M8 14h8M8.5 17.5h7" /></>,
  atom: <><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" /><ellipse cx="12" cy="12" rx="9.5" ry="4" /><ellipse cx="12" cy="12" rx="9.5" ry="4" transform="rotate(60 12 12)" /><ellipse cx="12" cy="12" rx="9.5" ry="4" transform="rotate(120 12 12)" /></>,
  brain: <><path d="M12 4a3 3 0 0 0-5.5 1.6A3.2 3.2 0 0 0 4 11c0 1 .4 1.9 1 2.5A3.5 3.5 0 0 0 8 20c1.6 0 3-1 4-2.4C13 19 14.4 20 16 20a3.5 3.5 0 0 0 3-6.5c.6-.6 1-1.5 1-2.5a3.2 3.2 0 0 0-2.5-3.4A3 3 0 0 0 12 4z" /><path d="M12 4v13.6M8 9h4M12 12h4M8.5 15h3.5M12.5 7.5h3" /></>,
  body: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><circle cx="16.5" cy="16.5" r="3.5" /></>,
  cell: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.4" /><circle cx="7.5" cy="9" r="1" fill="currentColor" stroke="none" /><circle cx="15.5" cy="15" r="1.2" fill="currentColor" stroke="none" /></>,
  layers: <><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 12.5l9 5 9-5M3 17l9 5 9-5" /></>,
  flask: <><path d="M9 3h6M10 3v6l-5.5 9.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3" /><path d="M7 15h10" /></>,
  gacha: <><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M12 7.5c1.8 2.2 3 3.6 3 5.2a3 3 0 0 1-6 0c0-1.6 1.2-3 3-5.2z" /></>,
  box: <><path d="M4 7l8-4 8 4v10l-8 4-8-4V7z" /><path d="M4 7l8 4 8-4M12 11v10" /></>,
  tree: <><circle cx="12" cy="5" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M12 7.5V12M12 12H6v3.5M12 12h6v3.5" /></>,
  branch: <><circle cx="6" cy="5" r="2.2" /><circle cx="18" cy="7" r="2.2" /><circle cx="6" cy="19" r="2.2" /><path d="M6 7.2v9.6M6 11c4.5 0 12-1.5 12-3.8" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  cloud: <path d="M7 18h10.5a4 4 0 0 0 .6-8A6 6 0 0 0 6.4 8.8 4.6 4.6 0 0 0 7 18z" />,
  market: <><path d="M4 9l1.5-5h13L20 9M4 9h16M5 9v11h14V9M9.5 20v-6h5v6" /></>,
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0V4z" /><path d="M8 5H4v2a4 4 0 0 0 4 4M16 5h4v2a4 4 0 0 1-4 4M12 13v5M8 20h8M9 18h6" /></>,
  settings: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" /><circle cx="12" cy="12" r="6.5" strokeDasharray="3 2.5" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.8 2.2c-.8.5-1.3 1-1.3 2v.3" /><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></>,
  upload: <><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3" /></>,
  download: <><path d="M12 4v12M7 11l5 5 5-5" /><path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M15 9V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H9" /></>,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></>,
  pin: <><path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6zM12 15v6" /></>,
  maximize: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  minimize: <path d="M9 4v5H4M15 9h5V4M20 15h-5v5M4 15h5v5" />,
  left: <path d="M14.5 5.5L8 12l6.5 6.5" />,
  right: <path d="M9.5 5.5L16 12l-6.5 6.5" />,
  up: <path d="M5.5 14.5L12 8l6.5 6.5" />,
  down: <path d="M5.5 9.5L12 16l6.5-6.5" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><circle cx="12" cy="7.8" r=".9" fill="currentColor" stroke="none" /></>,
  warning: <><path d="M12 3L2.5 20h19L12 3z" /><path d="M12 9v5" /><circle cx="12" cy="16.8" r=".9" fill="currentColor" stroke="none" /></>,
  error: <><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></>,
  unlock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 7.8-1.3M12 14v3" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  leaf: <><path d="M19 4C9 4 4 9 4 16c0 2 1 4 1 4s8-1 11-5c2.5-3.5 3-11 3-11z" /><path d="M5 20c3-5 7-9 11-12" /></>,
  skull: <><path d="M5 10a7 7 0 0 1 14 0c0 3-1.5 4.5-3 5.5V20H8v-4.5C6.5 14.5 5 13 5 10z" /><circle cx="9.2" cy="10.5" r="1.5" fill="currentColor" stroke="none" /><circle cx="14.8" cy="10.5" r="1.5" fill="currentColor" stroke="none" /><path d="M10.5 20v-2M13.5 20v-2" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" /></>,
  drop: <path d="M12 3c3.5 4.8 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.2 6-11z" />,
  grid: <><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17" /></>,
  code: <path d="M8.5 7L4 12l4.5 5M15.5 7L20 12l-4.5 5M13.5 4.5l-3 15" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></>,
  key: <><circle cx="8" cy="14" r="4.5" /><path d="M11.2 10.8L20 2M16.5 5.5l3 3M14 8l2.5 2.5" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14-4.5L4 9" /><path d="M4 4v5h5M4 13a8 8 0 0 0 14 4.5L20 15" /><path d="M20 20v-5h-5" /></>,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  chevronRight: <path d="M9 6l6 6-6 6" />,
  save: <><path d="M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path d="M8 3v6h8V3M8 21v-7h8v7" /></>,
  sliders: <><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2.4" fill="#071526" /><circle cx="15" cy="17" r="2.4" fill="#071526" /></>,
  wrench: <path d="M14.5 6.5a4.5 4.5 0 0 1 5.6-2.1l-3 3 2 2 3-3a4.5 4.5 0 0 1-5.6 5.6l-6.8 6.8a2.1 2.1 0 0 1-3-3l6.8-6.8a4.5 4.5 0 0 1 1-2.5z" transform="translate(-1 1)" />,
  book: <><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5v-17z" /><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M8 6h8M8 10h5" /></>,
  eye: <><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" /></>,
  spawn: <><circle cx="12" cy="12" r="8" /><path d="M12 8v8M8 12h8" /></>,
  target: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></>,
  shield: <><path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></>,
  edit: <><path d="M4 20h4l11-11-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></>
};

export interface IconProps {
  name: IconName;
  size?: 12 | 14 | 16 | 18 | 20 | 24;
  className?: string;
  title?: string;
}

export function Icon({ name, size = 16, className, title }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      className={className}
      style={{ flexShrink: 0, display: 'block' }}
    >
      {title ? <title>{title}</title> : null}
      {PATHS[name]}
    </svg>
  );
}

export default Icon;
