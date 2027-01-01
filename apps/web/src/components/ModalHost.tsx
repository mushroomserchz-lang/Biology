import { useWorkbenchStore } from '../store/workbench';
import { useT } from '../i18n';
import { ModalShell } from './Modal';
import { GachaModal } from './GachaModal';
import { SettingsControls } from '../views/panels/SettingsControls';
import MarketPanel from '../views/panels/MarketPanel';
import LeaderboardPanel from '../views/panels/LeaderboardPanel';
import CloudPanel from '../views/panels/CloudPanel';
import HelpPanel from '../views/panels/HelpPanel';
import PhylogenyPanel from '../views/panels/PhylogenyPanel';
import CodexPanel from '../views/panels/CodexPanel';
import GeneWorkshopPanel from '../views/panels/GeneWorkshopPanel';
import PresetsPanel from '../views/panels/PresetsPanel';
import BiocodePanel from '../views/panels/BiocodePanel';
import { Icon } from '../icons/Icon';

export function ModalHost() {
  const activeModal = useWorkbenchStore((s) => s.activeModal);
  const setActiveModal = useWorkbenchStore((s) => s.setActiveModal);
  const { t, locale } = useT();

  if (!activeModal) return null;
  const close = () => setActiveModal(null);

  switch (activeModal) {
    case 'gacha':
      return <GachaModal />;
    case 'import-export':
      return (
        <ModalShell title={t('modal.importExport')} icon="key" onClose={close} size="wide" testId="modal-import-export">
          <BiocodePanel />
        </ModalShell>
      );
    case 'market':
      return (
        <ModalShell title={t('modal.market')} icon="market" onClose={close} size="wide" testId="modal-market">
          <MarketPanel />
        </ModalShell>
      );
    case 'leaderboard':
      return (
        <ModalShell title={t('modal.leaderboard')} icon="trophy" onClose={close} size="default" testId="modal-leaderboard">
          <LeaderboardPanel />
        </ModalShell>
      );
    case 'cloud':
      return (
        <ModalShell title={t('modal.cloud')} icon="cloud" onClose={close} size="wide" testId="modal-cloud">
          <CloudPanel />
        </ModalShell>
      );
    case 'help':
      return (
        <ModalShell title={t('modal.help')} icon="book" onClose={close} size="wide" testId="modal-help">
          <HelpPanel />
        </ModalShell>
      );
    case 'phylogeny':
      return (
        <ModalShell title={t('action.phylogeny')} icon="tree" onClose={close} size="wide" testId="modal-phylogeny">
          <PhylogenyPanel />
        </ModalShell>
      );
    case 'codex':
      return (
        <ModalShell title={t('action.codex')} icon="book" onClose={close} size="wide" testId="modal-codex">
          <CodexPanel />
        </ModalShell>
      );
    case 'gene-workshop':
    case 'custom-rules':
      return (
        <ModalShell title="基因回路工坊 Gene Circuit Workshop" icon="code" onClose={close} size="wide" testId="modal-gene-workshop">
          <GeneWorkshopPanel />
        </ModalShell>
      );
    case 'presets':
      return (
        <ModalShell title={locale === 'zh' ? '生命蓝本预设库' : 'Organism Presets'} icon="spawn" onClose={close} size="default" testId="modal-presets">
          <PresetsPanel />
        </ModalShell>
      );
    case 'settings':
      return (
        <ModalShell
          title={t('modal.settings')}
          icon="settings"
          onClose={close}
          size="compact"
          testId="modal-settings"
          headerExtra={
            <button type="button" className="btn btn-xs" onClick={() => setActiveModal('help')}>
              <Icon name="help" size={14} />
              {locale === 'zh' ? '完整手册' : 'Full manual'}
            </button>
          }
        >
          <SettingsControls />
        </ModalShell>
      );
    default:
      return null;
  }
}

export default ModalHost;
