import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';

export function StatusBar() {
  const { locale, t } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const running = useWorkbenchStore((s) => s.running);
  const speed = useWorkbenchStore((s) => s.speed);
  const openPanels = useWorkbenchStore((s) => s.openPanels);
  const professionalMode = useWorkbenchStore((s) => s.professionalMode);
  const setLocale = useWorkbenchStore((s) => s.setLocale);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);

  return (
    <footer className="statusbar" data-testid="status-bar">
      <div className="row" style={{ gap: 12 }}>
        <span className="status-item">
          <span className={`dot${running ? '' : ' paused'}`} />
          {running ? (locale === 'zh' ? '演化运行中' : 'Evolving') : (locale === 'zh' ? '已暂停' : 'Paused')}
        </span>
        <span className="status-item mono">tick {world?.tick ?? 0}</span>
        <span className="status-item mono">speed {speed}x</span>
        <span className="status-item ellipsis" style={{ maxWidth: 260 }}>{world?.settings.biomeName || world?.settings.environment.worldTemplateName || ''}</span>
      </div>
      <div className="row" style={{ gap: 12 }}>
        <span className="status-item">{t('dock.panelsOpen')}: <span className="mono">{openPanels.filter((p) => p !== 'viewport').length}</span></span>
        <span className="status-item">{professionalMode ? (locale === 'zh' ? '专业全展开模式' : 'Full Pro Mode') : (locale === 'zh' ? '极简渐进模式' : 'Minimalist Progressive')}</span>
        <button type="button" className="btn btn-xs" style={{ minHeight: 18, height: 18, fontSize: 10, border: 'none', background: 'transparent' }} onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}>
          {locale === 'zh' ? 'English UI' : '中文界面'}
        </button>
        <button type="button" className="btn btn-xs" style={{ minHeight: 18, height: 18, fontSize: 10, border: 'none', background: 'transparent' }} onClick={() => setActiveModal('help')}>
          {locale === 'zh' ? '帮助手册' : 'Manual'}
        </button>
      </div>
    </footer>
  );
}

export default StatusBar;
