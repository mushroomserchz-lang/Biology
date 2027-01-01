import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { RarityLevel } from '@biology/shared';
import type { Organism } from '@biology/shared';
import { Icon, type IconName } from '../icons/Icon';
import { RARITY_COLORS, rarityText } from '../i18n/panelMeta';
import { useT } from '../i18n';
import { useWorkbenchStore } from '../store/workbench';
import { clamp, formatNumber } from './uiHelpers';

export function SectionTitle({ icon, children, right }: { icon?: IconName; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="section-title" style={{ justifyContent: 'space-between' }}>
      <span className="row" style={{ gap: 6 }}>
        {icon ? <Icon name={icon} size={14} /> : null}
        <span>{children}</span>
      </span>
      {right ? <span>{right}</span> : null}
    </div>
  );
}

export function StatBox({ label, value, tone, mono = true }: { label: string; value: ReactNode; tone?: 'teal' | 'amber' | 'coral' | 'cyan'; mono?: boolean }) {
  const color = tone === 'amber' ? 'var(--amber-soft)' : tone === 'coral' ? 'var(--coral)' : tone === 'cyan' ? 'var(--cyan)' : tone === 'teal' ? 'var(--teal-soft)' : 'var(--text-main)';
  return (
    <div className="subcard" style={{ marginBottom: 0, padding: '6px 8px' }}>
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 2 }}>{label}</div>
      <div className={mono ? 'mono' : undefined} style={{ fontSize: 13, fontWeight: 600, color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={typeof value === 'string' ? value : undefined}>
        {value}
      </div>
    </div>
  );
}

export function ProgressMeter({ value, max = 1, color, label }: { value: number; max?: number; color?: string; label?: string }) {
  const pct = clamp(max > 0 ? (value / max) * 100 : 0, 0, 100);
  return (
    <div className="row" style={{ gap: 7 }}>
      <div className="expr-bar-track" title={`${pct.toFixed(1)}%`}>
        <div className="expr-bar-fill" style={{ width: `${pct}%`, ...(color ? { background: color } : {}) }} />
      </div>
      {label !== undefined ? <span className="mono muted" style={{ fontSize: 10.5, minWidth: 34, textAlign: 'right' }}>{label}</span> : null}
    </div>
  );
}

export function RarityBadge({ rarity }: { rarity: RarityLevel }) {
  const { locale } = useT();
  const color = RARITY_COLORS[rarity] ?? RARITY_COLORS.common;
  return (
    <span
      className="badge"
      style={{
        color,
        borderColor: `color-mix(in srgb, ${color} 42%, transparent)`,
        background: `color-mix(in srgb, ${color} 12%, transparent)`
      }}
    >
      {rarityText(rarity, locale)}
    </span>
  );
}

export function RarityHelixIcon({ rarity, size = 34 }: { rarity: RarityLevel; size?: number }) {
  const color = RARITY_COLORS[rarity] ?? RARITY_COLORS.common;
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="rarity-card-icon" style={{ background: `color-mix(in srgb, ${color} 11%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 35%, transparent)` }}>
      <path d="M11 5c0 7 14 8 14 15 0 5-4 8-6 11M25 5c0 7-14 8-14 15 0 5 4 8 6 11" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M12.5 9h11M11 13.5h14M12 18h12M12.5 22.5h11M14 26.5h8" stroke={color} strokeWidth="1.2" strokeOpacity="0.75" strokeLinecap="round" />
      {rarity === 'epic' || rarity === 'singularity' ? <circle cx="18" cy="18" r="15.5" fill="none" stroke={color} strokeWidth="0.8" strokeOpacity="0.45" strokeDasharray="3 3" /> : null}
    </svg>
  );
}

export function EmptyState({ text, hint, icon = 'info', action }: { text: string; hint?: string; icon?: IconName; action?: ReactNode }) {
  return (
    <div className="notice" style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '16px 12px', gap: 6 }}>
      <div style={{ color: 'var(--teal-soft)' }}><Icon name={icon} size={24} /></div>
      <div style={{ color: 'var(--text-main)', fontWeight: 600 }}>{text}</div>
      {hint ? <div className="muted" style={{ fontSize: 11.5 }}>{hint}</div> : null}
      {action}
    </div>
  );
}

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  digits?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function SliderField({ label, value, min, max, step = 1, unit, digits, disabled, onChange }: SliderFieldProps) {
  const shownDigits = digits ?? (step < 0.1 ? 2 : step < 1 ? 2 : 0);
  return (
    <div className="field" style={{ marginBottom: 6 }}>
      <div className="field-label">
        <span>{label}</span>
        <span className="mono" style={{ color: 'var(--teal-soft)' }}>{value.toFixed(shownDigits)}{unit ? ` ${unit}` : ''}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function DebouncedSlider({
  label,
  value,
  min,
  max,
  step = 0.01,
  unit,
  onCommit,
  delay = 360
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onCommit: (value: number) => void;
  delay?: number;
}) {
  const [draft, setDraft] = useState(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const schedule = (next: number, immediate = false) => {
    setDraft(next);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (immediate) {
      timerRef.current = null;
      onCommit(next);
    } else {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        onCommit(next);
      }, delay);
    }
  };

  const shown = step >= 1 ? draft.toFixed(0) : draft.toFixed(step < 0.05 ? 3 : 2);
  return (
    <div className="field" style={{ marginBottom: 7 }}>
      <div className="field-label">
        <span>{label}</span>
        <span className="mono" style={{ color: 'var(--teal-soft)' }}>{shown}{unit ? ` ${unit}` : ''}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={draft}
        aria-label={label}
        onChange={(e) => schedule(Number(e.target.value))}
        onPointerUp={() => {
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = null;
          onCommit(draft);
        }}
      />
    </div>
  );
}

export function OrganismTargetBar({ label }: { label?: string }) {
  const { locale, t } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);
  const openPanel = useWorkbenchStore((s) => s.openPanel);

  if (!world) return null;
  const org = selected ?? world.organisms.find((o) => o.id === selectedId) ?? null;
  const options: Organism[] = world.organisms.slice(0, 400);
  if (org && !options.some((o) => o.id === org.id)) options.unshift(org);

  return (
    <div className="subcard" style={{ padding: '7px 8px', marginBottom: 9, background: 'rgba(16, 50, 76, 0.38)' }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: org ? 5 : 0 }}>
        <span className="row" style={{ gap: 5, fontSize: 11.5, color: 'var(--teal-soft)' }}>
          <Icon name="target" size={14} />
          {label ?? (locale === 'zh' ? '操作目标个体' : 'Target organism')}
        </span>
        <button type="button" className="btn btn-xs" onClick={() => openPanel('organisms')}>
          {t('action.open')} {locale === 'zh' ? '名录' : 'roster'}
        </button>
      </div>
      {org ? (
        <div style={{ fontSize: 11.5 }} className="ellipsis" title={`${org.name} (${org.id})`}>
          <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>{org.name}</span>
          <span className="muted mono"> | {org.body.cells.length} cells | G{org.generationIndex}</span>
        </div>
      ) : (
        <div className="muted" style={{ fontSize: 11.5 }}>{t('common.noSelection')}</div>
      )}
      {world.organisms.length > 0 ? (
        <select
          className="select"
          style={{ marginTop: 6, padding: '3px 6px', fontSize: 11.5 }}
          value={org?.id ?? ''}
          aria-label={locale === 'zh' ? '切换目标生物个体' : 'Switch target organism'}
          onChange={(e) => {
            if (e.target.value) void selectOrganism(e.target.value);
          }}
        >
          <option value="">{locale === 'zh' ? '选择目标生物...' : 'Choose organism...'}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} (G{o.generationIndex}, {o.body.cells.length}c)
            </option>
          ))}
          {world.organisms.length > 400 ? <option disabled value="__more__">{locale === 'zh' ? `其余 ${world.organisms.length - 400} 只请在名录筛选` : `${world.organisms.length - 400} more in roster`}</option> : null}
        </select>
      ) : null}
    </div>
  );
}

export function OrganismEmptyGuard({ children, allowFallback = false }: { children: (org: Organism) => ReactNode; allowFallback?: boolean }) {
  const { t, locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);

  const org = selected ?? world?.organisms.find((o) => o.id === selectedId) ?? (allowFallback ? world?.organisms[0] ?? null : null);
  if (!org) {
    return (
      <EmptyState
        icon="cell"
        text={t('common.noSelection')}
        hint={t('common.noSelectionHint')}
        action={
          world && world.organisms[0] ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void selectOrganism(world.organisms[0]!.id)}>
              {locale === 'zh' ? `选择 ${world.organisms[0].name}` : `Select ${world.organisms[0].name}`}
            </button>
          ) : undefined
        }
      />
    );
  }
  return <>{children(org)}</>;
}

export function formatMetric(v: number | undefined, digits = 2): string {
  return formatNumber(v, digits);
}
