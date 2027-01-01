import { useEffect, useState } from 'react';
import { Icon } from '../icons/Icon';
import { useT } from '../i18n';
import { useWorkbenchStore } from '../store/workbench';
import { panelDesc, panelTitle } from '../i18n/panelMeta';

export const ONBOARDING_STORAGE_KEY = 'biology-onboarded-v1';
export const ONBOARDING_RESET_EVENT = 'biology-onboarding-reset';

export function readOnboarded(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissOnboardingStorage(): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Storage unavailable: still hide for session.
  }
}

export function OnboardingCard() {
  const { t, locale } = useT();
  const professionalMode = useWorkbenchStore((s) => s.professionalMode);
  const setProfessionalMode = useWorkbenchStore((s) => s.setProfessionalMode);
  const openPanel = useWorkbenchStore((s) => s.openPanel);
  const pushToast = useWorkbenchStore((s) => s.pushToast);
  const [visible, setVisible] = useState(() => !readOnboarded());

  useEffect(() => {
    const reopen = () => {
      try {
        localStorage.removeItem(ONBOARDING_STORAGE_KEY);
      } catch {
        // Ignore.
      }
      setVisible(true);
    };
    window.addEventListener(ONBOARDING_RESET_EVENT, reopen);
    return () => window.removeEventListener(ONBOARDING_RESET_EVENT, reopen);
  }, []);

  if (!visible) return null;

  const close = () => {
    dismissOnboardingStorage();
    setVisible(false);
  };

  return (
    <aside className="onboarding-card" data-testid="onboarding-card" aria-label={t('onboarding.title')}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row" style={{ gap: 7, color: 'var(--teal-soft)', fontWeight: 700, fontSize: 13 }}>
          <Icon name="flask" size={16} />
          <span>{t('onboarding.title')}</span>
        </div>
        <button type="button" className="btn btn-icon btn-xs" aria-label={t('action.close')} title={t('action.close')} onClick={close} style={{ width: 22, height: 22, minHeight: 22 }}>
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="onboarding-step"><span className="text-teal mono">1</span><span>{t('onboarding.step1')}</span></div>
      <div className="onboarding-step"><span className="text-teal mono">2</span><span>{t('onboarding.step2')}</span></div>
      <div className="onboarding-step"><span className="text-teal mono">3</span><span>{t('onboarding.step3')}</span></div>

      <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--cyan)' }}>{t('onboarding.proHint')}</div>

      <div className="row-wrap" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="btn btn-sm btn-amber"
          onClick={() => {
            openPanel('baseEditor');
            pushToast(t('unlock.toast', { name: panelTitle('baseEditor', locale), desc: panelDesc('baseEditor', locale) }), 'info');
          }}
        >
          <Icon name="edit" size={14} />
          {locale === 'zh' ? '碱基编辑' : 'Base Editor'}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            setProfessionalMode(!professionalMode);
            dismissOnboardingStorage();
            setVisible(false);
          }}
        >
          <Icon name="layers" size={14} />
          {t('action.professional')}
        </button>
        <button type="button" className="btn btn-sm btn-primary" onClick={close}>
          <Icon name="check" size={14} />
          {t('onboarding.gotIt')}
        </button>
      </div>
    </aside>
  );
}
