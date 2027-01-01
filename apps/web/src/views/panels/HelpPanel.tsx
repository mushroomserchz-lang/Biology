import { useState, type ReactNode } from 'react';
import { useWorkbenchStore } from '../../store/workbench';
import { useT } from '../../i18n';
import { Icon, type IconName } from '../../icons/Icon';
import { SettingsControls } from './SettingsControls';
import { useUiActions } from '../../components/uiContext';

type SectionKey = 'core' | 'multi' | 'dna' | 'brain' | 'repro' | 'luck' | 'branch' | 'zone' | 'crypto' | 'keys' | 'settings';

export function HelpPanel() {
  const { locale, t } = useT();
  const shortcuts = useWorkbenchStore((s) => s.shortcuts);
  const loadDemoWorld = useWorkbenchStore((s) => s.loadDemoWorld);
  const setProfessionalMode = useWorkbenchStore((s) => s.setProfessionalMode);
  const { openNewWorld, restartTutorial } = useUiActions();

  const [active, setActive] = useState<SectionKey | 'all'>('all');

  const zh = locale === 'zh';
  const tabs: Array<{ id: SectionKey | 'all'; label: string }> = [
    { id: 'all', label: zh ? '全部阅读' : 'Read All' },
    { id: 'core', label: zh ? '核心循环' : 'Core Loop' },
    { id: 'multi', label: zh ? '多细胞起源' : 'Multicellularity' },
    { id: 'dna', label: zh ? 'DNA 与基因卡' : 'DNA & Cards' },
    { id: 'brain', label: zh ? '学习与拉马克' : 'Brain & Lamarck' },
    { id: 'repro', label: zh ? '生殖与表观' : 'Reproduction' },
    { id: 'luck', label: zh ? '隐性气运' : 'Lineage Luck' },
    { id: 'branch', label: zh ? '时间分支' : 'Branches' },
    { id: 'zone', label: zh ? '分区隔离' : 'Zones' },
    { id: 'crypto', label: zh ? '生物码加密' : 'Encryption' },
    { id: 'keys', label: zh ? '快捷键表' : 'Shortcuts' },
    { id: 'settings', label: zh ? '界面设置' : 'Settings' }
  ];

  const show = (id: SectionKey) => active === 'all' || active === id;

  const section = (id: SectionKey, icon: IconName, title: string, body: ReactNode) =>
    show(id) ? (
      <section key={id} className="manual-section" id={`manual-${id}`}>
        <h4><Icon name={icon} size={16} />{title}</h4>
        {body}
      </section>
    ) : null;

  return (
    <div className="help-article" data-testid="panel-help-body">
      <div className="subcard" style={{ background: 'linear-gradient(135deg, rgba(45,212,191,0.14), rgba(56,189,248,0.06))' }}>
        <h3 style={{ color: '#ecfeff' }}>{zh ? 'Biology 生命演化实验台完全手册' : 'Biology Evolution Workbench Manual'}</h3>
        <p>
          {zh
            ? '本平台是一个以真实 DNA 编码、遗传漂变、自然选择、神经元可塑性与形态发生为核心的生命沙盒。没有任何硬编码“升级点”直接改变外观：你看到的每一次变化都源于序列、表达与环境筛选。'
            : 'Biology simulates real DNA cassettes, genetic drift, natural selection, neural plasticity and morphogenesis. Traits emerge from genome expression, never hardcoded level-ups.'}
        </p>
        <div className="row-wrap">
          <button type="button" className="btn btn-xs btn-primary" onClick={openNewWorld}><Icon name="globe" size={14} />{t('action.newWorld')}</button>
          <button type="button" className="btn btn-xs btn-amber" onClick={() => setProfessionalMode(!useWorkbenchStore.getState().professionalMode)}><Icon name="layers" size={14} />{t('action.professional')}</button>
          <button type="button" className="btn btn-xs" onClick={() => void loadDemoWorld('differentiation')}>{t('demo.differentiation')}</button>
          <button type="button" className="btn btn-xs" onClick={restartTutorial}><Icon name="help" size={14} />{zh ? '重新打开新手引导卡片' : 'Restart Tutorial'}</button>
        </div>
      </div>

      <div className="manual-nav">
        {tabs.map((tb) => (
          <button key={tb.id} type="button" className={`btn btn-xs${active === tb.id ? ' active' : ''}`} onClick={() => setActive(tb.id)}>{tb.label}</button>
        ))}
      </div>

      {section('core', 'flask', zh ? '一、核心循环与从极简起步' : '1. Core Loop & Progressive Workbench', (
        <>
          <p>{zh
            ? '默认以「极简起步、逐步解锁」方式进入工作台：初始只打开生物名录与基因表达概览，左缘工具导航的六组图标（基因实验室、形态工程、神经学习、生命演化、世界法则、数据档案）随时可点开全部功能，绝不需要刷肝解锁。'
            : 'The default minimalist layout opens a compact roster and expression summary. The left tool rail unlocks every feature on demand with zero grinding.'}</p>
          <ul>
            <li>{zh ? '第一步：单细胞在生态缸中摄取营养或进行光合/化能合成，积累 ATP 能量并分裂。点击顶部「推进世代」可在后台 Worker 中快进 1、10 或 100 代。' : 'Start with single cells gathering energy and dividing. Use Advance Generations to fast-forward 1, 10 or 100 generations in the background worker.'}</li>
            <li>{zh ? '第二步：收集演化能量与里程碑奖励的定向货币，在「基因池」抽取带有真实 DNA 片段的基因卡，注入目标个体。' : 'Earn evolution energy and milestone currency, draw gene cards with real DNA segments and inject them.'}</li>
            <li>{zh ? '第三步：观察性状、身体细胞数、神经网络行为与死亡率变化；用「手动存档」和「时间分支」对比不同实验路线。' : 'Observe trait shifts, body cell counts, brain behavior and survival across branching timelines.'}</li>
          </ul>
        </>
      ))}

      {section('multi', 'body', zh ? '二、如何从单细胞走向多细胞' : '2. From Single Cell to Multicellularity', (
        <>
          <p>{zh
            ? '多细胞不是一次按钮点击，而是性状阈值与细胞分化机制的涌现：当后代的黏附（adhesion）、细胞外基质（extracellularMatrix）与结构完整性足够高，且分裂抑制与细胞凋亡（apoptosis）能平衡生长时，子细胞分裂后不再散开，形成三维细胞团。'
            : 'Multicellularity emerges when adhesion and extracellular matrix keep daughter cells together while division, differentiation and apoptosis prevent runaway growth.'}</p>
          <ul>
            <li>{zh ? '推荐起点：新建世界选择「黏附群居原始细胞（colonial-progenitor）」，或直接点击上方「载入演示」中的多细胞分化场景。' : 'Start with the Colonial Progenitor preset or load the differentiation demo world.'}</li>
            <li>{zh ? '基因路线：在基因池「形态结构池」抽取黏附与细胞外基质卡注入；或用「宏观性状调节」温和提高细胞黏附、降低过快的分裂倾向。' : 'Use the Morphology gene pool or gently raise adhesion and tune division in Macro Traits.'}</li>
            <li>{zh ? '表观与分化：提高细胞干性（stemness）与分化通路、抑制过度癌变。癌变细胞簇会在「形态蓝图切片」面板中以红色高亮显示。' : 'Balance stemness and differentiation while suppressing cancer. Tumor clusters appear in coral on the Body Blueprint slices.'}</li>
          </ul>
        </>
      ))}

      {section('dna', 'dna', zh ? '三、真实 DNA 密码子与基因卡的关系' : '3. Real DNA Codons vs Gene Cards', (
        <>
          <p>{zh
            ? '每条染色体由一条或多条同源链字符串（A、T、C、G）构成。序列按三个碱基一组读取为密码子：ATG 是起始密码子（甲硫氨酸 M），TAA、TAG、TGA 是终止密码子，TATA 附近序列与上游启动子强度、触发子密码子共同决定基因何时被转录。'
            : 'Chromosomes are strings of A, T, C and G read in triplets. ATG starts translation, TAA/TAG/TGA terminate, and TATA-box promoters plus trigger codons control transcription.'}</p>
          <p>{zh
            ? '基因卡（GeneCardBlueprint）不是一张数值贴纸，而是一段经过编码的真实 DNA 序列（dnaSegment）。编码器把虚拟机指令（opcode、target、operand）按 5 碱基编码为特定密码子序列并拼接启动子与终止子。注入基因卡时，这段真实序列被写入染色体，随后由基因组虚拟机（VM）翻译回指令程序并表达蛋白质，最后更新性状档案。'
            : 'Gene cards carry real DNA segments encoding VM instructions (opcode, target, operand) flanked by promoters and terminators. Injecting a card writes that DNA into chromosomes, where the genome VM expresses it into trait shifts.'}</p>
          <ul>
            <li>{zh ? '在「碱基编辑器」里点击单碱基替换 A/T/C/G 可能改变操作码、目标性状编号或提前产生终止密码子，从而导致完全不同的蛋白质行为。' : 'A single base substitution can change an opcode, trait target or introduce a premature stop codon.'}</li>
            <li>{zh ? '插入或删除非 3 倍数长度的片段会造成移码突变，使后续密码子阅读框整体错位：威力巨大但极易失活，请先用本地分支备份。' : 'Indels of non-multiple-of-3 length shift the reading frame. Save a branch before experimenting.'}</li>
          </ul>
        </>
      ))}

      {section('brain', 'brain', zh ? '四、学习模式、训练与拉马克遗传比例' : '4. Learning Modes & Lamarckian Inheritance', (
        <>
          <ul>
            <li>hebbian：{zh ? '赫布学习：经常一起激活的输入与隐藏突触权重同步增强，适合无监督环境联想。' : 'Hebbian learning strengthens co-active synapses.'}</li>
            <li>evolutionary：{zh ? '演化学习：个体一生权重相对固定，依赖代际突变与自然选择筛选更好的初始网络。' : 'Evolutionary learning relies on mutation and selection across generations.'}</li>
            <li>actor-critic：{zh ? '行动者-评论家强化学习：内置价值评论家网络估计未来收益，根据奖励信号更新策略。' : 'Actor-critic RL uses a value critic to optimize policy from rewards.'}</li>
            <li>hybrid：{zh ? '混合模式：同时运行赫布局部可塑性与强化学习塑形。' : 'Hybrid combines local Hebbian plasticity with reinforcement learning.'}</li>
          </ul>
          <p>{zh
            ? '拉马克遗传比例（lamarckianRatio / lamarckianInheritanceRatio）：控制父母一生学习获得的神经网络权重有多大比例遗传给下一代。设为 0 表示子代只继承初始先天网络，设为 1 则子代直接继承亲代习得的大部分突触经验。你可以在「神经学习」面板直接用正反馈（+1.5）或负反馈（-1.5）信号训练当前个体，或直接微调 w1、w2 的突触权重。'
            : 'The Lamarckian ratio controls how much learned synaptic weight is passed to offspring (0 = innate only, 1 = full inheritance). Train selected organisms with positive/negative reward signals or fine-tune w1/w2 directly.'}</p>
        </>
      ))}

      {section('repro', 'cell', zh ? '五、遗传、配子、有性生殖与表观遗传' : '5. Genetics, Gametes & Epigenetics', (
        <>
          <p>{zh
            ? '有性生殖通过减数分裂产生配子（精子 sperm 与卵细胞 ovum），同源染色体之间发生交叉互换（受 crossoverRate 影响）。「收集配子」可把样本存入配子库，在孵育实验室用「精卵结合」进行体外受精，或直接用两只成体进行人工配对繁殖（mateOrganisms）。'
            : 'Meiosis produces sperm and ovum gametes with crossover recombination. Collect gametes into the bank for IVF or breed two adults directly.'}</p>
          <p>{zh
            ? '倍性（ploidy）与同源染色体数量决定了二倍体生物面对有害隐性突变时的缓冲能力。表观遗传标记（甲基化 methylation 抑制表达、激活 activation 促进开放）不写改 DNA 字母，但能跨代保持若干世代（stabilityGenerations）后逐渐衰减。'
            : 'Ploidy buffers recessive deleterious mutations. Epigenetic methylation and activation marks modulate expression without rewriting bases and decay over generations.'}</p>
        </>
      ))}

      {section('luck', 'gacha', zh ? '六、隐性血统气运与诗性神谕' : '6. Hidden Lineage Luck & Poetic Omens', (
        <p>{zh
          ? '基因池抽卡的概率并非固定公开常数：系统结合血统隐性气运（个体与谱系携带的隐藏幸运特质）、已解锁多样性、物种丰富度奖励与定向货币引导共同决定稀有度分布。为了保持探索的神秘感与代入感，界面不会显示任何精确概率数字，只通过深海神谕（lastLuckHint）用诗句暗示当前气运是顺遂、平淡还是暗流涌动。里程碑达成（多细胞、物种形成、内共生等）会奖励定向货币与能量。'
          : 'Gacha odds are not static public numbers: they blend hidden lineage luck, diversity bonuses and targeted guidance. Rather than exposing raw probabilities, the workbench whispers poetic omens through lastLuckHint. Milestones grant energy and rare currency.'}</p>
      ))}

      {section('branch', 'branch', zh ? '七、分支树与时间回滚语义' : '7. Branch Timelines & Rollback Semantics', (
        <>
          <ul>
            <li>{zh ? '本地无限分支：所有手动存档与自动存档保存在浏览器 IndexedDB 中，并按父节点关系构成树。自动存档会滚动保留最近 80 个（固定保护的快照除外）。' : 'Local snapshots live in IndexedDB as a branching tree (last 80 auto snapshots, pinned ones exempt).'}</li>
            <li>{zh ? '回滚绝不删除原时间线：点击「回退并创建新分支」时，系统先把你当前的进度保存为一个新快照，再从历史快照载入世界并派生一条全新分支。你可以随时跳回旧分支比较两条演化路线。' : 'Rollback first saves your current progress, then loads the chosen snapshot as a brand-new branch. The original timeline remains intact.'}</li>
            <li>{zh ? '云端策略：登录 GitHub 后，云端为每个世界保留最近 5 步自动快照滚动覆盖，外加独立的手动存档槽位（支持置顶保护）。' : 'Cloud retains the last 5 auto snapshots per world plus separate manual slots.'}</li>
          </ul>
        </>
      ))}

      {section('zone', 'lock', zh ? '八、普通区与特殊魔改区隔离规则' : '8. Normal vs Special Zone Quarantine', (
        <>
          <p>{zh
            ? '为了保护普通玩家的生态经济、荣誉榜与原生演化体验，世界来源被严格划分：'
            : 'To protect fair progression and native ecosystems, provenance is strictly separated:'}</p>
          <ul>
            <li>{zh ? '普通演化区（Normal）：原生种子起源、正常环境选择压调节、基因池抽取、普通基因编辑与世界内生演化。这里的产物可以自由进入普通市场交易、普通排行榜与普通区云端存档。' : 'Normal zone: native seeds, standard environment tuning, gene pools and lab base edits qualify for normal markets, leaderboards and normal cloud saves.'}</li>
            <li>{zh ? '特殊魔改区（Special）：外部导入的生物码（即使内容本身未加密）、上帝沙盒工具（资源注入、瞬时演化、物理覆写）、绕过存活验证或未通过验证的自定义物理规则（runCustomPhysicsRule）、originZone 为 special 的基因卡。' : 'Special zone: external biocode imports, god-mode sandbox tweaks, raw custom physics rules and originZone=special cards.'}</li>
            <li>{zh ? '服务器强制隔离（Quarantine）：即使本地手动把标记改回 normal，上传云端、提交排行榜、市场交易和游客升级时，服务器仍会检查 declaredOrigin、sandboxModified、externalImportCount 与染色体指纹来源，强制隔离到特殊分区。' : 'Server-side quarantine checks declaredOrigin, sandboxModified and externalImportCount on upload, trade, leaderboard submission and guest upgrades.'}</li>
          </ul>
        </>
      ))}

      {section('crypto', 'key', zh ? '九、生物码格式、加密与零知识密码警告' : '9. Biocode Format & Zero-Knowledge Passwords', (
        <>
          <ul>
            <li>BIOR1.：{zh ? '未加密便携生物码（R 代表 Raw/Readable），可在任何离线浏览器直接导入。' : 'Unencrypted portable biocode, importable offline.'}</li>
            <li>BIOE1.：{zh ? '密码加密生物码（E 代表 Encrypted）。使用 PBKDF2-SHA256（210,000 次迭代）从密码和盐派生 AES-GCM 256 位密钥加密载荷。' : 'Encrypted biocode using PBKDF2-SHA256 (210,000 iterations) and AES-GCM 256-bit.'}</li>
            <li>{zh ? '零知识警告：加密在本地浏览器内完成，密码绝不上传服务器。忘记密码后任何人都无法解密数据（包括开发者）。密码最短 4 位，强烈建议使用长密码并另外抄录。' : 'Encryption happens locally with zero knowledge. If you forget the password, nobody can recover the data.'}</li>
            <li>{zh ? '二进制 .bio 文件与文本码内容等价但体积更紧凑（原始字节容器），大备份请优先下载 .bio。备份内容绝不包含云端货币、市场交易记录或账号令牌。' : 'Binary .bio files contain the same container bytes and are compact for large backups. Cloud currency and tokens are never included.'}</li>
          </ul>
        </>
      ))}

      {section('keys', 'sliders', zh ? '十、键盘快捷键速查表' : '10. Keyboard Shortcuts Cheat Sheet', (
        <div className="grid-2">
          {Object.entries(shortcuts).map(([action, binding]) => (
            <div key={action} className="row" style={{ justifyContent: 'space-between', padding: '5px 8px', background: 'rgba(5,18,32,0.6)', borderRadius: 6 }}>
              <span style={{ fontSize: 11.5 }}>{t(`shortcut.${action}`)}</span>
              <span className="kbd">{binding}</span>
            </div>
          ))}
        </div>
      ))}

      {section('settings', 'settings', zh ? '十一、界面偏好与快捷键改键' : '11. Interface Preferences & Rebinding', (
        <SettingsControls />
      ))}
    </div>
  );
}

export default HelpPanel;
