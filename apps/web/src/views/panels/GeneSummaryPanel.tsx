import { useMemo, useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { OrganismTargetBar, ProgressMeter, SectionTitle } from '../../components/common';
import { macroKindLabel, triggerLabel } from '../../components/uiHelpers';
import type { MacroAdjustmentInput } from '@biology/shared';

const QUICK_MACRO: Array<{ kind: MacroAdjustmentInput['kind']; delta: number }> = [
  { kind: 'metabolism', delta: 20 },
  { kind: 'adhesion', delta: 25 },
  { kind: 'division', delta: -20 },
  { kind: 'repair', delta: 20 }
];

export function GeneSummaryPanel() {
  const { locale, t } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);
  const injectGeneCard = useWorkbenchStore((s) => s.injectGeneCard);
  const applyMacroAdjustment = useWorkbenchStore((s) => s.applyMacroAdjustment);
  const openPanel = useWorkbenchStore((s) => s.openPanel);
  const [blueprintId, setBlueprintId] = useState('');
  const [targetScope, setTargetScope] = useState<'selected' | 'species' | 'all'>('selected');

  const org = selected ?? world?.organisms.find((o) => o.id === selectedId) ?? world?.organisms[0] ?? null;

  const unlockedBlueprints = useMemo(() => {
    if (!world) return [];
    const entries = Object.values(world.geneCatalog)
      .filter((e) => e.unlocked && e.blueprint.originZone !== 'special' || (e.unlocked && world.settings.zoneMeta.zone === 'special'))
      .map((e) => e.blueprint);
    for (const bp of Object.values(world.customGeneCards ?? {})) {
      if (!entries.some((b) => b.id === bp.id)) entries.push(bp);
    }
    return entries;
  }, [world]);

  if (!world) return <div className="muted">{t('app.initializing')}</div>;

  return (
    <div data-testid="panel-geneSummary-body">
      <OrganismTargetBar />
      {org ? (
        <>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 7 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{org.name}</div>
              <div className="muted" style={{ fontSize: 11 }}>
                {world.species[org.speciesId]?.commonName ?? org.speciesId} | {t('common.generation')} G{org.generationIndex}
              </div>
            </div>
            <button type="button" className="btn btn-xs btn-primary" onClick={() => openPanel('baseEditor')}>
              {locale === 'zh' ? '碱基编辑' : 'Base Editor'}
            </button>
          </div>

          <div className="grid-3" style={{ marginBottom: 8 }}>
            <div className="subcard" style={{ marginBottom: 0, padding: '5px 7px' }}>
              <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? 'DNA 总碱基数' : 'Total bp'}</div>
              <div className="mono" style={{ fontSize: 12.5, color: 'var(--teal-soft)' }}>{org.expression.dnaLength.toLocaleString('en-US')} bp</div>
            </div>
            <div className="subcard" style={{ marginBottom: 0, padding: '5px 7px' }}>
              <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '染色体 / 倍性' : 'Chr / Ploidy'}</div>
              <div className="mono" style={{ fontSize: 12.5 }}>{org.genome.chromosomes.length} / {org.genome.chromosomes[0]?.homologs.length ?? 1}n</div>
            </div>
            <div className="subcard" style={{ marginBottom: 0, padding: '5px 7px' }}>
              <div className="muted" style={{ fontSize: 10 }}>{locale === 'zh' ? '已解码基因' : 'Genes'}</div>
              <div className="mono" style={{ fontSize: 12.5 }}>{org.expression.genes.length}</div>
            </div>
          </div>

          <div className="subcard" style={{ fontSize: 11 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 3 }}>
              <span className="muted">{locale === 'zh' ? '平均蛋白稳定性' : 'Protein stability'}</span>
              <span className="mono">{(org.expression.proteinProfile.averageStability * 100).toFixed(1)}%</span>
            </div>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 3 }}>
              <span className="muted">{locale === 'zh' ? '折叠效率' : 'Folding efficiency'}</span>
              <span className="mono">{(org.expression.proteinProfile.averageFoldingEfficiency * 100).toFixed(1)}%</span>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="muted">{locale === 'zh' ? '表达代谢成本' : 'Expression cost'}</span>
              <span className="mono text-amber">{org.expression.expressionCost.toFixed(1)}</span>
            </div>
          </div>

          <SectionTitle icon="dna" right={<span className="muted mono" style={{ fontSize: 10.5 }}>{org.expression.genes.length}</span>}>
            {locale === 'zh' ? '表达基因明细' : 'Expressed Genes'}
          </SectionTitle>
          <div className="table-scroll" style={{ maxHeight: 250, marginBottom: 8 }}>
            <table className="data-table" style={{ fontSize: 11 }}>
              <thead>
                <tr>
                  <th>{locale === 'zh' ? '基因 / 触发' : 'Gene / Trigger'}</th>
                  <th>{locale === 'zh' ? '表达水平' : 'Expression'}</th>
                  <th>{locale === 'zh' ? '启动子' : 'Promoter'}</th>
                  <th>aa</th>
                </tr>
              </thead>
              <tbody>
                {org.expression.genes.slice(0, 60).map((g) => (
                  <tr key={g.id}>
                    <td>
                      <div style={{ fontWeight: 600 }} className="mono">{g.chromosomeId.slice(-6)}:{g.start}</div>
                      <div style={{ fontSize: 10, color: 'var(--cyan)' }}>{triggerLabel(g.trigger, locale)}</div>
                      <div className="muted" style={{ fontSize: 9.5, maxWidth: 130 }} title={g.summary.summary}>{g.summary.summary}</div>
                      {g.summary.tags.length > 0 ? (
                        <div className="row-wrap" style={{ gap: 2, marginTop: 2 }}>
                          {g.summary.tags.slice(0, 3).map((tag) => <span key={tag} className="badge badge-muted" style={{ fontSize: 9, padding: '0 4px' }}>{tag}</span>)}
                        </div>
                      ) : null}
                    </td>
                    <td style={{ minWidth: 78 }}>
                      <ProgressMeter value={g.expressionLevel} max={1} label={`${(g.expressionLevel * 100).toFixed(0)}%`} />
                    </td>
                    <td className="mono">{g.promoterStrength.toFixed(2)}</td>
                    <td className="mono">{g.aminoAcids.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="muted" style={{ marginBottom: 8 }}>{t('common.noSelectionHint')}</div>
      )}

      <SectionTitle icon="plus">{locale === 'zh' ? '快速注入已解锁基因卡' : 'Inject Unlocked Blueprint'}</SectionTitle>
      <div className="field">
        <select className="select" value={blueprintId} aria-label={locale === 'zh' ? '选择基因卡蓝图' : 'Choose blueprint'} onChange={(e) => setBlueprintId(e.target.value)}>
          <option value="">{locale === 'zh' ? `选择蓝图（已解锁 ${unlockedBlueprints.length} 张）` : `Choose blueprint (${unlockedBlueprints.length} unlocked)`}</option>
          {unlockedBlueprints.map((bp) => (
            <option key={bp.id} value={bp.id}>{bp.name} [{bp.dnaSegment.length} bp]</option>
          ))}
        </select>
      </div>
      <div className="row" style={{ marginBottom: 8 }}>
        <select className="select" style={{ width: 128, fontSize: 11.5 }} value={targetScope} onChange={(e) => setTargetScope(e.target.value as typeof targetScope)} aria-label={locale === 'zh' ? '注入范围' : 'Injection target'}>
          <option value="selected">{locale === 'zh' ? '仅当前选中' : 'Selected only'}</option>
          <option value="species">{locale === 'zh' ? '同种全部个体' : 'Same species'}</option>
          <option value="all">{locale === 'zh' ? '世界全部个体' : 'All organisms'}</option>
        </select>
        <button
          type="button"
          className="btn btn-sm btn-primary spacer"
          disabled={!blueprintId}
          onClick={() => {
            const targets: string[] | 'selected' | 'species' | 'all' = org && targetScope === 'selected' ? [org.id] : targetScope;
            void injectGeneCard(blueprintId, targets);
          }}
        >
          {locale === 'zh' ? '注入基因卡' : 'Inject card'}
        </button>
      </div>

      <SectionTitle icon="sliders">{locale === 'zh' ? '宏观快速预设' : 'Quick Macro Presets'}</SectionTitle>
      <div className="row-wrap">
        {QUICK_MACRO.map((m) => (
          <button
            key={m.kind}
            type="button"
            className="btn btn-xs"
            disabled={!org}
            onClick={() => {
              if (org && selectedId !== org.id) void selectOrganism(org.id);
              void applyMacroAdjustment(m);
            }}
          >
            {macroKindLabel(m.kind, locale)} {m.delta > 0 ? `+${m.delta}` : m.delta}
          </button>
        ))}
      </div>
    </div>
  );
}

export default GeneSummaryPanel;
