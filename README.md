# Biology 生命演化沙盒

一个以真实分层基因为底层、支持从单细胞一路推演到三维多细胞生命的开源深度沙盒。包含基因抽卡与谱系气运、真随机与无限平行分支回退、可学习的超小型神经模型、三维体素形态发生与二维基因编辑、离线生物码与跨设备恢复、普通分区与特殊魔改分区单向隔离，以及 Node.js 后端和 Docker 一键部署。

当前版本：`1.0.0`（首个正式 Release 即为 v1.0.0）。开源许可证：MIT。

## 一、核心特性

### 1. 基因与演化底层

- 开局只有单细胞祖先：六个原生单细胞预设（古菌极端环境型、快繁细菌型、通用真核型、光合蓝菌型、捕食原生生物型、松散群体型），每个拥有 2 到 6 条线性染色体，单套同源序列总长 6000 到 18000 个碱基对。
- 基因双层一致性：基因功能由编码区三密码子微指令（18 位打包：6 位操作码、6 位目标通道、6 位量化数值）和启动子强度、触发环境共同决定。修改卡片等价于重写序列；在碱基编辑器里改一个碱基，会重新扫描启动子、翻译蛋白并即时重算 64 个生理与行为通道。
- 真实遗传机制：启动子 TATA 基序、三联密码子翻译与蛋白理化性质、表观遗传甲基化与组蛋白激活衰减、突变来源（复制错误、紫外线、辐射、化学诱变、病毒整合）与 DNA 修复演化、沉默突变与框移致死分布、减数分裂同源重组和独立分配、多条染色体与可变倍性、染色体错配与生殖隔离。
- 宏观滑块与真实编辑器并存：体型、代谢、分裂、防御等滑块并不是改数值缓存，而是直接在 DNA 上定位相关位点做碱基替换并附带多效性副作用。碱基编辑器可以直接增删改 `ATCG` 序列。基因卡注入采用包装表达盒追加到染色体末端。

### 2. 从单细胞到三维多细胞

- 三维体素格形态发生：每个细胞的 `(ix, iy, iz)` 占据真实三维体素位置。分裂时根据黏附、细胞外基质和能量决定是否保留在同一个生物体内；细胞类型由局部位置、邻居侧抑制信号与基因表达共同决定，并自动聚合成神经、感光、肌肉、消化、生殖等器官簇。
- 二维编辑加三维预览：界面提供三维软组织外观实时三维视图、三维模型演化、二维切片视图、横切蓝图与基因序列面板。生物在二维主世界中游动，推力与转向由鞭毛、纤毛、肌肉表达、体型表面积和体积阻力计算，外形改变会真实改变游动方式。
- 体细胞与胚系分离、三维肿瘤与免疫：体细胞突变在局部细胞内积累，抑癌失效与异常分裂可形成真实扩张的肿瘤组织，与宿主免疫、凋亡和能量掠夺竞争。
- 内共生、病毒与水平基因转移：吞噬的光合或供能微生物可成为叶绿体或线粒体共生体；病毒会感染、进化并可能把外源序列整合进宿主基因组；相邻高感受态细胞之间可以发生基因盒转移。

### 3. 超小模型学习与繁殖

- 三种学习内核可切换或混合：
  - 赫布可塑性：基于局部相关性和资格迹的突触权重更新。
  - 演化策略：权重变异在繁殖时遗传筛选。
  - 轻量 Actor-Critic：TD 误差价值评估与策略梯度，同种共享价值评估网络以减少开销。
- 拉马克式遗传比例可调：从只传基因（0）到连同训练好的神经权重一起遗传，可混合先天结构与后天经验。
- 神经面板可查看实时放电连接图，支持手动微调指定突触权重、给予正负奖励塑形特训，以及在环境中布置食物或灾害间接训练。
- 繁殖与育种：自然求偶行为受大脑交配驱动控制；支持人工配对、配子库冷冻、精卵跨时空组合、体外胚胎培养箱、一键克隆，以及物种层面的基因距离加生殖隔离判定、系统发育树与自动生命图鉴里程碑。

### 4. 抽卡与动态气运

- 自然变异走真实偏中性或有害的分布，靠大种群与世代快进筛选极少数跃迁。
- 主动抽卡支持普通卡池与多类定向卡池，采用隐藏概率与每支谱系独有的隐藏幸运特质。幸运特质可遗传也会突变，界面只给气运征兆提示，从不展示精确概率或数值。
- 抽中一次即永久解锁基因蓝图，无卡槽或重复卡库存限制；真正的代价是注入合成费用以及基因在生物体内表达的能耗、冲突和适应压力。
- 稀有定向货币只来自高稀有度演化里程碑、灾变幸存等特殊成就，不售卖、无充值、无真钱。

### 5. 真随机、存档与回退

- 运行时代码全面禁用 `Math.random`，随机事件统一使用 Web Crypto / Node Crypto 密码学随机源。CI 静态检查强制执行这一规则。
- 本机 IndexedDB 使用压缩编码保存无限分支树。回退到任意历史快照时，原时间线保留在树上，新历史从旧节点分叉生长。可重命名式标签存档、置顶保护、跨分支跳转。
- 云端只保留最近若干步自动快照（默认 5 步）和少量手动槽位（默认 3 个）以及手动置顶保护档，避免服务器无限膨胀。换电脑时可直接拉取这 5 步加置顶存档，更早的本地历史通过导出文件或全量包迁移。
- 生物码格式带魔数、格式版本号、压缩长度和截断 SHA-256 校验，格式版本升级支持迁移钩子。

### 6. 普通区与特殊魔改区单向隔离

- 普通玩法包括游戏内正常抽卡、基因碱基编辑、宏观滑块、表观调控和通过细胞兼容性验证后定型的自定义基因卡。
- 外部导入的生物码或备份文件恢复的内容、以及使用沙盒物理作弊工具的数据，会被打上来源标记。上传同步到云端时，服务端强制将其归类到 `special` 分区。
- 特殊分区的数据有独立的云端命名空间和槽位清理范围，绝不删除或覆盖普通分区；严格单向隔离，不能回流进普通排行榜、普通市场交易。特殊分区的世界只作为个人自由沙盒使用。
- 导入预览在合并或覆盖前展示摘要，覆盖前会自动留一份安全快照以便后悔。

### 7. 自定义基因与规则 DSL

- 使用可视化节点图（常数、信号、数学、比较、逻辑、条件、记忆反馈、输出节点）或安全 ASCII 公式表达式编写规则。
- 公式解析器是纯递归下降解析，不执行 `eval` 或任意脚本，限制长度、嵌套和字符集；节点图限制节点数与连接数并拒绝非记忆反馈回路。
- 定型流程把规则图编译成 DNA 编码序列，再通过虚拟细胞存活与稳态测试（ATP 供需、渗透压膜负载、蛋白折叠、毒性压力）验证后才能在普通世界注入。纯沙盒模式可随时执行自定义物理规则，但会被标记进入特殊分区。

## 二、技术架构

全栈 TypeScript 单仓（pnpm workspace）：

```text
packages/shared      共享类型、密码学生物码编解码、规则 DSL、随机源、API 契约
packages/genetics    染色体、基因表达、突变修复、减数重组、卡片编解码、自定义编译
packages/sim         生态与三维形态发生、神经学习、繁殖、病毒共生、物种谱系与 LOD 引擎
apps/server          Fastify 5 + Drizzle ORM + PostgreSQL + GitHub OAuth + 云存档与交易服务
apps/web             React 19 + Three.js + Zustand + Web Worker + IndexedDB 可停靠工作台
scripts              符号与随机源静态审计、Release 资产构建脚本
```

规模策略：核心关注区运行最多上千个完整基因与神经模型个体，其余数万生命通过 `BackgroundPool` 聚合池与细节层之间的升降级完成高效演化，兼顾场面与计算预算。

## 三、本地开发

### 1. 环境要求

- Node.js 22 或更高（已在 Node 24 验证）。
- pnpm 10.5.2（可用 `corepack enable` 激活）。
- 本地开发推荐有 Docker，用于启动 PostgreSQL；没有 Docker 也可使用任意远程 PostgreSQL 连接串。

### 2. 安装与启动

```bash
corepack enable
corepack prepare pnpm@10.5.2 --activate
pnpm install
cp .env.example .env
```

修改本地 `.env` 中的 `DATABASE_URL` 与 `APP_ORIGIN` 设置（开发前端默认端口为 5173，开发时建议把 `APP_ORIGIN` 设为 `http://localhost:5173`）。启动 PostgreSQL 后执行：

```bash
# 方式一：只启动数据库容器（需要本地有 Docker）
docker compose up -d db

# 启动后端 API（默认 3000 端口）和前端 Vite 开发服务器（5173 端口，自动代理 /api）
pnpm dev
```

后端启动时会自动执行数据库迁移（幂等）。不配置 `GITHUB_CLIENT_ID` 与 `GITHUB_CLIENT_SECRET` 时，所有游客功能、本地存档、分支回退、本地生物码导入导出均可完整使用，只有登录与云端同步按钮会提示未配置 OAuth。

### 3. 常用校验命令

```bash
# 静态禁令检查（零 emoji 与装饰符号、运行时代码禁用 Math.random）
pnpm run check:symbols

# 全仓 TypeScript 类型检查
pnpm run typecheck

# 单元测试与 PGlite 真实 SQL 集成测试
pnpm run test

# 千级精细个体与万级背景生命性能基准
pnpm run bench

# 构建生产后端包与前端包
pnpm run build

# 端到端浏览器测试（默认自动启动 vite preview）
pnpm run test:e2e
```

## 四、Docker 一键部署

### 1. 源码构建启动（任何人可用，也是公开仓库的推荐方式）

```bash
git clone https://github.com/mushroomserchz-lang/Biology.git
cd Biology
cp .env.example .env
```

编辑 `.env`：

- 修改 `POSTGRES_PASSWORD` 为强密码。
- 将 `APP_ORIGIN` 设为外部可访问的站点根地址，例如 `https://bio.example.com`。GitHub OAuth 回调地址固定为 `${APP_ORIGIN}/api/auth/github/callback`。
- 设置长度至少 32 字符的 `SESSION_SECRET`。

启动：

```bash
docker compose up -d --build
```

默认映射到宿主机的 `8080` 端口（可通过 `APP_PORT` 修改）。PostgreSQL 数据保存在命名卷 `biology_pgdata` 中。升级版本时执行 `git pull` 后再运行 `docker compose up -d --build`，迁移会自动按版本增量执行。

停止服务：

```bash
docker compose down
```

如需连同数据库数据卷一起清除（不可恢复，操作前请先导出生物码或备份卷）：

```bash
docker compose down -v
```

### 2. GitHub OAuth App 配置

1. 打开 GitHub `Settings -> Developer settings -> OAuth Apps -> New OAuth App`。
2. `Application name` 可填 `Biology Lab`。
3. `Homepage URL` 填你的 `APP_ORIGIN`。
4. `Authorization callback URL` 必须精确等于 `${APP_ORIGIN}/api/auth/github/callback`。
5. 创建后把 `Client ID` 填入 `.env` 的 `GITHUB_CLIENT_ID`，点击 `Generate a new client secret` 后填入 `GITHUB_CLIENT_SECRET`。
6. 重启容器：`docker compose up -d`。回调页面顶部未配置时不影响游客游玩。

### 3. 私有 GHCR 镜像拉取（仅仓库所有者）

镜像保持私有，只有仓库所有者或被授权账号能拉取。先登录 GitHub 容器镜像服务（个人访问令牌需包含 `read:packages` 权限）：

```bash
docker login ghcr.io
docker pull ghcr.io/mushroomserchz-lang/biology:1.0.0
```

运行该镜像时仍需按下一节提供 PostgreSQL 连接与 `DATABASE_URL` 环境变量。非授权用户请使用源码执行 `docker compose up -d --build`。

## 五、版本与发布流程

仓库 `main` 分支开启保护：必须通过 CI（`verify` 与 `docker-smoke`），包括类型检查、单元测试、性能基准、GitHub OAuth 与数据库集成测试、生产 Docker 构建冒烟和符号审计，且禁止管理员绕过规则。

发版流程：

1. 从功能分支发起 Pull Request 到 `main`，等待 CI 全部绿灯后合并（Squash 合并）。
2. 在合并后的 `main` 提交上创建并推送版本标签，例如 `v1.0.0`。
3. `release.yml` 自动执行：完整 CI 复验、构建 `linux/amd64` 与 `linux/arm64` 双架构镜像推送到 GHCR、生成随附 `.bio` 示例文件与 compose 文件、创建带详细说明的 GitHub Release。

生物码向前兼容承诺：v1.0.0 及之后的 v1.x 版本导出的合法旧格式生物码，后续版本读取器会通过 `migrate` 迁移函数自动升级读取，不会直接废弃老玩家的生命档案。

## 六、English Quickstart

Biology is an open-source evolutionary sandbox written in TypeScript on Node.js, React and Three.js.

Requirements: Node.js 22+, pnpm 10.5.2, and Docker (optional but recommended for PostgreSQL).

Run locally without Docker for the database by pointing `DATABASE_URL` to any PostgreSQL instance, then:

```bash
pnpm install
cp .env.example .env
docker compose up -d db
pnpm dev
```

Frontend runs on port 5173 and proxies `/api` to port 3000. Guest play works fully offline from cloud services when GitHub OAuth variables are absent.

One-command Docker deployment:

```bash
cp .env.example .env
docker compose up -d --build
```

Open `http://localhost:8080`. To enable GitHub sign-in, register a GitHub OAuth App with callback URL `APP_ORIGIN/api/auth/github/callback` and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `.env`.

Bio codes are compressed CBOR payloads with SHA-256 integrity and version headers, optionally encrypted with PBKDF2-SHA256 plus AES-256-GCM (zero-knowledge password encryption). Single-organism codes are fully offline. Full backups never carry cloud wallet balances. Worlds restored from external codes or modified via raw sandbox cheats are forced into a strictly isolated `special` partition on cloud upload, never merging back into normal economy or leaderboards.
