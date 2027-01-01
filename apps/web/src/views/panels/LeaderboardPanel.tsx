import { useState } from 'react';
import type { LeaderboardEntry } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon } from '../../icons/Icon';
import { SectionTitle } from '../../components/common';

const CATEGORIES: Array<{ id: LeaderboardEntry['category']; zh: string; en: string; unit: string }> = [
  { id: 'diversity', zh: '生态多样性', en: 'Diversity', unit: 'index' },
  { id: 'generations', zh: '最高演化世代', en: 'Generations', unit: 'gen' },
  { id: 'neural-complexity', zh: '神经复杂度', en: 'Neural complexity', unit: 'score' },
  { id: 'longevity', zh: '文明存续时间', en: 'Longevity', unit: 's' },
  { id: 'morphology', zh: '形态规模极限', en: 'Morphology', unit: 'cells' }
];

export function LeaderboardPanel() {
  const { locale, t } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const entries = useWorkbenchStore((s) => s.leaderboardEntries);
  const loadLeaderboard = useWorkbenchStore((s) => s.loadLeaderboard);
  const submitLeaderboardScore = useWorkbenchStore((s) => s.submitLeaderboardScore);
  const cloudUser = useWorkbenchStore((s) => s.cloudUser);

  const [category, setCategory] = useState<LeaderboardEntry['category']>('diversity');

  const selectCategory = (next: LeaderboardEntry['category']) => {
    setCategory(next);
    void loadLeaderboard(next);
  };

  if (!world) return null;
  const isSpecial = world.settings.zoneMeta.zone !== 'normal' || world.settings.zoneMeta.sandboxModified;
  const activeCat = CATEGORIES.find((c) => c.id === category)!;

  return (
    <div data-testid="panel-leaderboard-body">
      <div className="notice" style={{ marginBottom: 8, fontSize: 11 }}>
        <Icon name="trophy" size={16} />
        <span>
          {locale === 'zh'
            ? '排行榜只记录荣誉积分与物种演化成就，不涉及真实货币。所有成绩由服务端审核：检测到特殊区来源、外部导入数量异常或数值超出合理上限的记录会标记复核状态。'
            : 'Leaderboards are honor records only, reviewed by the server for anomalies.'}
        </span>
      </div>

      {isSpecial ? (
        <div className="notice notice-warn" style={{ marginBottom: 8, fontSize: 11 }} data-testid="leaderboard-special-notice">
          当前世界属于特殊魔改区或带有沙盒修改标记，不能提交普通区荣誉纪录。请在原生普通区世界取得成绩后再提交。
        </div>
      ) : null}

      <div className="row-wrap" style={{ marginBottom: 8 }}>
        <div className="pill-tabs" style={{ marginBottom: 0 }}>
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" className={`btn btn-xs${category === c.id ? ' active' : ''}`} onClick={() => selectCategory(c.id)} data-testid={`leaderboard-tab-${c.id}`}>
              {locale === 'zh' ? c.zh : c.en}
            </button>
          ))}
        </div>
      </div>

      <SectionTitle icon="trophy" right={
        <span className="row" style={{ gap: 5 }}>
          <span className="mono muted" style={{ fontSize: 10.5 }}>{entries.length}</span>
          <button type="button" className="btn btn-xs" onClick={() => void loadLeaderboard(category)}>
            {t('action.refresh')}
          </button>
        </span>
      }>
        {locale === 'zh' ? activeCat.zh : activeCat.en}
      </SectionTitle>
      <div className="table-scroll" style={{ maxHeight: 300, marginBottom: 10 }}>
        <table className="data-table" style={{ fontSize: 11 }}>
          <thead>
            <tr>
              <th>#</th>
              <th>{locale === 'zh' ? '实验者' : 'Explorer'}</th>
              <th>{locale === 'zh' ? '成绩' : 'Score'}</th>
              <th>{locale === 'zh' ? '关键指标' : 'Metrics'}</th>
              <th>{locale === 'zh' ? '复核状态' : 'Review'}</th>
            </tr>
          </thead>
          <tbody>
            {entries.slice(0, 50).map((e, idx) => (
              <tr key={e.id}>
                <td className="mono" style={{ fontWeight: 700, color: idx < 3 ? 'var(--amber-soft)' : undefined }}>{idx + 1}</td>
                <td>{e.username}</td>
                <td className="mono text-teal" style={{ fontWeight: 700 }}>{e.score.toFixed(category === 'diversity' || category === 'neural-complexity' ? 3 : 0)}</td>
                <td className="muted" style={{ fontSize: 10 }}>
                  <div>物种 {e.speciesCount} | G{e.generationIndex}</div>
                  <div>细胞 {e.maxCellsPerOrganism} | {e.worldYears.toFixed(0)}yr</div>
                </td>
                <td>
                  {e.reviewStatus === 'clean' ? (
                    <span className="badge">已复核</span>
                  ) : (
                    <span className="badge badge-amber" title={e.reviewReasons.join('; ')}>待复核异常</span>
                  )}
                </td>
              </tr>
            ))}
            {entries.length === 0 ? (
              <tr><td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 16 }}>{locale === 'zh' ? '暂无榜单数据（后端离线或尚无提交）。' : 'No leaderboard entries yet.'}</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
        <span className="muted" style={{ fontSize: 11 }}>
          {!cloudUser ? (locale === 'zh' ? '登录 GitHub 后可提交成绩' : 'Login required to submit') : `当前世界成绩将归入「${activeCat.zh}」`}
        </span>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={isSpecial}
          title={isSpecial ? '特殊区或沙盒修改世界不能提交普通区排行榜' : undefined}
          onClick={() => void submitLeaderboardScore(category)}
          data-testid="leaderboard-submit-button"
        >
          <Icon name="upload" size={14} />
          {locale === 'zh' ? '提交当前世界纪录' : 'Submit current record'}
        </button>
      </div>
    </div>
  );
}

export default LeaderboardPanel;
