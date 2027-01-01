import { useMemo } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { EmptyState, OrganismTargetBar, SectionTitle, StatBox } from '../../components/common';
import { hueToCss } from '../../components/uiHelpers';

export function LineagePanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);
  const mateOrganisms = useWorkbenchStore((s) => s.mateOrganisms);

  const lineageInfo = useMemo(() => {
    if (!world) return null;
    const org = selected ?? world.organisms.find((o) => o.id === selectedId) ?? null;
    if (!org) return null;
    const members = world.organisms.filter((o) => o.lineageId === org.lineageId);
    const children = world.organisms.filter((o) => o.parentIds?.includes(org.id));
    const parents = org.parentIds.map((pid) => world.organisms.find((o) => o.id === pid)).filter((o): o is NonNullable<typeof o> => Boolean(o));
    const grandparents = parents.flatMap((p) => p.parentIds.map((gid) => world.organisms.find((g) => g.id === gid))).filter((o): o is NonNullable<typeof o> => Boolean(o));

    const nodes: Array<{ id: string; label: string; sub: string; x: number; y: number; gen: number; color: string }> = [];
    const pushNode = (item: NonNullable<typeof org> | undefined, x: number, y: number, role: string) => {
      if (!item || nodes.some((n) => n.id === item.id)) return;
      nodes.push({
        id: item.id,
        label: item.name,
        sub: `${role} G${item.generationIndex}`,
        x,
        y,
        gen: item.generationIndex,
        color: hueToCss(world.species[item.speciesId]?.colorHue ?? 190)
      });
    };
    grandparents.slice(0, 4).forEach((g, i) => pushNode(g, 18, 16 + i * 38, locale === 'zh' ? '祖辈' : 'GP'));
    parents.slice(0, 4).forEach((p, i) => pushNode(p, 148, 20 + i * 42, locale === 'zh' ? '亲代' : 'Parent'));
    pushNode(org, 286, 42, locale === 'zh' ? '当前' : 'Self');
    children.slice(0, 5).forEach((c, i) => pushNode(c, 426, 8 + i * 32, locale === 'zh' ? '子代' : 'Child'));

    const edges: Array<{ from: string; to: string }> = [];
    for (const g of grandparents) for (const p of parents) if (p.parentIds.includes(g.id)) edges.push({ from: g.id, to: p.id });
    for (const p of parents) edges.push({ from: p.id, to: org.id });
    for (const c of children.slice(0, 5)) edges.push({ from: org.id, to: c.id });

    return { org, members, children, parents, nodes, edges };
  }, [world, selected, selectedId, locale]);

  if (!world) return null;
  if (!lineageInfo) {
    return <EmptyState icon="tree" text={locale === 'zh' ? '请先选择一只生物查看其亲缘谱系' : 'Select an organism to inspect its pedigree'} />;
  }

  const { org, members, children, parents, nodes, edges } = lineageInfo;
  const posById = new Map(nodes.map((n) => [n.id, n]));
  const aliveMembers = members.filter((m) => m.alive).length;

  return (
    <div data-testid="panel-lineage-body">
      <OrganismTargetBar />
      <div className="grid-3" style={{ marginBottom: 8 }}>
        <StatBox label={locale === 'zh' ? '同谱系个体' : 'Lineage members'} value={members.length} tone="teal" />
        <StatBox label={locale === 'zh' ? '谱系存活数' : 'Living members'} value={aliveMembers} />
        <StatBox label={locale === 'zh' ? '直系子代' : 'Offspring'} value={children.length} tone="cyan" />
      </div>

      <SectionTitle icon="tree">{locale === 'zh' ? `血缘谱系 ${org.lineageId.slice(0, 12)}` : `Lineage ${org.lineageId.slice(0, 12)}`}</SectionTitle>
      <div className="phylo-svg-wrap" style={{ marginBottom: 8 }}>
        <svg width="570" height={Math.max(120, nodes.length * 24)} viewBox={`0 0 570 ${Math.max(120, 76 + Math.max(parents.length * 42, Math.min(5, children.length) * 32))}`} style={{ minWidth: 540, display: 'block' }}>
          {edges.map((e) => {
            const a = posById.get(e.from);
            const b = posById.get(e.to);
            if (!a || !b) return null;
            const mx = (a.x + b.x) / 2 + 34;
            return <path key={`${e.from}-${e.to}`} d={`M ${a.x + 112} ${a.y + 13} C ${mx} ${a.y + 13}, ${b.x - 10} ${b.y + 13}, ${b.x} ${b.y + 13}`} fill="none" stroke="rgba(94,234,212,0.4)" strokeWidth="1.4" />;
          })}
          {nodes.map((n) => {
            const isSelf = n.id === org.id;
            return (
              <g key={n.id} className="phylo-node" onClick={() => void selectOrganism(n.id)}>
                <rect x={n.x} y={n.y} width="112" height="27" rx="5" fill={isSelf ? 'rgba(45,212,191,0.22)' : 'rgba(9,30,50,0.95)'} stroke={isSelf ? '#5eead4' : n.color} strokeWidth={isSelf ? 1.6 : 1} />
                <circle cx={n.x + 9} cy={n.y + 13.5} r="3.5" fill={n.color} />
                <text x={n.x + 17} y={n.y + 12} fill="#e2f3f8" fontSize="9.5">
                  {n.label.length > 9 ? `${n.label.slice(0, 9)}..` : n.label}
                </text>
                <text x={n.x + 17} y={n.y + 22} fill="#8fb9cc" fontSize="8">
                  {n.sub}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="subcard">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
          <span style={{ fontWeight: 600 }}>{locale === 'zh' ? '同谱系最近个体' : 'Recent lineage members'}</span>
          {org && children.length > 0 ? (
            <button type="button" className="btn btn-xs" onClick={() => void mateOrganisms(org.id, children[0]!.id, true)}>
              {locale === 'zh' ? '测试回交配对' : 'Backcross pair'}
            </button>
          ) : null}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 170, overflowY: 'auto' }}>
          {members.slice(0, 18).map((m) => (
            <div key={m.id} className="row" style={{ justifyContent: 'space-between', fontSize: 11.5, padding: '3px 5px', borderRadius: 4, background: m.id === org.id ? 'rgba(45,212,191,0.1)' : undefined }}>
              <button type="button" className="btn btn-xs" style={{ border: 'none', background: 'transparent', textAlign: 'left', justifyContent: 'flex-start', flex: 1 }} onClick={() => void selectOrganism(m.id)}>
                <span className="ellipsis" style={{ color: m.alive ? 'var(--text-main)' : 'var(--text-muted)' }}>{m.name}</span>
              </button>
              <span className="mono muted">G{m.generationIndex} | {m.body.cells.length}c</span>
              <span className={m.alive ? 'badge' : 'badge badge-muted'}>{m.alive ? '存活' : '死亡'}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default LineagePanel;
