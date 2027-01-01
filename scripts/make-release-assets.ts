import fs from 'node:fs';
import path from 'node:path';
import { encodeBiocodeBytes } from '../packages/shared/src/biocode.ts';
import { createBuiltinGeneLibrary } from '../packages/genetics/src/index.ts';
import { listStarterPresets } from '../packages/sim/src/index.ts';

const outDir = path.resolve('.release');
fs.mkdirSync(outDir, { recursive: true });

const presets = listStarterPresets();
const starter = presets[0];
if (!starter) throw new Error('no starter presets available for release assets');

const organismCode = await encodeBiocodeBytes(starter.organism, 'organism');
fs.writeFileSync(path.join(outDir, 'starter-organism.bio'), organismCode);

const cards = createBuiltinGeneLibrary().slice(0, 12);
const packCode = await encodeBiocodeBytes(
  { schema: 'biology.gene-pack.v1', blueprints: cards, exportedAt: new Date().toISOString() },
  'gene-pack',
  { password: undefined }
);
fs.writeFileSync(path.join(outDir, 'gene-library-pack.bio'), packCode);

fs.copyFileSync(path.resolve('docker-compose.yml'), path.join(outDir, 'docker-compose.yml'));
fs.copyFileSync(path.resolve('.env.example'), path.join(outDir, 'env.example'));

const notes = `# Biology ${process.env.GITHUB_REF_NAME ?? 'v1.0.0'} 正式版

## 主要特性

- 分层真实基因系统：多条线性染色体、可变倍性、启动子与终止子、密码子翻译、基因调控、表观遗传修饰、诱变与 DNA 修复。
- 从单细胞到三维多细胞：三维体素格生长、连续软组织表面、局部细胞信号、黏附分裂、细胞命运分化、体细胞突变与三维肿瘤、内共生与细胞器起源。
- 三种学习模型与混合：赫布可塑性、演化策略、共享评论家的轻量 Actor-Critic，支持拉马克式学习遗传比例、奖励塑形训练与突触权重微调。
- 生态与军备竞赛：物质能量循环、温度光照毒性梯度、捕食寄生、免疫系统、病毒感染与基因整合、水平基因转移、灾难事件与有性生殖减数重组。
- 抽卡与气运：自然变异稀有度加主动基因抽卡，隐藏概率、谱系隐藏气运特质、纯蓝图解锁无卡槽限制、稀有定向货币来自里程碑。
- 自定义规则引擎：可视化节点图与安全 ASCII 公式 DSL，编译为真实 DNA 序列并通过细胞存活测试后主世界可用。
- 真随机与无限平行分支：所有随机来自密码学随机源；回退永不删除旧时间线，完整分支树保存在本机 IndexedDB（压缩存储），云端仅保留每分区最近自动快照与少量手动槽位。
- 特殊分区单向隔离：外部生物码恢复或沙盒魔改的数据上传云端时强制进入独立特殊分区，不回流普通区经济与排行榜。
- 离线生物码：单生物码完全离线可复制；全量账号备份支持纯文本码与 .bio 文件；支持密码零知识加密与格式版本迁移。

## 部署与使用

1. 服务器或本机安装 Docker 与 Docker Compose 插件。
2. 解压本 Release 中的 docker-compose.yml 与 env.example（重命名为 .env 并修改密码与域名）。
3. 在源码仓库根目录执行 docker compose up -d --build，或在项目目录执行 docker compose up -d。
4. 如需 GitHub OAuth 登录，在 GitHub 创建一个 OAuth App，回调地址设置为 https://你的域名/api/auth/github/callback，并把 Client ID 和 Secret 填入 .env。未配置 OAuth 时游客模式仍然完整可玩。
5. 源码用户也可以直接克隆本仓库后执行 docker compose up -d --build。

## 随附文件说明

- starter-organism.bio：可直接导入的单生物离线生物码（无密码）。导入后在本地可以游玩；若上传至云端账号会按规则进入特殊隔离分区。
- gene-library-pack.bio：基因蓝图包生物码，内含十二张代表性蓝图。
- docker-compose.yml：一键启动 Node 服务与 PostgreSQL 编排文件。
- env.example：环境变量模板。

## 容器镜像

多架构镜像 ghcr.io/mushroomserchz-lang/biology:${process.env.GITHUB_REF_NAME ? process.env.GITHUB_REF_NAME.slice(1) : '1.0.0'}（linux/amd64 与 linux/arm64）按仓库所有者配置保持私有。其他使用者推荐克隆仓库自行 build。
`;

fs.writeFileSync(path.join(outDir, 'NOTES.md'), notes, 'utf8');
console.log(`Generated release assets in ${outDir}`);
