import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { SectionTitle, StatBox } from '../../components/common';

export function ViewportControlPanel() {
  const { locale } = useT();
  const world = useWorkbenchStore((s) => s.world);
  const statsSummary = useWorkbenchStore((s) => s.statsSummary);
  const renderSnapshot = useWorkbenchStore((s) => s.renderSnapshot);

  if (!world) return null;
  return (
    <div>
      <div className="notice" style={{ marginBottom: 8 }}>
        {locale === 'zh'
          ? '三维主视口永久挂载在中央舞台中央，不会因打开或关闭面板而重建 WebGL 上下文。相机控制由视口右上角悬浮按钮与鼠标手势完成。'
          : 'The 3D viewport is permanently mounted in the center stage. Use the floating overlay buttons and mouse gestures to control the camera.'}
      </div>
      <SectionTitle icon="globe">{locale === 'zh' ? '舞台实时统计' : 'Stage Statistics'}</SectionTitle>
      <div className="grid-2" style={{ marginBottom: 8 }}>
        <StatBox label={locale === 'zh' ? '详细渲染个体' : 'Detailed organisms'} value={renderSnapshot?.organisms.length ?? world.organisms.length} />
        <StatBox label={locale === 'zh' ? '平均细胞数' : 'Mean cell count'} value={(statsSummary?.meanCells ?? 1).toFixed(2)} />
        <StatBox label={locale === 'zh' ? '多样性指数' : 'Diversity index'} value={(statsSummary?.diversityIndex ?? 0).toFixed(2)} tone="teal" />
        <StatBox label={locale === 'zh' ? '神经复杂度' : 'Neural complexity'} value={(statsSummary?.neuralComplexity ?? 0).toFixed(1)} />
      </div>
      <div className="kv-grid subcard" style={{ fontSize: 11 }}>
        <span className="kv-key">{locale === 'zh' ? '世界宽度' : 'World width'}</span><span className="kv-val">{world.settings.worldWidth}</span>
        <span className="kv-key">{locale === 'zh' ? '世界高度' : 'World height'}</span><span className="kv-val">{world.settings.worldHeight}</span>
        <span className="kv-key">{locale === 'zh' ? '左键拖拽' : 'Left drag'}</span><span className="kv-val">{locale === 'zh' ? '旋转轨道相机' : 'Orbit camera'}</span>
        <span className="kv-key">{locale === 'zh' ? '滚轮 / 右键' : 'Wheel / Right'}</span><span className="kv-val">{locale === 'zh' ? '缩放 / 平移' : 'Zoom / Pan'}</span>
        <span className="kv-key">{locale === 'zh' ? '单击 / 双击生物' : 'Click / Double click'}</span><span className="kv-val">{locale === 'zh' ? '选中 / 镜头聚焦' : 'Select / Focus'}</span>
      </div>
    </div>
  );
}

export default ViewportControlPanel;
