export const DEFAULT_SHORTCUTS: Record<string, string> = {
  pause: 'Space',
  save: 'Ctrl+S',
  geneEditor: 'g',
  baseEditor: 'b',
  branchTree: 't',
  gacha: 'r',
  professional: 'p',
  escapeClose: 'Escape'
};

export interface ShortcutEventLike {
  key?: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  target?: unknown;
  preventDefault?: () => void;
}

function normalizeKeyToken(token: string): string {
  const t = token.trim().toLowerCase();
  if (t === ' ' || t === 'spacebar' || t === 'space') return 'space';
  if (t === 'esc') return 'escape';
  return t;
}

interface ParsedBinding {
  key: string;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

function parseBinding(binding: string): ParsedBinding | null {
  const raw = binding.trim();
  if (!raw) return null;
  const result: ParsedBinding = { key: '', ctrl: false, meta: false, alt: false, shift: false };
  const parts = raw.includes('++') ? [...raw.split('+').filter(Boolean).slice(0, -1), '+'] : raw.split('+');

  for (const part of parts) {
    const token = part.trim();
    if (!token) continue;
    const lower = token.toLowerCase();
    if (lower === 'ctrl' || lower === 'control') result.ctrl = true;
    else if (lower === 'meta' || lower === 'cmd' || lower === 'command') result.meta = true;
    else if (lower === 'alt' || lower === 'option') result.alt = true;
    else if (lower === 'shift') result.shift = true;
    else result.key = normalizeKeyToken(token);
  }

  if (!result.key && raw === '+') result.key = '+';
  return result.key ? result : null;
}

export function isTypingTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
    getAttribute?: (name: string) => string | null;
  };
  const tag = String(el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.getAttribute === 'function') {
    const ce = el.getAttribute('contenteditable');
    if (ce === '' || ce === 'true' || ce === 'plaintext-only') return true;
  }
  if (typeof el.closest === 'function') {
    try {
      if (el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return true;
    } catch {
      // Ignore selector errors on non-DOM mock targets.
    }
  }
  return false;
}

export function matchesShortcut(event: ShortcutEventLike, binding: string): boolean {
  const parsed = parseBinding(binding);
  if (!parsed) return false;

  const eventKey = event.key !== undefined
    ? normalizeKeyToken(event.key)
    : event.code === 'Space'
      ? 'space'
      : '';

  if (isTypingTarget(event.target)) {
    const isEscape = parsed.key === 'escape' && eventKey === 'escape';
    const isSaveCombo =
      parsed.key === 's' &&
      (parsed.ctrl || parsed.meta) &&
      (Boolean(event.ctrlKey) || Boolean(event.metaKey));
    if (!isEscape && !isSaveCombo) return false;
  }

  const keyMatches =
    parsed.key === 'space'
      ? eventKey === 'space' || event.key === ' ' || event.code === 'Space'
      : eventKey === parsed.key;

  if (!keyMatches) return false;

  const ctrlPressed = Boolean(event.ctrlKey);
  const metaPressed = Boolean(event.metaKey);
  const altPressed = Boolean(event.altKey);
  const shiftPressed = Boolean(event.shiftKey);

  const ctrlOk = parsed.ctrl ? ctrlPressed || metaPressed : !ctrlPressed;
  const metaOk = parsed.meta ? metaPressed : parsed.ctrl ? true : !metaPressed;
  const altOk = parsed.alt ? altPressed : !altPressed;
  const shiftOk = parsed.shift ? shiftPressed : true;

  return ctrlOk && metaOk && altOk && shiftOk;
}

export function resolveShortcutAction(
  event: ShortcutEventLike,
  shortcuts: Record<string, string> = DEFAULT_SHORTCUTS
): string | null {
  for (const [action, binding] of Object.entries(shortcuts)) {
    if (binding && matchesShortcut(event, binding)) return action;
  }
  return null;
}

export function formatShortcutLabel(binding: string): string {
  return binding
    .replace(/Meta/g, 'Cmd')
    .replace(/Space/g, 'Space')
    .replace(/Escape/g, 'Esc');
}
