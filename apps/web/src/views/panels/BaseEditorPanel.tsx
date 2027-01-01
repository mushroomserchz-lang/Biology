import { useEffect, useMemo, useRef, useState } from 'react';
import type { BaseEdit } from '@biology/genetics';
import { BASES } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { buildCodonWindow, clamp, findMotifPosition } from '../../components/uiHelpers';
import { OrganismTargetBar, SectionTitle } from '../../components/common';

type EditMode = 'set-base' | 'replace-range' | 'insert' | 'delete' | 'append-cassette';

export function BaseEditorPanel() {
  const { locale, t } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const selected = useWorkbenchStore((s) => s.selectedOrganism);
  const selectedId = useWorkbenchStore((s) => s.selectedOrganismId);
  const selectOrganism = useWorkbenchStore((s) => s.selectOrganism);
  const applyBaseEdit = useWorkbenchStore((s) => s.applyBaseEdit);
  const openPanel = useWorkbenchStore((s) => s.openPanel);

  const chromosomes = useMemo(() => {
    const org = selected ?? world?.organisms.find((o) => o.id === selectedId) ?? world?.organisms[0] ?? null;
    return org?.genome.chromosomes ?? [];
  }, [selected, selectedId, world?.organisms]);

  const org = selected ?? world?.organisms.find((o) => o.id === selectedId) ?? world?.organisms[0] ?? null;

  const [chromosomeId, setChromosomeId] = useState('');
  const [homologIndex, setHomologIndex] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [rangeLength, setRangeLength] = useState(6);
  const [mode, setMode] = useState<EditMode>('set-base');
  const [segment, setSegment] = useState('ATGGCTTAA');
  const [pickedBase, setPickedBase] = useState<string>('A');
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const lastChromRef = useRef('');

  const activeChr = chromosomes.find((c) => c.id === chromosomeId) ?? chromosomes[0] ?? null;
  const seqRaw = activeChr?.homologs[homologIndex] ?? activeChr?.homologs[0] ?? '';
  const seq = seqRaw.toUpperCase().replace(/[^ATCG]/g, 'A');
  const safeCursor = clamp(cursor, 0, Math.max(0, seq.length - 1));
  const safeHomolog = clamp(homologIndex, 0, Math.max(0, (activeChr?.homologs.length ?? 1) - 1));

  useEffect(() => {
    if (!activeChr) return;
    if (lastChromRef.current !== activeChr.id || chromosomeId !== activeChr.id) {
      lastChromRef.current = activeChr.id;
      setChromosomeId(activeChr.id);
      const firstAtg = seqRaw.toUpperCase().indexOf('ATG');
      setCursor(firstAtg >= 0 ? firstAtg : 0);
      setHomologIndex(0);
    }
  }, [activeChr, chromosomeId, seqRaw]);

  const windowData = useMemo(() => buildCodonWindow(seq, safeCursor, 90), [seq, safeCursor]);
  const currentBase = seq[safeCursor] ?? '-';
  const currentCodon = seq.slice(safeCursor - (safeCursor % 3), safeCursor - (safeCursor % 3) + 3);
  const cleanSegment = segment.toUpperCase().replace(/[^ATCG]/g, '');
  const segmentValid = cleanSegment.length > 0 && cleanSegment.length === segment.trim().length;

  const runEdit = async (edit: BaseEdit) => {
    if (!org || busy) return;
    setBusy(true);
    try {
      if (selectedId !== org.id) await selectOrganism(org.id);
      setNotes(locale === 'zh' ? ['正在写入染色体并重新计算基因表达与身体形态...'] : ['Writing chromosome and recomputing expression...']);
      const returned = await applyBaseEdit(edit);
      setNotes(returned.length > 0 ? returned : [
        locale === 'zh'
          ? `编辑已提交（${edit.type}，位置 ${edit.position ?? 0}），若未产生表型偏移请查看上方通知或检查目标序列上下文。`
          : `Edit submitted (${edit.type} at ${edit.position ?? 0}). Check toasts for details.`
      ]);
    } catch (err) {
      setNotes([`${locale === 'zh' ? '编辑异常' : 'Edit error'}: ${err instanceof Error ? err.message : String(err)}`]);
    } finally {
      setBusy(false);
    }
  };

  const applyModeForm = () => {
    if (!activeChr) return;
    if (mode === 'set-base') {
      void runEdit({ type: 'set-base', chromosomeId: activeChr.id, homologIndex: safeHomolog, position: safeCursor, value: pickedBase });
    } else if (mode === 'replace-range') {
      if (!segmentValid) return;
      void runEdit({ type: 'replace-range', chromosomeId: activeChr.id, homologIndex: safeHomolog, position: safeCursor, end: safeCursor + rangeLength, value: cleanSegment, segment: cleanSegment });
    } else if (mode === 'insert') {
      if (!segmentValid) return;
      void runEdit({ type: 'insert', chromosomeId: activeChr.id, homologIndex: safeHomolog, position: safeCursor, value: cleanSegment, segment: cleanSegment });
    } else if (mode === 'delete') {
      void runEdit({ type: 'delete', chromosomeId: activeChr.id, homologIndex: safeHomolog, position: safeCursor, end: safeCursor + rangeLength });
    } else if (mode === 'append-cassette') {
      if (!segmentValid) return;
      void runEdit({ type: 'append-cassette', chromosomeId: activeChr.id, homologIndex: safeHomolog, segment: cleanSegment, value: cleanSegment });
    }
  };

  const jumpToMotif = (motif: string) => {
    const found = findMotifPosition(seq, motif, safeCursor + 1);
    if (found >= 0) setCursor(found);
    else setNotes([locale === 'zh' ? `当前同源链未找到 motif ${motif}` : `Motif ${motif} not found on this homolog`]);
  };

  return (
    <div data-testid="panel-baseEditor-body">
      <OrganismTargetBar label={locale === 'zh' ? '碱基编辑目标染色体携带者' : 'Chromosome carrier'} />

      {!org || !activeChr ? (
        <div className="notice">{locale === 'zh' ? '世界尚未载入染色体数据，请稍候或先创建世界。' : 'Chromosome data not loaded yet.'}</div>
      ) : (
        <>
          <div className="grid-2" style={{ marginBottom: 7 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <span className="field-label">{locale === 'zh' ? '染色体' : 'Chromosome'}</span>
              <select
                className="select"
                value={activeChr.id}
                aria-label={locale === 'zh' ? '选择染色体' : 'Chromosome'}
                onChange={(e) => {
                  setChromosomeId(e.target.value);
                  setCursor(0);
                  setHomologIndex(0);
                }}
              >
                {chromosomes.map((c, i) => (
                  <option key={c.id} value={c.id}>
                    {c.label || `Chr ${i + 1}`} ({c.homologs.map((h) => h.length).join('/') } bp)
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <span className="field-label">{locale === 'zh' ? '同源染色体链' : 'Homolog strand'}</span>
              <select
                className="select"
                value={safeHomolog}
                aria-label={locale === 'zh' ? '选择同源链' : 'Homolog index'}
                onChange={(e) => { setHomologIndex(Number(e.target.value)); setCursor(0); }}
              >
                {activeChr.homologs.map((h, idx) => (
                  <option key={idx} value={idx}>{locale === 'zh' ? `同源 ${idx + 1}` : `Homolog ${idx + 1}`} ({h.length} bp)</option>
                ))}
              </select>
            </div>
          </div>

          <div className="subcard" style={{ padding: '6px 8px', marginBottom: 7 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <span className="field-label">
                {locale === 'zh' ? '游标位置 (0 基)' : 'Cursor (0-based)'}:
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 86, display: 'inline-block', marginLeft: 6, padding: '2px 5px' }}
                  min={0}
                  max={Math.max(0, seq.length - 1)}
                  value={safeCursor}
                  aria-label={locale === 'zh' ? '碱基位置输入' : 'Base position input'}
                  onChange={(e) => setCursor(clamp(Number(e.target.value), 0, Math.max(0, seq.length - 1)))}
                />
              </span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--cyan)' }}>
                bp {windowData.startPos}..{windowData.endPos} / {seq.length}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, seq.length - 1)}
              value={safeCursor}
              aria-label={locale === 'zh' ? '碱基位置滑块' : 'Base position slider'}
              onChange={(e) => setCursor(Number(e.target.value))}
            />
            <div className="row-wrap" style={{ marginTop: 5, fontSize: 11 }}>
              <span className="badge">当前碱基 <strong className="mono">{currentBase}</strong></span>
              <span className="badge badge-blue">密码子 <strong className="mono">{currentCodon || '-'}</strong></span>
              <button type="button" className="btn btn-xs" onClick={() => jumpToMotif('TATA')}>跳到 TATA 启动子</button>
              <button type="button" className="btn btn-xs" onClick={() => jumpToMotif('ATG')}>跳到下一个 ATG</button>
            </div>
          </div>

          {org.expression.genes.length > 0 ? (
            <div className="row-wrap" style={{ marginBottom: 6, gap: 4 }}>
              <span className="muted" style={{ fontSize: 10.5 }}>{locale === 'zh' ? '跳转基因起点' : 'Jump to gene start'}:</span>
              {org.expression.genes.slice(0, 10).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="btn btn-xs"
                  title={`${g.chromosomeId} ${g.start}..${g.end}`}
                  onClick={() => {
                    const targetChr = chromosomes.find((c) => c.id === g.chromosomeId);
                    if (targetChr) setChromosomeId(targetChr.id);
                    setCursor(Math.max(0, g.start));
                  }}
                >
                  <span className="mono">{g.start}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="codon-strip" data-testid="codon-strip">
            {windowData.codons.map((codon) => (
              <div key={codon.absStart} className={`codon-group${codon.kind === 'start' ? ' codon-start' : codon.kind === 'stop' ? ' codon-stop' : ''}`} title={codon.kind === 'start' ? '起始密码子 ATG' : codon.kind === 'stop' ? '终止密码子' : undefined}>
                <span className="codon-label">{codon.absStart}</span>
                <span className="codon-bases">
                  {codon.text.split('').map((base, idx) => {
                    const absPos = codon.positions[idx]!;
                    return (
                      <button
                        key={absPos}
                        type="button"
                        className={`base-cell base-${base}${absPos === safeCursor ? ' cursor-base' : ''}`}
                        data-testid={`base-${absPos}`}
                        data-pos={absPos}
                        title={`位置 ${absPos} 碱基 ${base}`}
                        onClick={() => {
                          setCursor(absPos);
                          setPickedBase(base === 'A' ? 'T' : 'A');
                        }}
                      >
                        {base}
                      </button>
                    );
                  })}
                </span>
              </div>
            ))}
          </div>

          <div className="base-picker-bar" data-testid="base-picker">
            <span className="muted" style={{ fontSize: 11 }}>{locale === 'zh' ? `将位置 ${safeCursor} 设为` : `Set pos ${safeCursor} to`}</span>
            {BASES.map((b) => (
              <button
                key={b}
                type="button"
                className={`base-pick-btn base-${b}`}
                data-testid={`base-pick-${b}`}
                title={`替换为碱基 ${b}`}
                disabled={busy}
                onClick={() => {
                  setPickedBase(b);
                  void runEdit({ type: 'set-base', chromosomeId: activeChr.id, homologIndex: safeHomolog, position: safeCursor, value: b });
                }}
              >
                {b}
              </button>
            ))}
            <span className="spacer" />
            <button type="button" className="btn btn-xs" onClick={() => openPanel('geneSummary')}>
              <Icon name="dna" size={14} />
              {locale === 'zh' ? '表达概览' : 'Expression'}
            </button>
          </div>

          <SectionTitle icon="sliders">{locale === 'zh' ? '区段编辑与基因盒追加' : 'Range Editing & Cassette'}</SectionTitle>
          <div className="row-wrap" style={{ marginBottom: 6 }}>
            {([
              ['set-base', '单碱基替换'],
              ['replace-range', '区段替换'],
              ['insert', '插入序列'],
              ['delete', '删除区段'],
              ['append-cassette', '追加基因盒']
            ] as Array<[EditMode, string]>).map(([id, label]) => (
              <button key={id} type="button" className={`btn btn-xs${mode === id ? ' active' : ''}`} onClick={() => setMode(id)}>
                {locale === 'zh' ? label : id}
              </button>
            ))}
          </div>

          {mode !== 'set-base' ? (
            <div className="field">
              {mode === 'delete' || mode === 'replace-range' ? (
                <div className="row" style={{ marginBottom: 5 }}>
                  <span className="field-label">{locale === 'zh' ? '区段长度 bp' : 'Range length bp'}</span>
                  <input type="number" min={1} max={500} className="input mono" style={{ width: 80 }} value={rangeLength} onChange={(e) => setRangeLength(clamp(Number(e.target.value), 1, 500))} />
                </div>
              ) : null}
              {mode !== 'delete' ? (
                <>
                  <input
                    className="input mono"
                    value={segment}
                    placeholder="仅输入 A T C G"
                    aria-label={locale === 'zh' ? 'DNA 片段序列' : 'DNA segment'}
                    onChange={(e) => setSegment(e.target.value)}
                  />
                  {!segmentValid ? <span className="text-coral" style={{ fontSize: 11 }}>{locale === 'zh' ? '序列只能包含 ATCG 字母' : 'Only ATCG letters are allowed'}</span> : null}
                </>
              ) : null}
              <button type="button" className="btn btn-sm btn-primary" disabled={busy || (mode !== 'delete' && !segmentValid)} onClick={applyModeForm}>
                <Icon name="check" size={14} />
                {busy ? (locale === 'zh' ? '写入中...' : 'Applying...') : (locale === 'zh' ? '执行该编辑' : 'Apply edit')}
              </button>
            </div>
          ) : null}

          <SectionTitle icon="info">{locale === 'zh' ? '编辑反馈与表型说明' : 'Edit Notes & Phenotype Feedback'}</SectionTitle>
          <div className="log-box" data-testid="base-edit-notes" role="status">
            {notes.length > 0 ? notes.map((n, i) => <div key={i}>{n}</div>) : (
              <span className="muted">
                {locale === 'zh'
                  ? '提示：点击上方任意字母可直接选择 A/T/C/G 替换。ATG 起始密码子为青色底，终止密码子为珊瑚红底。修改编码区可能改变指令操作码、靶性状或终止位置。'
                  : 'Tip: click any letter above and pick A, T, C or G. ATG start codons are teal and stop codons coral. Coding edits can shift opcodes, targets or stops.'}
              </span>
            )}
          </div>

          <div className="row-wrap muted" style={{ fontSize: 10.5, marginTop: 7, gap: 12 }}>
            <span>ATG: {seq.split('ATG').length - 1}</span>
            <span>TATA: {seq.split('TATA').length - 1}</span>
            <span>{locale === 'zh' ? '复制保真度' : 'Fidelity'}: {(org.genome.replicationFidelity * 100).toFixed(2)}%</span>
          </div>
        </>
      )}
    </div>
  );
}

export default BaseEditorPanel;
