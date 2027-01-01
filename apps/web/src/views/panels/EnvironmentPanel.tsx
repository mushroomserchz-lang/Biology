import type { EnvironmentSettings, LearningMode } from '@biology/shared';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { DebouncedSlider, SectionTitle } from '../../components/common';
import { Icon } from '../../icons/Icon';
import { WORLD_TEMPLATES } from '../worldPresets';

interface EnvFieldDef {
  key: keyof EnvironmentSettings;
  zh: string;
  en: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const ENV_FIELDS: EnvFieldDef[] = [
  { key: 'temperatureBase', zh: '基准水温', en: 'Base temperature', min: -5, max: 95, step: 0.5, unit: 'C' },
  { key: 'lightLevel', zh: '光照强度', en: 'Light level', min: 0, max: 1.5, step: 0.01 },
  { key: 'oxygenLevel', zh: '溶解氧水平', en: 'Oxygen level', min: 0, max: 1.5, step: 0.01 },
  { key: 'nutrientRichness', zh: '养分丰度', en: 'Nutrient richness', min: 0, max: 1.5, step: 0.01 },
  { key: 'toxinBackground', zh: '背景毒素浓度', en: 'Background toxins', min: 0, max: 1, step: 0.01 },
  { key: 'uvIntensity', zh: '紫外辐射强度', en: 'UV intensity', min: 0, max: 2, step: 0.01 },
  { key: 'radiationLevel', zh: '电离辐射水平', en: 'Radiation level', min: 0, max: 2, step: 0.01 },
  { key: 'flowStrength', zh: '洋流流速强度', en: 'Flow strength', min: 0, max: 5, step: 0.05 },
  { key: 'mutationMultiplier', zh: '突变率倍率', en: 'Mutation multiplier', min: 0, max: 50, step: 0.1 },
  { key: 'divisionEnergyCost', zh: '分裂能量成本', en: 'Division energy cost', min: 10, max: 150, step: 1 },
  { key: 'carryingCapacityScale', zh: '环境容纳量倍率', en: 'Carrying capacity scale', min: 0.1, max: 5, step: 0.05 },
  { key: 'lamarckianRatio', zh: '拉马克学习遗传比例', en: 'Lamarckian inheritance ratio', min: 0, max: 1, step: 0.01 },
  { key: 'dayLengthSeconds', zh: '昼夜周期长度', en: 'Day length', min: 10, max: 600, step: 5, unit: 's' },
  { key: 'disasterFrequency', zh: '自然灾害频率', en: 'Disaster frequency', min: 0, max: 2, step: 0.05 }
];

const QUICK_DISASTERS = ['uv-surge', 'thermal-shock', 'ice-age', 'toxin-bloom', 'viral-outbreak', 'nutrient-boom', 'ocean-anoxia'];

export function EnvironmentPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const updateEnvironment = useWorkbenchStore((s) => s.updateEnvironment);
  const triggerDisaster = useWorkbenchStore((s) => s.triggerDisaster);

  if (!world) return null;
  const env = world.settings.environment;

  return (
    <div data-testid="panel-environment-body">
      <div className="subcard" style={{ background: 'rgba(45,212,191,0.06)' }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
          <strong style={{ fontSize: 12 }}>{env.worldTemplateName || world.settings.biomeName}</strong>
          <span className={`badge${world.settings.zoneMeta.zone === 'special' ? ' badge-amber' : ''}`}>
            {world.settings.zoneMeta.zone === 'special' ? '特殊魔改区' : '普通演化区'}
          </span>
        </div>
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
          {locale === 'zh'
            ? '信誉说明：在此面板调整温度、光照、养分等环境选择压属于标准生态实验参数调节，不会触发特殊区隔离；只有启用上帝沙盒魔改工具、注入未验证物理规则或外部导入生物码才会记录隔离来源。'
            : 'Tuning environmental selection pressures here is standard laboratory practice and does not quarantine the world. Raw physics cheats and external imports do.'}
        </div>
      </div>

      <SectionTitle icon="sun">{locale === 'zh' ? '生态模板快速切换' : 'Environment Presets'}</SectionTitle>
      <div className="grid-2" style={{ marginBottom: 8 }}>
        {WORLD_TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            className={`btn btn-xs${env.worldTemplateId === tpl.id ? ' active' : ''}`}
            title={locale === 'zh' ? tpl.descZh : tpl.descEn}
            onClick={() => void updateEnvironment(tpl.environment)}
          >
            {locale === 'zh' ? tpl.nameZh : tpl.nameEn}
          </button>
        ))}
      </div>

      <SectionTitle icon="sliders">{locale === 'zh' ? '连续环境参数（拖动释放后生效）' : 'Environment Parameters'}</SectionTitle>
      {ENV_FIELDS.map((f) => (
        <DebouncedSlider
          key={f.key}
          label={locale === 'zh' ? f.zh : f.en}
          value={Number(env[f.key] ?? f.min)}
          min={f.min}
          max={f.max}
          step={f.step}
          unit={f.unit}
          onCommit={(val) => void updateEnvironment({ [f.key]: val } as Partial<EnvironmentSettings>)}
          delay={520}
        />
      ))}

      <div className="subcard" style={{ marginTop: 4 }}>
        <div className="field">
          <span className="field-label">{locale === 'zh' ? '学习模式 (learningMode)' : 'Learning mode'}</span>
          <select className="select" value={env.learningMode} onChange={(e) => void updateEnvironment({ learningMode: e.target.value as LearningMode })}>
            <option value="hebbian">hebbian - 赫布学习</option>
            <option value="evolutionary">evolutionary - 演化遗传</option>
            <option value="actor-critic">actor-critic - 强化学习</option>
            <option value="hybrid">hybrid - 混合学习</option>
          </select>
        </div>
        <label className="row" style={{ gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
          <input type="checkbox" checked={env.catastrophesEnabled} onChange={(e) => void updateEnvironment({ catastrophesEnabled: e.target.checked })} />
          {locale === 'zh' ? '启用随机自然灾变（受上方自然灾害频率控制）' : 'Enable stochastic natural catastrophes'}
        </label>
      </div>

      <SectionTitle icon="warning">{locale === 'zh' ? '快速施加选择压灾变' : 'Quick Disaster Shocks'}</SectionTitle>
      <div className="row-wrap">
        {QUICK_DISASTERS.map((k) => (
          <button key={k} type="button" className="btn btn-xs" onClick={() => void triggerDisaster(k)}>{k}</button>
        ))}
      </div>
    </div>
  );
}

export default EnvironmentPanel;
