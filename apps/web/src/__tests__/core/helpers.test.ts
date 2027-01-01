import { describe, expect, it } from 'vitest';
import { TRAIT_NAMES } from '@biology/shared';
import { DEFAULT_SHORTCUTS, matchesShortcut, resolveShortcutAction } from '../../utils/shortcuts';
import { formatTraitDiffNotes } from '../../utils/traitNotes';

describe('纯辅助工具：快捷键匹配与性状差异说明', () => {
  it('DEFAULT_SHORTCUTS 包含核心快捷键绑定', () => {
    expect(DEFAULT_SHORTCUTS.pause).toBe('Space');
    expect(DEFAULT_SHORTCUTS.save).toBe('Ctrl+S');
    expect(DEFAULT_SHORTCUTS.baseEditor).toBe('b');
    expect(DEFAULT_SHORTCUTS.escapeClose).toBe('Escape');
  });

  it('在 input/textarea/select/contenteditable 中忽略字母与空格快捷键，但允许 Escape 与 Ctrl+S', () => {
    const inputTarget = { tagName: 'INPUT' };
    const textareaTarget = { tagName: 'TEXTAREA' };
    const selectTarget = { tagName: 'SELECT' };
    const ceTarget = { tagName: 'DIV', isContentEditable: true };

    expect(matchesShortcut({ key: 'g', target: inputTarget }, 'g')).toBe(false);
    expect(matchesShortcut({ key: 'b', target: textareaTarget }, 'b')).toBe(false);
    expect(matchesShortcut({ key: 't', target: selectTarget }, 't')).toBe(false);
    expect(matchesShortcut({ key: 'r', target: ceTarget }, 'r')).toBe(false);
    expect(matchesShortcut({ key: ' ', code: 'Space', target: inputTarget }, 'Space')).toBe(false);
    expect(matchesShortcut({ key: 'p', target: inputTarget }, 'p')).toBe(false);

    // Escape and Ctrl+S are explicitly allowed inside text fields.
    expect(matchesShortcut({ key: 'Escape', target: inputTarget }, 'Escape')).toBe(true);
    expect(matchesShortcut({ key: 's', ctrlKey: true, target: inputTarget }, 'Ctrl+S')).toBe(true);
    expect(matchesShortcut({ key: 's', metaKey: true, target: textareaTarget }, 'Ctrl+S')).toBe(true);

    // Outside inputs, normal matching applies.
    expect(matchesShortcut({ key: 'g' }, 'g')).toBe(true);
    expect(matchesShortcut({ key: ' ', code: 'Space' }, 'Space')).toBe(true);
    expect(matchesShortcut({ key: 's' }, 'Ctrl+S')).toBe(false);
    expect(matchesShortcut({ key: 's', ctrlKey: true }, 'Ctrl+S')).toBe(true);
    expect(matchesShortcut({ key: 'p', altKey: true }, 'p')).toBe(false);

    // closest() based contenteditable detection.
    const nestedSpan = {
      tagName: 'SPAN',
      closest: (sel: string) => (sel.includes('contenteditable') ? {} : null)
    };
    expect(matchesShortcut({ key: 'g', target: nestedSpan }, 'g')).toBe(false);

    expect(resolveShortcutAction({ key: 'b', target: inputTarget })).toBeNull();
    expect(resolveShortcutAction({ key: 'b', target: { tagName: 'DIV' } })).toBe('baseEditor');
  });

  it('formatTraitDiffNotes 生成中文性状变化说明（如 趋光性 +0.12）并合并 Worker 说明', () => {
    const idxLight = TRAIT_NAMES.indexOf('lightSensitivity');
    const idxMetab = TRAIT_NAMES.indexOf('metabolism');
    const before = new Array<number>(TRAIT_NAMES.length).fill(0.5);
    const after = [...before];
    after[idxLight] = 0.62; // +0.12 趋光性
    after[idxMetab] = 0.25; // -0.25 代谢速率

    const notes = formatTraitDiffNotes(before, after, ['染色体 ch_1 已写入编辑']);
    expect(notes.some((n) => n === '趋光性 +0.12')).toBe(true);
    expect(notes.some((n) => n === '代谢速率 -0.25')).toBe(true);
    expect(notes[0]).toBe('染色体 ch_1 已写入编辑');
    // Sorted by absolute delta descending after worker notes: -0.25 before +0.12.
    expect(notes.indexOf('代谢速率 -0.25')).toBeLessThan(notes.indexOf('趋光性 +0.12'));

    // Accepts full expression objects with .traits.values too.
    const fromExpr = formatTraitDiffNotes({ traits: { values: before } }, { traits: { values: after } });
    expect(fromExpr).toContain('趋光性 +0.12');

    // No significant changes -> empty diff (plus any extra notes passed).
    expect(formatTraitDiffNotes(before, before)).toEqual([]);
    expect(formatTraitDiffNotes(before, before, ['仅非编码区微调'])).toEqual(['仅非编码区微调']);
  });
});
