# CodeGrill 个人求职者体验与质感整改方案（Polish Plan）

> **文档定位**：以 **C 端开发者工具（Cursor / Linear / Vercel / Raycast 质感）** 为唯一标杆，面向**单个开发者 / 校招与社招求职者**的开箱即用体验，对当前 `v3.1` 代码库进行全面去噪、质感重铸与断点打通。
> **关联文档**：[`AGENTS.md`](../AGENTS.md) · [`CLAUDE.md`](../CLAUDE.md) · [`ROADMAP.md`](../ROADMAP.md) · [`PROJECT_PLAN.md`](../PROJECT_PLAN.md)
> **严格范围边界**：聚焦个人自用与个人求职演练闭环。**明确不做**多租户、企业 SSO、RBAC、HR 对比看板、ATS 集成、防作弊监控、付费墙或 K8s / 服务端多语言判题容器。

> [!IMPORTANT]
> **施工硬性约束（执行 P0 / P1 前已锁定）**：
> 1. **Web Font 最小化与离线安全**：仅加载英文字体与等宽字体（优先使用 `geist` npm 包本地字体 `geist/font/sans` + `geist/font/mono`，或 `next/font/google` 的 `Inter` + `JetBrains Mono`；中文严格走系统字体栈，避免 Docker 构建断网失败或中文字体包体积过大）。
> 2. **Shiki 严格按需注册**：强制使用 `shiki/core` + `createJavaScriptRegexEngine()`，仅按需动态注册项目支持的 6 种语言（`typescript`、`javascript`、`python`、`go`、`java`、`rust`）与单套深色主题（`github-dark-default`），严禁引入全量 `shiki` 入口或 Oniguruma WASM，防止客户端包体膨胀。
> 3. **真流式两段式协议**：P0 的真流式改造优先采用“纯文本问题 + 独占行分隔符 + 元数据 JSON”的两段式流式协议，不依赖 LLM 保证 JSON 键序，彻底避免字符串反转义与乱序翻车。
> 4. **PAT 日志零泄露与官方创建引导**：P1 的私有仓库 PAT 方案必须确保 `apps/api/src/modules/observability/request-logging.interceptor.ts` 与所有错误日志绝不记录 Token（包括 `x-github-token` / `Authorization`），并在前端提供直达 GitHub Fine-grained PAT 创建页（`https://github.com/settings/personal-access-tokens/new`）的操作引导。

---

## 一、 体验红线清单（当前最劝退个人用户的 Top 6 痛点）

基于对 `apps/web`、`apps/api` 与 `packages/shared` 全量源码的逐行审计，以下 6 类问题直接导致“廉价模板感”或真实使用中断，必须优先清零：

| 序号 | 红线痛点 | 仓库真实位置（现状证据） | 对个人求职者的直接伤害 | 归属阶段 |
|---|---|---|---|---|
| **R1** | **泛滥的“AI 黑绿霓虹模板风”+ 字体缺失** | `apps/web/src/app/globals.css`（L13-31 顶部绿光晕 + 24px 点阵 + SVG `feTurbulence` 噪点蒙层；L58-95 `1.75rem` 双层大圆角 `.double-bezel` + 460px 绿色聚光灯）；`apps/web/src/components/SpotlightShell.tsx`（`mousemove` 频繁触发 `getBoundingClientRect`）；`apps/web/src/components/TopNav.tsx`（L102-105 顶栏挂 `≤ 200MB` 绿点标签）；`apps/web/src/app/page.tsx`（L302-305 `v3.1` 版本徽章 + 6 项表单与右侧两块说明卡平铺）；`apps/web/tailwind.config.ts` 声明了 `Plus Jakarta Sans` / `JetBrains Mono` 但 `apps/web/src/app/layout.tsx` **从未加载任何 Web Font** | 第一眼像 AI 生成的通用黑绿 Landing Page 而非专业开发者工具；未装本地字体的机器直接回退微软雅黑/Consolas，视觉粗糙且首屏表单压迫感强 | **P0** |
| **R2** | **处处暴露内部工程术语与本地开发命令** | `apps/web/src/app/page.tsx`（L237/L282 报错 `请先运行 pnpm dev:api 启动后端服务后重试`；L550/L622 展示 `Repo Map xxx / 4000 tokens`；L109-114 进度文案写 `拉取 Git Trees / Import Graph / AST 骨架`；L724 露出 `Repo Map 原文预览`）；`apps/web/src/app/history/page.tsx`（L45 `请先启动后端服务`）；`apps/web/src/app/sessions/[id]/page.tsx`（L43）；`apps/web/src/components/InterviewWorkspace.tsx`（L474 顶栏挂 `模式：真模型`）；`apps/api/src/modules/repo-analyzer/github-client.service.ts`（L85/L148 `v1.0 仅支持...`、L97 `请配置服务端 GITHUB_TOKEN`） | C 端用户看到 `pnpm dev:api`、`Repo Map tokens`、`配置服务端 GITHUB_TOKEN` 会瞬间出戏，觉得这是一个半成品 Demo 而非线上产品 | **P0** |
| **R3** | **三大核心交互件“手搓感”极重** | ① `apps/web/src/components/CodeEvidencePanel.tsx`（L26-120 用 50 词混合 Set + 单行正则着色，多行注释/转义引号/泛型/装饰器/Rust 生命周期全失效）；<br>② `apps/web/src/components/CodeChallengePanel.tsx`（L270-292）与 `InterviewWorkspace.tsx`（L969-988）用原生 `<textarea>` 写代码，无行号/高亮/括号匹配/自动缩进，且拦截 `Tab` 覆写 state 直接**破坏浏览器 `Ctrl+Z` 撤销栈**；<br>③ `apps/api/src/modules/interview/interview.controller.ts`（L67-73, L231-249）与 `llm-client.service.ts`（L112-161）未开 LLM `stream: true`，等 8~20 秒生成完整轮次后用 `splitIntoChunks(..., 10)` 1ms 内吐完的“假流式” | 看代码不像 IDE、写代码像记事本、等追问干盯转圈 15 秒后整段字闪现，三个最高频接触点全部失分 | **P0** |
| **R4** | **私有仓库一刀切拒之门外 & 非 JS 仓库强考 JS 题** | `apps/api/src/modules/repo-analyzer/github-client.service.ts`（L82-88, L145-151）遇私有仓直接 404/403 拦截；`apps/api/src/modules/interview/challenge-bank.ts`（全文件仅 4 道纯 JS 题）与 `apps/web/src/components/CodeChallengePanel.tsx`（L141 无论什么语言仓库都让写独立 JS 函数在浏览器跑） | 求职者简历上的主力项目、毕设或业务练习仓大多为 Private；Go / Python / Rust / Java 后端求职者点开实战面板突然被要求写 JS `lruSimulate`，割裂感极强 | **P1** |
| **R5** | **静默永久降级丢历史 & 刷新即丢解析进度** | `apps/api/src/modules/interview/session-store.service.ts`（L44, L105, L135, L163, L192）Prisma **任意报错一次就将 `prismaAvailable = false` 永久锁死**，不打日志、永不重连恢复，后续会话全落内存、重启蒸发；`apps/api/src/modules/interview/interview-job.service.ts`（L20, L49-67）与 `page.tsx`（L187-233）不持久化 `jobId`，解析一半刷新页面进度彻底丢失；`InterviewWorkspace.tsx`（L215-236）仅把自由作答存 `sessionStorage`，结构化三段式与代码补丁刷新即清空 | 求职者辛苦答完 6 轮的诊断与历史记录可能因一次数据库瞬时抖动静默丢失；切标签页或刷新丢失输入草稿与解析任务，信任直接清零 | **P0 / P1** |
| **R6** | **语音功能“自我拦截”、提示太水、PDF 打印黑底且窄屏拥挤** | ① **致命暗坑**：`apps/web/next.config.ts`（L17）与 `apps/api/src/main.ts`（L36）均设置了 `Permissions-Policy: microphone=()`，浏览器直接封杀麦克风，而 `InterviewWorkspace.tsx`（L203-206）的 `onerror` 静默吞错且无 interim 实时预览，导致“语音口述”点了毫无反应；<br>② `InterviewWorkspace.tsx`（L844-859）提示仅有 1 层千篇一律的通用模板；<br>③ `globals.css`（L106-131）`@media print` 未切浅色，导出 PDF 全页黑底且丢失折叠的五维详情与复盘；<br>④ `InterviewWorkspace.tsx` 顶部堆叠双状态条 + 写死 `max-h-[560px]`（L613）；`DiagnosticReportView.tsx` 顶栏塞 6 个按钮（L348-417），STAR 最终成句藏在 `<details>` 折叠里（L645） | 按钮显得像坏的；卡壳时提示帮不上忙；导出 PDF 没法发导师或打印留档；13 寸本与手机窄屏阅读区局促 | **P0 / P1** |

---

## 二、 新视觉规范与页面改造草图

### 2.1 设计原则：Quiet Precision（安静的精密仪器）

对标 **Linear** 的中性暗色层级、**Vercel** 的锐利 1px 发丝边框与黑白高对比主操作、**Raycast** 的高信噪比键盘流工作台：

1. **零无意义装饰**：彻底移除顶部绿色径向光晕、24px 点阵底纹、`body::before` SVG 噪点、`.double-bezel` 双层嵌套圆角、`.spotlight-shell` 鼠标聚光灯，以及所有无信息增量的版本徽章（`v3.1`）和内部指标（`≤ 200MB`、`Repo Map tokens`、`模式：真模型`）。
2. **中性画布 + 克制强调色**：大面积使用纯中性炭黑/锌灰承载代码与文字；**主 CTA 改为高对比极简白按钮**，告别满屏荧光绿按钮与绿发光阴影；绿色仅回归其本义（测试 PASS / 得分提升 / 证据已校验）。
3. **工具级跟手交互**：全局动效从拖沓的 `500ms–700ms` 统一收紧至 `150ms ease-out`；取消大面积入场位移延迟（`animate-spring-in`），让切页与操作像原生桌面工具般干脆。

### 2.2 色彩 Token、字体与间距体系

在 `apps/web/src/app/globals.css` 定义 CSS Variables，并在 `apps/web/tailwind.config.ts` 映射为语义类：

| Token 类别 | CSS Variable | 暗色界面值（Screen） | 打印浅色值（`@media print`） | 用途说明 |
|---|---|---|---|---|
| **画布层** | `--bg-canvas` | `#0A0A0B` | `#FFFFFF` | 页面底色（纯平，无渐变/点阵） |
| **容器层** | `--bg-surface` | `#111113` | `#FFFFFF` | 主卡片、左右分栏工作区底色 |
| **浮起/输入层** | `--bg-elevated` | `#18181B` | `#F9FAFB` | 输入框、代码块、Tab 槽、下拉菜单 |
| **交互悬停层** | `--bg-hover` | `#222226` | `#F3F4F6` | 列表 Hover、Segmented 选中底 |
| **默认边框** | `--border-subtle` | `rgba(255, 255, 255, 0.08)` | `#E5E7EB` | 1px 发丝分割线与卡片边框 |
| **强调边框** | `--border-strong` | `rgba(255, 255, 255, 0.16)` | `#D1D5DB` | Hover / 输入聚焦边框 |
| **主文字** | `--text-primary` | `#F4F4F5` | `#111827` | 标题、正文、问题文本（对比度 > 15:1） |
| **次文字** | `--text-secondary` | `#A1A1AA` | `#4B5563` | 副标题、标签、说明文案（对比度 > 7:1） |
| **弱文字** | `--text-muted` | `#71717A` | `#6B7280` | 行号、时间戳、快捷键提示 |
| **主操作（Primary）** | `--accent-primary` | `#FAFAFA`（字 `#09090B`） | `#111827` | 唯一主 CTA（开始面试 / 提交回答 / 运行） |
| **焦点与代码引用** | `--accent-focus` | `#60A5FA`（环 `rgba(96,165,250,0.28)`） | `#2563EB` | Focus Ring、符号名、行号引用 `[L42]` |
| **语义 · 通过** | `--status-success` | `#22C55E`（底 `rgba(34,197,94,0.10)`） | `#15803D` | 用例 PASS、正分差、高亮命中条 |
| **语义 · 警示/提示** | `--status-warning` | `#F59E0B`（底 `rgba(245,158,11,0.10)`） | `#B45309` | 阶梯 Hint、连环深挖、中风险盲区 |
| **语义 · 错误/高危** | `--status-danger` | `#EF4444`（底 `rgba(239,68,68,0.10)`） | `#B91C1C` | 校验报错、用例 FAIL、高风险盲区 |

**字体与排版原则**：
- 优先使用 **`geist` 本地字体包**（`geist/font/sans` + `geist/font/mono`，底层走 `next/font/local`），仅加载英文字体与等宽字体，**零构建期外网依赖**，避免 Docker 构建断网失败；中文严格走系统字体栈（`"PingFang SC"` → `"Hiragino Sans GB"` → `"Microsoft YaHei UI"` → `"Segoe UI"` → `system-ui` → `sans-serif`），避免中文字体体积过大。
- **字号阶梯**：页面主标题 `28px–36px / tracking-tight`；区块标题 `15px–16px / font-medium`；对话与正文 `14px / leading-relaxed (1.65)`；代码与编辑器 `12.5px–13px / leading-[1.6]`；元数据/快捷键 `11px–12px / font-mono`。
- **数字对齐**：所有分数、轮次、行号、耗时、计时器强制 `tabular-nums`。
- **统一圆角与间距**：主容器 `rounded-xl (12px)`、按钮与输入框 `rounded-lg (8px)`、内联徽章 `rounded-md (6px)`（告别 5 种圆角混用）；标准间距遵循 `4px` 栅格（卡片内边距统一 `20px` / `24px`，区块间距 `16px` / `24px`）。

### 2.3 核心页面瘦身与改造草图

#### ① 顶栏与首页 `/`（瘦身重排：首屏 1 秒看懂 + 一键体验）

**瘦身项**：
- 顶栏从“悬浮圆角胶囊 + `≤ 200MB` 绿点”改为**全宽 56px 贴顶通栏**（`border-b border-white/[0.08] bg-[#0A0A0B]/85 backdrop-blur-md`），左品牌 + 中/右 3 个纯净导航项（`开始面试` / `示例报告` / `历史记录`）。
- 首页砍掉 `v3.1` 徽章、砍掉占去 5/12 宽度的右侧“四阶段核心管线”和“安全边界承诺”两张大卡片（收束为页脚 1 行克制说明），改为**居中聚焦单栏 Command-Panel（`max-w-2xl`）**。
- 减少表单压迫感：“重点考察方向”与“私有仓库令牌”默认折叠为 1 行轻量展开入口；提供 **JD 角色预设一键填充** 与 **4 个示例仓库“一键填入 / 一键开面”**，降低首次上手门槛。

```text
+-----------------------------------------------------------------------------+
| [>_] CodeGrill                       开始面试    示例报告    历史记录       |  h-14 全宽极简顶栏
+-----------------------------------------------------------------------------+

                      针对你的真实代码，来一场硬核模拟面试
            粘贴 GitHub 仓库与目标 JD，逐行定位实现细节，输出盲区诊断与 STAR 改写

        +-----------------------------------------------------------------+
        | GitHub 仓库链接                             [ + 私有仓库令牌 ]  |  (P1 折叠接入)
        | [ https://github.com/owner/repo 或子目录路径                  ] |
        |                                                                 |
        | 目标岗位 JD                   [ 前端架构 ] [ 后端并发 ] [ 全栈 ] |  一键填默认 JD
        | +-------------------------------------------------------------+ |
        | | 粘贴岗位职责与要求（或点右上角套用常见岗位模板）…           | |
        | +-------------------------------------------------------------+ |
        |                                                                 |
        | 方向 [ 前端 | 后端 | 全栈 ]   轮数 [ 4 | 6 | 8 ]  风格 [ 常规▾ ] |  单行紧凑配置条
        | + 指定我重点负责的模块（选填）                                  |  默认折叠减压
        |                                                                 |
        | [          ▶ 开始 6 轮模拟面试 (白底黑字主 CTA)        ] [预览] |
        +-----------------------------------------------------------------+

        没有现成仓库？点下方示例直接体验：
        [ ● vercel/swr · TS ] [ ● pallets/flask · Py ] [ ● gin · Go ] [ ● anyhow · Rust ]

                   纯静态只读解析 · 严禁执行仓库代码 · 源码与提示词隔离
```

#### ② 面试工作台 `/sessions/[id]`（满视口 IDE 双栏，消灭固定高度截断）

**瘦身项**：
- 将 `InterviewWorkspace.tsx` 顶部两层厚重状态卡片（`L447-548`）合并为**单行 48px 紧凑工作栏**：`owner/repo` · `2/6 轮 · 边界与容错` · `均分 78` ｜ 右侧 `提前交卷` / `新建`。移除正常态 `模式：真模型` 徽章和“连击 / 实战通过”游戏化药丸。
- 桌面端改为 **满视口自适应分栏（`lg:h-[calc(100dvh-3.5rem)]`）**，左右独立滚动，彻底废除写死的 `max-h-[560px]`。
- 窄屏（`< 1024px`）采用吸顶 Tab（`面试` / `代码证据` / `实战`），点击对话中的代码引用 Chip 自动跳转代码 Tab 并高亮对应行。

```text
+-----------------------------------------------------------------------------+
| ← 历史  vercel/swr@8148ef0  [●●○○○○ 2/6 边界与容错]  均分 82   [提前交卷] [↺] |  单行 48px 工作栏
+--------------------------------------+--------------------------------------+
|  [面试官 · 第 2 轮]  use-swr.ts:L182 | [ 代码证据 ]  [ 代码实战 · 沙箱/Review ] |
|  如果组件在请求返回前卸载，          |--------------------------------------|
|  useSWRHandler 如何避免回写脏状态？  | src/index/use-swr.ts · useSWRHandler |
|                                      | [挖空自测] [改写补丁] [展开] [GitHub↗]|
|    ┌──────────────────────────────┐  |--------------------------------------|
|    │ 你的回答：通过 unmountRef... │  | 180 │  const start = async () => {   |
|    └──────────────────────────────┘  | 181 │    if (unmountRef.current)     |
|    ▸ 即时复盘 · 84/100 · 切入下题    |▌182 │      return;                   |  Shiki 真实着色
|                                      |▌183 │    const req = fetcher(key);   |  + 悬浮行号引用
|  [面试官 · 第 3 轮 · 流式输出中 ▋]   |▌184 │    ...                         |
|  接下来我们看并发去重逻辑…           | 185 │  }                           |
|--------------------------------------|                                      |
| [ 自由作答 | 三段式 ]  ✓代码 ✓边界   |  (切到实战 Tab 时切换为 CodeMirror 6 |
| +----------------------------------+ |   编辑器 + 用例运行 / AI 逐行 Review) |
| | 输入思路，支持点右侧行号引用…    | |                                      |
| +----------------------------------+ |                                      |
| [补丁] [提示 0/3] [🎤口述] [跳过] [发送 ⌘↵] |                                |
+--------------------------------------+--------------------------------------+
```

#### ③ 诊断报告页 `/sessions/[id]` · `/demo` · `/share/[id]`（高转化导出 + 浅色打印排版）

**瘦身项**：
- 报告头操作栏从 6 个平铺按钮收敛为 **1 主 + 2 次 + 1 更多**：主按钮 `导出 PDF / 打印`（或 `一键复制简历 STAR`），次级按钮 `下载 .md`、`复制分享链接`（私有库自动置灰并说明原因），`开始新一轮` 移至次级文字按钮。
- STAR 改写卡片反客为主：**直接展示可粘贴的最终简历成句**，高亮标出 `[填入实际指标]` 并允许原地点击改写数字；一键支持「复制纯文本（贴简历）」与「复制 Markdown」；S/T/A/R 拆解精简排布在下方。
- 逐轮复盘默认自动展开得分最低 / `depthScore <= 3` 的薄弱轮次，把「重答特训」前置到可视区，不再藏在折叠面板两层之后。

---

## 三、 P0 / P1 分任务清单（1 Task = 1 Atomic Commit）

> **通用 Commit 前门禁（遵循 `AGENTS.md` 第 6 条）**：每个 Task 完成后必须全绿通过 `pnpm typecheck && pnpm lint && pnpm check-secrets && pnpm test`（涉及构建产物或依赖变更时额外执行 `pnpm build`），确认无误后按 Conventional Commits 原子提交。

### 阶段一：P0 — 彻底消除“廉价感”与交互卡顿（预计总计 2.5 ~ 3.5 人日）

#### Task P0-1：视觉规范重铸、字体自托管与全站去噪
- **推荐 Commit**：`refactor(web): establish quiet-precision design tokens and remove neon template chrome`
- **预计耗时**：3 ~ 4 小时
- **涉及文件**：
  - `apps/web/package.json`（新增依赖 `geist`）
  - `apps/web/src/app/globals.css`
  - `apps/web/tailwind.config.ts`
  - `apps/web/src/app/layout.tsx`
  - `apps/web/src/components/TopNav.tsx`
  - `apps/web/src/components/SpotlightShell.tsx`（**删除**）
  - `apps/web/src/app/page.tsx`、`apps/web/src/components/DiagnosticReportView.tsx`（移除 `SpotlightShell` 包裹）
  - `apps/web/src/components/InterviewWorkspace.tsx`、`apps/web/src/app/history/page.tsx`、`apps/web/src/app/sessions/[id]/page.tsx`、`apps/web/src/app/error.tsx`、`apps/web/src/app/not-found.tsx`、`apps/web/src/app/demo/page.tsx`、`apps/web/src/components/SharedReportClient.tsx`
- **改造前痛点**：满屏绿光晕 + 点阵 + 噪点遮罩 + `mousemove` 聚光灯掉帧；顶栏悬浮胶囊挂 `≤ 200MB`；英文/等宽 Web Font 缺失导致回退系统字体；圆角与动效时长不统一。
- **具体改动方案**：
  1. 在 `globals.css` 写入第二章定义的语义 CSS Variables，删除 `body` 径向光晕与点阵、`body::before` 噪点、`.double-bezel-*`、`.spotlight-shell*`；将 `.surface-card` 收敛为 `bg-[var(--bg-surface)] border border-[var(--border-subtle)]`（零夸张外投影）。
  2. 在 `apps/web/package.json` 安装 `geist`，在 `layout.tsx` 引入 `GeistSans`（`geist/font/sans`）与 `GeistMono`（`geist/font/mono`）并挂载 `--font-geist-sans` / `--font-geist-mono` 到 `<html>`；中文严格走系统字体栈，同步更新 `tailwind.config.ts` 的 `fontFamily` 与语义颜色 Token。
  3. 重写 `TopNav.tsx` 为 `h-14` 全宽贴顶单栏，移除 `≤ 200MB` 状态块与绿色激活胶囊，改用低调高对比高亮态；删除 `SpotlightShell.tsx`。
  4. 统一全局主按钮为高对比白底黑字（`bg-zinc-100 text-zinc-950 hover:bg-white`），过渡时长收紧为 `duration-150`。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/web build && pnpm verify`
  - 验收：首页 / 工作台 / 报告页 / 历史页无任何绿光晕、点阵、噪点与鼠标聚光灯；DevTools Computed Font 正确命中 `Geist` 与 `Geist Mono`（中文回退系统字体栈）；顶栏无 `≤ 200MB` 字样。

---

#### Task P0-2：首页信息架构瘦身与内部术语/开发报错全面清洗
- **推荐 Commit**：`feat(web): streamline home onboarding flow and sanitize user-facing copy`
- **预计耗时**：3 ~ 4 小时
- **涉及文件**：
  - `apps/web/src/app/page.tsx`
  - `apps/web/src/app/history/page.tsx`
  - `apps/web/src/app/sessions/[id]/page.tsx`
  - `apps/web/src/components/InterviewWorkspace.tsx`
  - `apps/web/src/lib/error-messages.ts`（**新增**：统一错误码与网络异常到自然语言+行动引导的映射）
  - `apps/web/src/lib/labels.ts`
  - `apps/api/src/modules/repo-analyzer/repo-analyzer.service.ts`
  - `apps/api/src/modules/repo-analyzer/github-client.service.ts`
  - `apps/web/src/__tests__/error-messages.test.ts`（**新增**）
- **改造前痛点**：首页堆砌 `v3.1` 徽章与两张右侧说明书卡片；静态解析展示 `Repo Map xxx / 4000 tokens`；网络报错提示用户跑 `pnpm dev:api`；GitHub 限流提示“配置服务端 `GITHUB_TOKEN`”；工作台常驻 `模式：真模型`。
- **具体改动方案**：
  1. 重构 `page.tsx` 为居中聚焦 Command-Panel（`max-w-2xl`）：移除 `v3.1` 徽章和右侧两块说明卡片；折叠“重点考察方向”；新增 3 个岗位 JD 快速模板按钮；将 4 个示例仓库卡片移至表单正下方，支持**一键填入**或**直接开始体验**。
  2. 新增 `apps/web/src/lib/error-messages.ts`，收口 `page.tsx`、`history/page.tsx`、`sessions/[id]/page.tsx` 的异常文案：彻底移除 `pnpm dev:api`、`API_BASE_URL` 裸地址与“请先启动后端服务”，统一改为“服务暂时不可达，请检查网络后点击重试”并配显式「重试」按钮。
  3. 清理 `page.tsx` 中 `Repo Map xxx / 4000 tokens` 和 `Repo Map 原文预览`，仅静态解析模式聚焦展示“识别到的核心文件与关键函数列表”；将 `STAGE_LABELS` 与 `repo-analyzer.service.ts` 推送文案改为面向求职者的清晰中文步骤。
  4. 清理 `github-client.service.ts` 中的 `v1.0 仅支持...` 和 `配置服务端 GITHUB_TOKEN` 文案；`InterviewWorkspace.tsx` 仅在 `llmMode === 'mock'` 时展示低调提示，移除 `live` 态的 `模式：真模型` 徽章。
- **验证命令与验收标准**：
  - 命令：`pnpm verify && pnpm build`
  - 验收：全局搜索 `pnpm dev:api`、`Repo Map`（用户可见渲染区）、`v3.1`、`GITHUB_TOKEN`（错误文案）均 0 命中；断网或停掉后端时首页与历史页均展示友好文案与可点击的「重试」按钮。

---

#### Task P0-3：用 Shiki 替换 `CodeEvidencePanel` 手搓正则高亮
- **推荐 Commit**：`feat(web): replace regex syntax highlighter with Shiki in CodeEvidencePanel`
- **预计耗时**：3 ~ 4 小时
- **涉及文件**：
  - `apps/web/package.json`（新增依赖 `shiki`）
  - `apps/web/src/lib/shiki-highlighter.ts`（**新增**：基于 `shiki/core` + `shiki/engine/javascript` 的单例按需高亮器）
  - `apps/web/src/components/CodeEvidencePanel.tsx`
  - `apps/web/src/__tests__/shiki-highlighter.test.ts`（**新增**）
- **改造前痛点**：`CodeEvidencePanel.tsx` L26-120 的手写正则高亮在多行注释、泛型、装饰器、Rust 生命周期、模板字符串中大面积错色。
- **具体改动方案**：
  1. 封装 `shiki-highlighter.ts`：强制采用 **`shiki/core` + `createJavaScriptRegexEngine()`**（纯 JS 引擎，无需加载 Oniguruma WASM，零静态资源路径问题，严禁引入全量 `shiki` 入口）；按语言动态 `import()` 仅注册项目支持的 6 种语言（`typescript`、`javascript`、`python`、`go`、`java`、`rust`）与单套克制深色主题（`github-dark-default`），防止客户端包体膨胀。
  2. 对外暴露 `tokenizeCodeLines(code, language)`，内部使用 Shiki `codeToTokens` 返回结构化 token 行数组，并按 `${language}:${hash}` 做轻量内存缓存（上限 50 份，避免切轮次重复计算）。
  3. 在 `CodeEvidencePanel.tsx` 中删除 `KEYWORD_SET` 与 `renderHighlightedLine`，以 React 元素渲染 Shiki token（**严禁 `dangerouslySetInnerHTML`**，守住外部仓库不可信源码防 XSS 红线）；完整保留悬浮行号一键引用 `[Lxx]`、区间高亮、挖空自测（Cloze Mode）、展开全文件与 GitHub 行号外链。
  4. 高亮异步加载首帧先以等宽中性灰纯文本渲染，完成后无布局抖动平滑上色。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/web test && pnpm --filter @codegrill/web build && pnpm verify`
  - 验收：TS/JS/Python/Go/Java/Rust 6 种语言均呈现 IDE 级准确语法着色；多行注释与含引号字符串无错色；点击行号引用、挖空自测、展开全文件全部正常；`next build` 产物体积可控且无 WASM 报错。

---

#### Task P0-4：用 CodeMirror 6 替换实战面板与补丁区的原生 `<textarea>`
- **推荐 Commit**：`feat(web): integrate lightweight CodeMirror 6 editor for code challenges and patches`
- **预计耗时**：4 ~ 5 小时
- **涉及文件**：
  - `apps/web/package.json`（新增 `@codemirror/view`、`@codemirror/state`、`@codemirror/commands`、`@codemirror/language`、`@codemirror/autocomplete`、`@codemirror/lang-javascript`、`@codemirror/lang-python`、`@codemirror/lang-go`、`@codemirror/lang-java`、`@codemirror/lang-rust`、`@lezer/highlight`）
  - `apps/web/src/components/CodeEditor.tsx`（**新增**：统一轻量受控编辑器组件，通过 `next/dynamic(..., { ssr: false })` 懒加载）
  - `apps/web/src/components/CodeChallengePanel.tsx`
  - `apps/web/src/components/InterviewWorkspace.tsx`（代码补丁编辑器同步替换为 `CodeEditor`）
- **改造前痛点**：原生 `<textarea>` 无行号、无高亮、无括号自动闭合与匹配、无自动缩进，且自定义 Tab 键破坏 `Ctrl+Z` 撤销历史。
- **具体改动方案**：
  1. 新建 `CodeEditor.tsx`，封装 CodeMirror 6 最小扩展集：`lineNumbers()`、`highlightActiveLine()`、`bracketMatching()`、`closeBrackets()`、`indentOnInput()`、`history()` + `defaultKeymap` + `historyKeymap` + `indentWithTab`、自定义与 `--bg-elevated` 一致的暗色主题，以及按 `language` 动态加载对应 `@codemirror/lang-*`。
  2. 支持 `onSubmitShortcut`（绑定 `Mod-Enter` 快捷键，阻止默认换行并触发运行测试或提交补丁）与 `minHeight` / `maxHeight` 自适应高度。
  3. 替换 `CodeChallengePanel.tsx`（L265-293）与 `InterviewWorkspace.tsx`（L957-990）中的原生 `<textarea>`；代码补丁编辑器自动识别当前被拷打文件语言 `inspectedFile?.language`。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/web build && pnpm verify`
  - 验收：输入 `{` / `(` / `"` 自动闭合；`Enter` 继承上一行缩进；`Tab` / `Shift+Tab` 多行缩进且 `Ctrl+Z` / `Ctrl+Y` 撤销重做正常；`Ctrl/Cmd+Enter` 触发运行测试用例；首页首次加载不引入 CodeMirror chunk。

---

#### Task P0-5：将 `answer-stream` 升级为真正的 LLM Token 级流式输出（两段式流式协议）
- **推荐 Commit**：`feat(api,web): upgrade interview answer-stream to real token-level LLM streaming`
- **预计耗时**：5 ~ 6 小时
- **涉及文件**：
  - `apps/api/src/modules/interview/llm-client.service.ts`（新增 `generateTextStream()` 支持 OpenAI 兼容 SSE `stream: true` + `AbortSignal`）
  - `apps/api/src/modules/interview/prompt-builder.ts`（新增两段式流式出题 Prompt：**纯文本问题 + 独占行分隔符 `<<<CODEGRILL_META>>>` + 元数据 JSON**）
  - `apps/api/src/modules/interview/interview.service.ts`（新增固定尾部滑动窗口分隔符拆分器：分隔符前直接流式推送纯文本 `turn_chunk`，分隔符后静默缓冲末尾 JSON 并在流结束时做证据校验与重试/降级）
  - `apps/api/src/modules/interview/interview.controller.ts`（删除 `splitIntoChunks` 假流式，绑定 `req.on('close')` 取消上游请求）
  - `apps/web/src/components/InterviewWorkspace.tsx`（流式问题气泡带实时光标与智能滚底；收到 `turn_ready` 后原子落定完整轮次与右侧代码高亮）
  - `apps/api/src/modules/interview/__tests__/interview.service.test.ts`（补齐两段式流式拆分、分隔符跨 chunk 截断、元数据缺失/校验失败重试及客户端断开取消单测）
- **改造前痛点**：`LlmClientService` 只做非流式请求，控制器在整轮 10~20 秒全部完成后用 `splitIntoChunks` 1ms 吐完，首字等待极长；客户端中途关页后端仍在白烧 Token；若强依赖 LLM 保持 JSON 键序，极易因乱序或转义解析翻车。
- **具体改动方案**：
  1. 在 `llm-client.service.ts` 新增 `generateTextStream(messages, tier, { onDelta, signal, timeoutMs })`：请求体开启 `stream: true` 与 `stream_options: { include_usage: true }`，不强制 `response_format: { type: 'json_object' }`，逐行解析上游 `data: {...}` 帧中的 `choices[0].delta.content`（兼容 DeepSeek `reasoning_content` 静默跳过或透传思考态提示）并统计最终 `usage.total_tokens`。
  2. 采用**两段式流式协议**（不依赖 JSON 键序，零字符串反转义风险）：Prompt 约束 LLM 按以下结构输出：
     ```text
     <直接面向候选人的纯文本面试问题>
     <<<CODEGRILL_META>>>
     {"intent": "...", "evidence": {"filePath": "...", "symbolName": "...", "startLine": 1, "endLine": 10}}
     ```
  3. 编写轻量无依赖**固定尾部滑动窗口缓冲器**（保留 `DELIMITER.length - 1` 字符长度，防止分隔符半截泄露到前端）：
     - 命中 `<<<CODEGRILL_META>>>` 之前：直接把安全前缀的纯文本增量作为 `{ type: 'turn_chunk', turnIndex, delta }` 实时推送给前端；
     - 命中 `<<<CODEGRILL_META>>>` 之后：停止推送文本增量，静默缓冲末尾 JSON 直到流结束，解析并执行 `InterviewQuestionSchema`、`verifyCodeEvidence`、`verifyQuestionGroundTruth` 与 `narrowEvidenceWindow`；
     - 若元数据缺失、JSON 解析失败或证据校验未通过，立即自动触发第 2 次重试（或安全降级为真实符号候选）并通过最终 `{ type: 'turn_ready', session }` 原子替换最终轮次。
  4. `interview.controller.ts` 彻底删除 `splitIntoChunks`，并将 HTTP `req.on('close')` 透传为 `AbortSignal`。
  5. 若命中 `pregeneration` 已完成的预生成结果，直接推送 `turn_ready` 零延迟切题，不再伪装切片吐字。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm --filter @codegrill/api test && pnpm verify`
  - 验收：离线单测覆盖两段式流式协议（含分隔符跨 chunk 截断、无转义纯文本直出、元数据乱序/缺失/非法 evidence 自动重试或降级）；实测真模型时首字出现延迟（TTFT）从 10~20s 降至评估完成后的 1~2s 内；取消请求后上游 LLM 连接立即中止。

---

#### Task P0-6：工作台满视口分栏、窄屏适配、草稿持久化与骨架屏打磨
- **推荐 Commit**：`feat(web): refine responsive split workspace, persistent drafts, and loading skeletons`
- **预计耗时**：3 ~ 4 小时
- **涉及文件**：
  - `apps/web/src/components/InterviewWorkspace.tsx`
  - `apps/web/src/components/DiagnosticReportView.tsx`
  - `apps/web/src/components/Skeletons.tsx`（**新增**：工作台 / 报告页 / 历史页结构化骨架屏）
  - `apps/web/src/app/sessions/[id]/page.tsx`
  - `apps/web/src/app/history/page.tsx`
  - `apps/web/src/components/SharedReportClient.tsx`
  - `apps/web/src/lib/draft-storage.ts`（**新增**：带 7 天自动清理的 `localStorage` 草稿读写封装）
  - `apps/web/src/__tests__/draft-storage.test.ts`（**新增**）
- **改造前痛点**：工作台顶部双层条占空间、对话区写死 `max-h-[560px]`；窄屏切代码证据操作繁琐；报告页顶部 6 按钮堆叠；结构化三段式与代码补丁刷新丢失；加载全屏单调转圈。
- **具体改动方案**：
  1. 重构 `InterviewWorkspace.tsx` 布局为桌面端全视口自适应分栏（`lg:h-[calc(100dvh-3.5rem)]`），合并双顶部栏为单行 48px 工作栏；对话流自动平滑滚底（用户手动上滑看历史时暂停自动滚动）。
  2. 移动端 / 分屏（375px–1023px）：点击对话气泡内的 `filePath:Lxx-Lyy` 引用按钮自动切至 `代码证据` Tab 并定位目标行，代码区底部提供「返回作答」快捷栏；校验所有代码块横向滚动不撑破视口。
  3. 新增 `draft-storage.ts` 替换 `sessionStorage`：将 `answerMode`、`answer`、`structuredFields`、`codePatch` 统一持久化到 `localStorage`（带 `updatedAt` 并在初始化时自动清理 > 7 天的过期草稿）；提交成功后清除当前轮草稿。
  4. 收敛 `DiagnosticReportView.tsx` 顶部操作按钮层级；用 `Skeletons.tsx` 替换所有全屏 `Loader2` 加载态，并在错误态统一补齐「重试」按钮。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/web test && pnpm verify && pnpm build`
  - 验收：375px（手机）、768px（平板/半屏）与 1440px（桌面）均无横向滚动溢出；在三段式和代码补丁输入内容后关闭标签页重新打开 `/sessions/[id]` 草稿 100% 保留。

---

### 阶段二：P1 — 打通个人求职者最痛的 4 个真实使用断点（预计总计 3 ~ 4 人日）

#### Task P1-1：私有仓库轻量接入（按次传入只读 Fine-grained PAT，用完即焚）
- **推荐 Commit**：`feat(api,web): support private GitHub repos via ephemeral read-only PAT`
- **预计耗时**：4 ~ 5 小时
- **前置范围确认提示（遵循 `AGENTS.md` 第 8 条）**：`PROJECT_PLAN.md` v1.0 Anti-Scope 曾限定“仅公开仓”。开始实施本 Task 前，同步更新 `PROJECT_PLAN.md` 中对“按次只读 PAT（非 OAuth）”边界的修订说明。
- **涉及文件**：
  - `packages/shared/src/schemas/repo-analysis.ts`、`packages/shared/src/schemas/session.ts`（`RepoAnalysisResult` 与 `InterviewSessionState` 增加 `isPrivateRepo?: boolean`）
  - `apps/api/src/modules/repo-analyzer/github-client.service.ts`（所有请求方法增加局部参数 `tokenOverride?: string`，仅当未传个人令牌且仓库私有时拒访；明确区分 `401 令牌无效` 与 `403 缺少 Contents 只读权限`）
  - `apps/api/src/modules/repo-analyzer/repo-analyzer.service.ts`（透传 `tokenOverride`；当 `metadata.isPrivate === true` 时**强制跳过共享 Redis 缓存读写**，严防跨用户缓存穿透泄露）
  - `apps/api/src/modules/repo-analyzer/repo-analyzer.controller.ts`、`apps/api/src/modules/interview/interview.controller.ts`（仅从请求头 `x-github-token` 读取个人令牌，格式校验后仅作为调用栈局部变量透传）
  - `apps/api/src/modules/interview/interview-job.service.ts`、`apps/api/src/modules/interview/interview.service.ts`（解析结束后立即释放令牌引用，**严禁写入 `session`、`stateJson` 或日志**；`getSharedReport` 对 `isPrivateRepo === true` 返回 `403` 禁止公开匿名分享）
  - `apps/api/src/main.ts`（CORS `allowedHeaders` 放行 `x-github-token`）
  - `apps/api/src/modules/observability/request-logging.interceptor.ts`、`apps/api/src/common/global-exception.filter.ts`（显式脱敏守卫与断言：确保请求日志和错误日志绝不记录 `x-github-token`、`Authorization` 或任何匹配 PAT 格式的敏感值）
  - `apps/web/src/app/page.tsx`、`apps/web/src/components/DiagnosticReportView.tsx`
  - `apps/api/src/modules/repo-analyzer/__tests__/repo-analyzer.service.test.ts`（新增私有仓跳过共享缓存、令牌零落盘、日志脱敏、私有仓禁止分享单测）
- **安全边界硬指标**：
  1. **前端零存储**：个人 PAT 仅存在页面 `useState` 内存中，不写 `localStorage` / `sessionStorage` / Cookie，表单采用 `type="password"` + `autoComplete="off"`，提交成功后立即清空内存态。
  2. **后端用完即焚 & 日志零记录**：仅在 `POST /api/interviews/jobs` 触发 `RepoAnalyzerService.analyze()` 期间于函数调用栈局部存活；不挂载到 Service 实例属性，不写入 PostgreSQL / Redis；`request-logging.interceptor.ts` 与 `global-exception.filter.ts` 严禁打印请求头及原始异常对象中的 Token（对疑似 `ghp_` / `github_pat_` 模式强制 `[REDACTED]` 脱敏兜底）。
  3. **零跨用户串话**：私有仓库解析结果不进入共享 Redis 缓存；私有仓库生成的会话自动关闭 `/api/share/:id` 公开只读分享，报告页明确提示“私有仓库报告不支持公开链接，请使用导出 PDF / Markdown 保存”。
  4. **极简 UI 引导**：输入框右上角提供「私有仓库？」折叠面板，内含直达 GitHub Fine-grained PAT 创建页（`https://github.com/settings/personal-access-tokens/new`）的按钮/外链与 3 步勾选提示（`Only select repositories` → `Contents: Read-only` → `Expiration: 7 days`）。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm --filter @codegrill/api test && pnpm verify`
  - 验收：单测验证私有仓不会写入共享 `RepoCacheService`、不出现在 `SessionStore` 持久化载荷中、`/api/share/:id` 返回 403；传入非法格式令牌立即返回 400 明确提示。

---

#### Task P1-2：修复 Prisma 永久降级隐患、补齐解析任务断线恢复与出版级 PDF 导出
- **推荐 Commit**：`fix(api,web): add recoverable DB circuit breaker, job resume, and print-ready PDF layout`
- **预计耗时**：4 ~ 5 小时
- **涉及文件**：
  - `apps/api/src/modules/interview/session-store.service.ts`（移除一错永久锁死 `prismaAvailable = false`，改为带 30s 冷却自恢复的轻量熔断器 + 结构化告警日志 + `deleteByClient()`）
  - `apps/api/src/health/health.controller.ts`（暴露 `storage: { mode, healthy }` 可观测状态）
  - `apps/api/src/modules/interview/interview-job.service.ts`、`apps/api/src/modules/interview/interview.controller.ts`（新增 `GET /api/interviews/jobs/:jobId` 快照接口，Job 状态双写 `RepoCacheService` TTL 15min；新增 `DELETE /api/interviews/:id`）
  - `apps/api/src/modules/interview/__tests__/session-and-job.test.ts`（新增 DB 瞬时异常后自动恢复、Job 状态查询与删除会话单测）
  - `apps/web/src/app/page.tsx`（创建任务后将 `jobId` 写入 URL `/?job=<id>`，刷新页面自动恢复解析进度并续连 SSE / 自动跳转已就绪会话）
  - `apps/web/src/app/history/page.tsx`（支持删除单条记录；当存储处于内存降级时给出温和提示）
  - `apps/web/src/app/globals.css`、`apps/web/src/components/DiagnosticReportView.tsx`（完整 `@media print` 浅色 A4 出版排版 + 自动展开全部五维详情与复盘摘要）
- **改造前痛点**：DB 抖动一次后静默永久切内存丢数据；解析中刷新页面进度清零；打印 PDF 全黑背景且丢失折叠内容。
- **具体改动方案**：
  1. `SessionStoreService`：区分 Prisma 业务错（如 `P2025` 记录不存在，不计故障）与连接/超时错；连续连接失败 ≥ 3 次进入 30s 冷却期降级内存，冷却期满自动恢复尝试写库，所有异常输出结构化 JSON `error` 日志。
  2. `InterviewJobService`：每次阶段推进将 `{ status, stages, sessionId, error }` 写入 `RepoCacheService`（TTL 15 分钟）；新增 `GET /api/interviews/jobs/:jobId` 供刷新/重连恢复；前端 `page.tsx` 收到 `jobId` 后调用 `router.replace('/?job=' + jobId)`，首屏挂载自动检测 `job` 参数恢复进度，任务完成或取消后清理参数。
  3. 出版级 PDF 导出：在 `globals.css` 完善 `@media print`（`@page { size: A4; margin: 14mm; }`，全量切浅色变量，修复 SVG 雷达图深色描边）；在 `DiagnosticReportView.tsx` 中添加 `hidden print:block` 打印专用完整区块，确保导出 PDF 时 5 个维度详评、盲区代码证据、中英 STAR 全部完整呈现、分页自然不截断卡片。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/api test && pnpm verify && pnpm build`
  - 验收：单测模拟 Prisma 连续报错 3 次后恢复正常，第 31 秒成功落库；解析过程中按 F5 刷新页面可无缝恢复当前阶段并自动跳入面试工作台；浏览器点击「导出 PDF / 打印」预览为干净白底 A4 排版，五维详评与 STAR 无缺失。

---

#### Task P1-3：统一 JS/TS 与非 JS（Python/Go/Rust/Java）仓库的代码实战体验
- **推荐 Commit**：`feat(shared,api,web): add native-language code review challenges for non-JS repositories`
- **预计耗时**：5 ~ 6 小时
- **涉及文件**：
  - `packages/shared/src/schemas/challenge.ts`（扩展 `CodeChallengeSchema` 为判别联合：`mode: 'sandbox_js'` ｜ `mode: 'code_review'`；新增 `ReviewChallengeRequestSchema` & `CodeChallengeReviewResultSchema`）
  - `apps/api/src/modules/interview/challenge-bank.ts`（JS/TS 题库从 4 题扩充至 8 题；新增 Python/Go/Rust/Java 基于当前真实代码切片的确定性 Bug 修复/边界加固题模板生成器）
  - `apps/api/src/modules/interview/prompt-builder.ts`（新增 `buildCodeReviewChallengeMessages` 与 `buildChallengeReviewMessages`）
  - `apps/api/src/modules/interview/interview.service.ts`、`apps/api/src/modules/interview/interview.controller.ts`（`generateTurnChallenge` 自动按目标文件语言路由 `sandbox_js` / `code_review`；新增 `POST /api/interviews/:id/turns/:turnIndex/challenge/review`）
  - `apps/web/src/components/CodeChallengePanel.tsx`、`apps/web/src/components/InterviewWorkspace.tsx`
  - `apps/api/src/modules/interview/__tests__/challenge-bank.test.ts`（覆盖多语言路由与 AI Review 降级单测）
- **改造前痛点**：不管用户提交的是 Flask（Python）、Gin（Go）还是 Anyhow（Rust），实战区一律强制考 4 道纯 JS 题并在浏览器运行，后端用户极度割裂。
- **具体改动方案**：
  1. **自动语言路由**：
     - 当目标代码文件属于 `javascript` / `typescript` → 进入 **`sandbox_js` 模式**（沿用零成本 Web Worker 沙箱实测 + 扩充后的 8 题工程题库 + AI 定制题）。
     - 当目标代码文件属于 `python` / `go` / `rust` / `java` / `other` → 自动进入 **`code_review` 模式**（基于当前真实源码切片生成 **Bug 修复 / 异常边界加固 / 并发安全重构** 任务，附 3~4 条明确 `checklist` 验收点）。
  2. **AI 逐行 Review 闭环**：用户在 CodeMirror 6（已切为对应语言语法高亮）修改真实代码后，点击「提交 AI 逐行 Review」，后端调用 `fast` 模型对比原片段与 `checklist` 输出结构化评审（通过状态、总分、逐条 Checklist 达成说明、行级批注 `issue / suggestion / praise`），并支持一键“带入左侧回答”让面试官纳入本轮评分。
  3. **严守零执行红线**：全程不运行任何外部 Python/Go/Rust/Java 代码，零容器运维负担。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm --filter @codegrill/api test && pnpm verify && pnpm build`
  - 验收：打开 `vercel/swr` 实战 Tab 默认展示「浏览器沙箱实测」；打开 `gin-gonic/gin` 或 `pallets/flask` 实战 Tab 自动展示「Go / Python 真实源码改写 · AI 逐行 Review」，编辑器语法高亮准确，提交后返回结构化逐行批注并可带入回答。

---

#### Task P1-4：练习体验深化（阶梯式 Hint + 修复语音自杀 Bug + STAR 原地编辑与弱项重练）
- **推荐 Commit**：`feat(api,web): add 3-level progressive hints, fix voice permissions, and polish STAR & retry UX`
- **预计耗时**：4 ~ 5 小时
- **涉及文件**：
  - `apps/web/next.config.ts`、`apps/api/src/main.ts`（修复 `Permissions-Policy`：`microphone=()` → `microphone=(self)`）
  - `packages/shared/src/schemas/session.ts`（`InterviewTurnRecordSchema` 新增可选 `progressiveHints?: { level1: string; level2: string; level3: string }`）
  - `apps/api/src/modules/interview/prompt-builder.ts`、`apps/api/src/modules/interview/interview.service.ts`、`apps/api/src/modules/interview/interview.controller.ts`（新增按需缓存接口 `POST /api/interviews/:id/turns/:turnIndex/hint`）
  - `apps/web/src/components/InterviewWorkspace.tsx`（3 阶步进 Hint UI；语音口述增加 interim 实时预览、分类错误引导、不支持浏览器温和降级说明）
  - `apps/web/src/components/DiagnosticReportView.tsx`（STAR 成句前置 + `[填入实际指标]` 原地点击编辑 + 纯文本/Markdown 一键复制 + 复制全部；弱项轮次默认展开 + 顶部「优先重练最弱一题」直达 + 重答区可隐藏参考思路自测）
  - `apps/api/src/modules/interview/__tests__/interview.service.test.ts`（补充 `getTurnHints` 缓存与 Mock 降级单测）
- **改造前痛点**：`Permissions-Policy: microphone=()` 导致语音点击无声失败；提示仅 1 层通用模板；STAR 最终简历成句藏在折叠区且复制带 Markdown 符号；弱项重练入口埋得过深。
- **具体改动方案**：
  1. **3 阶梯式提示（Progressive Hints）**：首次点击「需要提示」调用 `POST /api/interviews/:id/turns/:turnIndex/hint`（`fast` 模型按当前真实源码与考察点一次生成 L1/L2/L3 并缓存到该 turn，二次点击 0 延迟 0 Token 消耗；Mock 模式基于真实符号名与风险标签生成针对性 3 阶提示）：
     - `L1 方向点拨`：提示思考切入点，不剧透实现；
     - `L2 关键代码线索`：点出关键分支/变量与潜在风险行；
     - `L3 高分答题骨架`：给出 3~4 步完整表达提纲。
  2. **语音口述彻底修好并平滑降级**：
     - 将 `next.config.ts` L17 与 `apps/api/src/main.ts` L36 改为 `Permissions-Policy: camera=(), microphone=(self), geolocation=()`；
     - `InterviewWorkspace.tsx` 处理 `SpeechRecognition` 的 `interimResults` 实时灰色字幕预览，按 `event.error`（`not-allowed` / `no-speech` / `network`）输出明确中文引导；
     - 不支持 Web Speech API 的浏览器不再凭空消失按钮，而是提供低调提示态，引导使用 Chrome/Edge 或系统听写快捷键（`Win+H` / `macOS 听写`）。
  3. **STAR 简历改写与弱项重练提效**：
     - STAR 卡片默认直出“可直接粘贴的简历成句”，将 `[填入实际指标]` 渲染为可点击原地替换的小胶囊；提供「复制纯文本（贴简历）」「复制 Markdown」与顶部「一键复制全部 STAR」。
     - 报告页默认展开得分最低（或 `depthScore <= 3`）的薄弱轮次，顶部总览区增加「重练最弱一题」锚点按钮；重答特训支持 `Ctrl+Enter` 提交与原分/新分对比高亮。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm verify && pnpm build`
  - 验收：Chrome/Edge 下点击「语音口述」正常弹出麦克风授权并实时显示 interim 字幕；拒绝权限或不支持的浏览器呈现清晰中文提示；点击「需要提示」可按 1→2→3 阶逐步解锁且二次切换不重复发请求；STAR 成句支持原地改写占位指标并一键复制纯文本。

---

### 阶段三：P2 — 真实大厂面试与高频考点引擎（面向个人求职者做到极致）

> **启动前置条件**：等 P0 / P1 按顺序全部验收完成后再逐个施工。本阶段严格延续“面向单个求职者、零 B 端多租户与企业后台负担”的设计底线，目标是让模拟面试体感无限逼近“真实大厂资深面试官一对一深挖”。

#### P2 向后兼容契约总表（零破坏老会话、`/demo` 与 `/share/[id]`）

所有新增 Schema 字段必须在 `@codegrill/shared` 中声明为 `.optional()` 或附带 `.default(...)`，保证历史 PostgreSQL `stateJson`、内存会话、`/demo` 与 `/share/[id]` 无需数据迁移即可正常读取与渲染：

| 所属 Schema（`packages/shared`） | 新增字段 | 默认值 / 可选性 | 兼容行为 |
|---|---|---|---|
| `RepoAnalysisResultSchema` | `techStackFingerprints` | `.optional().default([])` | 旧分析结果视为空数组，不阻塞出题 |
| `CreateInterviewRequestSchema` / `InterviewSessionStateSchema` | `companyStyle` | `.optional().default('general')` | 老会话默认按通用技术面渲染 |
| `CreateInterviewRequestSchema` / `InterviewSessionStateSchema` | `seniority` | `.optional().default('junior')` | 老会话默认按 1–3 年标准校准 |
| `CreateInterviewRequestSchema` / `InterviewSessionStateSchema` | `interviewMode` | `.optional().default('practice')` | 老会话保留即时提示与评分反馈 |
| `InterviewSessionStateSchema` | `introPitch` | `.optional()` | 未填写时跳过第 0 轮，直入第 1 轮 |
| `InterviewSessionStateSchema` | `matchedHotspots` | `.optional().default([])` | 老会话不展示未生成的考点图谱 |
| `InterviewBlueprintItemSchema` | `hotspotId` / `roundKind` | `.optional()` | 老蓝图按原有 `dimension` 正常展示 |
| `InterviewTurnRecordSchema` | `durationSec` / `interviewerReaction` | `.optional()` | 老轮次不展示计时与口语承接句 |
| `DiagnosticReportSchema` | `hotspotCoverage` / `seniorityBenchmark` | `.optional()` | `/demo` 与旧 `/share/[id]` 自动隐藏空区块 |

---

#### Task P2-1：技术栈指纹提取 + 大厂高频考点库（Hotspot Bank）
- **推荐 Commit**：`feat(shared,api): add tech stack fingerprint extractor and hotspot question bank`
- **预计耗时**：4 ~ 5 小时
- **涉及文件**：
  - `packages/shared/src/schemas/repo-analysis.ts`（新增 `TechStackFingerprintSchema`：`id`、`name`、`category`、`evidenceSource`、`confidence`；在 `RepoAnalysisResultSchema` 新增可选 `techStackFingerprints`）
  - `packages/shared/src/schemas/interview.ts`（新增 `SenioritySchema`、`CompanyStyleSchema`、`HotspotItemSchema`）
  - `apps/api/src/modules/repo-analyzer/tech-stack-extractor.ts`（**新增**：纯静态识别器，从 `package.json`、`go.mod`、`requirements.txt`/`pyproject.toml`、`pom.xml`/`build.gradle`、`Cargo.toml` 及核心 import 中提取结构化技术栈指纹）
  - `apps/api/src/modules/repo-analyzer/repo-analyzer.service.ts`（接入 `extractTechStackFingerprints()`，与 `manifestFiles` / `indexedFiles` 同步产出指纹，不增加额外 GitHub API 请求）
  - `apps/api/src/modules/interview/hotspot-bank.ts`（**新增**：大厂高频考点库与离线匹配器 `matchHotspots()`）
  - `apps/api/src/modules/repo-analyzer/__tests__/tech-stack-extractor.test.ts`（**新增**）
  - `apps/api/src/modules/interview/__tests__/hotspot-bank.test.ts`（**新增**）
- **数据结构改动**：
  - `HotspotItem` 每条考点固定包含 8 个字段：`id`、`stack`、`seniority`（`'intern' | 'junior' | 'senior'`）、`companyTags`（`'general' | 'bytedance' | 'ali_meituan' | 'tencent' | 'faang_en'` 数组）、`title`、`probeAngle`（结合真实源码的切入问法）、`commonPitfalls`（常见答偏点）、`bonusPoints`（高分加分点）。
  - 首批覆盖 9 大主流栈：`React / Next.js`、`TS / Node / NestJS`、`Redis`、`PostgreSQL / MySQL / Prisma`、`Go 并发 / Gin`、`Python Asyncio / FastAPI`、`Rust 所有权 / Tokio`、`Java / Spring`、`HTTP / SSE / 安全`。
- **具体实现细节**：
  1. `tech-stack-extractor.ts` 解析各清单依赖名与 `indexedFiles` import 语句，输出去重后的 `techStackFingerprints`（附来源文件证据如 `manifest:package.json` 或 `import:src/app.module.ts`），零网络调用、纯离线可测。
  2. `hotspot-bank.ts` 实现确定性打分匹配器：综合 **仓库指纹命中权重 + JD 关键词重合度 + `seniority` 职级匹配 + `companyStyle` 标签加权**，产出本场 Top 6~8 条去重高频考点，覆盖主流前后端与底层栈。
  3. 对无清单文件或冷门栈的仓库，自动回退到通用 `HTTP / SSE / 安全` 与并发/边界基线考点，保证零空列表。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm --filter @codegrill/api test && pnpm verify`
  - 验收：离线单测覆盖 TS/Next/Nest、Go/Gin、Python/FastAPI、Rust/Tokio、Java/Spring 5 类清单指纹提取与 `matchHotspots()` 职级/风格排序；`RepoAnalysisResult` 兼容不含 `techStackFingerprints` 的旧数据。

---

#### Task P2-2：大厂风格预设 + 职级校准 + 蓝图与追问引擎升级
- **推荐 Commit**：`feat(shared,api,web): add company style presets, seniority calibration, and hotspot-driven blueprint`
- **预计耗时**：4 ~ 5 小时
- **涉及文件**：
  - `packages/shared/src/schemas/interview.ts`（`CreateInterviewRequestSchema` 新增带默认值的 `companyStyle`、`seniority`、`interviewMode`）
  - `packages/shared/src/schemas/session.ts`（`InterviewSessionStateSchema` 新增 `companyStyle`、`seniority`、`interviewMode`、`matchedHotspots`；`InterviewBlueprintItemSchema` 新增可选 `hotspotId`、`roundKind?: 'standard' | 'stress_test' | 'retrospective'`）
  - `apps/api/src/modules/interview/blueprint-planner.ts`（重构蓝图规划：考点绑定真实代码切片、倒数第二轮强制 `stress_test`、最后一轮强制 `retrospective`）
  - `apps/api/src/modules/interview/prompt-builder.ts`（注入大厂风格人格、职级深度/Rubric 校准、`hotspot` 切入问法与 `faang_en` 全英文结构化面约束）
  - `apps/api/src/modules/interview/interview.service.ts`、`apps/api/src/modules/interview/llm-client.service.ts`（透传新字段并完善 Mock 分支对 `companyStyle` / `seniority` / `faang_en` 的支持）
  - `apps/web/src/app/page.tsx`、`apps/web/src/lib/labels.ts`（在首页折叠区「面试偏好（可选）」内收纳 3 个轻量控件，**保持 P0-2 极简首屏不膨胀**）
  - `apps/api/src/modules/interview/__tests__/blueprint-planner.test.ts`、`apps/api/src/modules/interview/__tests__/prompt-builder.test.ts`
- **数据结构改动**：
  - `companyStyle`: `'general' | 'bytedance' | 'ali_meituan' | 'tencent' | 'faang_en'`（默认 `'general'`）— 分别对应：通用技术面、字节底层原理深挖、阿里/美团高并发与稳定性、腾讯基础功与系统设计、海外大厂全英文结构化面。
  - `seniority`: `'intern' | 'junior' | 'senior'`（默认 `'junior'`）— 分别对应：实习/校招、1–3 年、3–5 年资深，动态校准追问深度与 Rubric 扣分权重。
  - `interviewMode`: `'practice' | 'realistic'`（默认 `'practice'`）— 练习模式 vs 真实沉浸模式。
- **具体实现细节**：
  1. `blueprint-planner.ts` 将 `matchHotspots()` 命中的高频考点与候选核心文件/函数符号按关键词和风险标签配对绑定，写入 `blueprintItem.hotspotId`。
  2. 强制终局压测与复盘：当 `maxTurns >= 4` 时，**倒数第二轮**（`maxTurns - 1`）固定为 `roundKind: 'stress_test'`（围绕候选人刚讲过的核心模块做 **极端故障 / 10 倍流量推演**）；**最后一轮**（`maxTurns`）固定为 `roundKind: 'retrospective'`（融入 **项目踩坑复盘与重构演进**）。
  3. `prompt-builder.ts` 将 `hotspot.probeAngle`、`commonPitfalls`、`bonusPoints` 注入当前轮 Prompt，做到“盯着真实源码考大厂高频点”；当 `companyStyle === 'faang_en'` 时，强制全程使用专业英文提问与评估，聚焦 Clarify / Trade-off / 可测性与英文 STAR 改写。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm --filter @codegrill/api test && pnpm verify && pnpm build`
  - 验收：单测验证 4/6/8 轮蓝图均包含倒数第二轮 `stress_test` 与最后一轮 `retrospective`；`faang_en` 风格 Prompt 输出英文要求与结构化维度指令；首页默认收起高阶偏好，首屏仍一屏清爽容纳。

---

#### Task P2-3：真实面试节奏引擎（第 0 轮项目自述 + 自然口吻承接 + 真实沉浸模式）
- **推荐 Commit**：`feat(shared,api,web): add optional round-0 intro pitch, natural transitions, and realistic mode`
- **预计耗时**：4 ~ 5 小时
- **涉及文件**：
  - `packages/shared/src/schemas/session.ts`（`InterviewSessionStateSchema` 新增可选 `introPitch?: string`；`InterviewTurnRecordSchema` 新增可选 `interviewerReaction?: string`；`SubmitIntroPitchRequestSchema`；`CreateInterviewRequestSchema` 可选 `introPitch`）
  - `apps/api/src/modules/interview/prompt-builder.ts`（第 1 轮注入 `introPitch`；`realistic` 模式下强约束“先用 1 句自然口语化面试官反应承接上一轮回答的具体细节或漏洞，再抛出下一个问题”）
  - `apps/api/src/modules/interview/interview.service.ts`、`apps/api/src/modules/interview/interview.controller.ts`（支持可选 `POST /api/interviews/:id/intro` 保存自述并无缝衔接首轮提问）
  - `apps/web/src/components/InterviewWorkspace.tsx`（第 0 轮开场自述卡：30–60 秒指引 + 项目痛点/负责模块输入 + 一键跳过；`realistic` 模式下**隐藏**每轮 `depthScore`、Rubric 明细、得分 Toast 与参考答案提示，全部留到报告页统一揭晓）
  - `apps/api/src/modules/interview/__tests__/interview.service.test.ts`、`apps/api/src/modules/interview/__tests__/prompt-builder.test.ts`
- **数据结构改动**：
  - `introPitch?: string`（上限 1,000 字，记录第 0 轮开场自述）；
  - `interviewerReaction?: string`（与两段式流式协议兼容：纯文本阶段自然输出 1 句口语化承接，不破坏分隔符拆分）。
- **具体实现细节**：
  1. 新建会话后（若未在配置页预填 `introPitch`），工作台提供轻量的可选**第 0 轮「30–60 秒项目开场自述」**（引导用户说出“解决什么痛点 + 个人负责哪块核心模块”），点击「跳过，直接开问」立即进入第 1 轮；提交后后端将自述写入 `session.introPitch` 并注入第 1 轮 Prompt，让面试官顺着用户口述自然切入真实源码，消除一上来生硬甩代码的机械感。
  2. 在 `interviewMode === 'realistic'` 下：
     - 服务端 SSE 照常计算并落库每轮 `evaluation`（供报告页汇总），但前端**屏蔽**过程 `scoreToast`、`depthScore`、Rubric 柱条、即时复盘气泡与参考提示；
     - Prompt 明确要求面试官在追问/切题前先给 **1 句自然、简短、口语化的反应**（如抓住候选人漏掉的锁/超时或认可其取舍），再进入下一问。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm --filter @codegrill/api test && pnpm verify && pnpm build`
  - 验收：单测验证 `introPitch` 正确注入第 1 轮 Prompt；`realistic` 模式下面试过程中 DOM 不渲染分数、Rubric 明细与参考提示，但最终诊断报告完整揭晓全部评分；跳过第 0 轮可无阻塞直接答题。

---

#### Task P2-4：沉浸式面试工作台（参考计时器 + 面试官语音播报 TTS）
- **推荐 Commit**：`feat(shared,api,web): add soft turn timer with duration tracking and browser TTS playback`
- **预计耗时**：3 ~ 4 小时
- **涉及文件**：
  - `packages/shared/src/schemas/session.ts`（`SubmitAnswerRequestSchema` 与 `InterviewTurnRecordSchema` 新增可选 `durationSec?: number`）
  - `apps/api/src/modules/interview/interview.service.ts`（接收并持久化每轮 `durationSec`，仅接受 `0–3600` 合法非负整数）
  - `apps/web/src/lib/speech-tts.ts`（**新增**：基于浏览器 `window.speechSynthesis` 的零成本 TTS 封装，自动识别中英文语种、安全打断、不支持环境静默降级）
  - `apps/web/src/components/InterviewWorkspace.tsx`（单轮克制参考计时器 + 面试官语音播报开关/静音/重播；明确区分 `practice` 与 `realistic` 界面密度）
  - `apps/web/src/__tests__/speech-tts.test.ts`（**新增**：Mock `speechSynthesis` 测试中英文语种选择、打断与不可用降级）
- **数据结构改动**：
  - `durationSec?: number`（单轮思考+作答秒数，用于 P2-5 报告页节奏复盘，缺省为 `undefined`）。
- **具体实现细节**：
  1. **克制参考计时器**：在工作栏轻量展示本轮用时（如 `01:42`）；达到 3 分钟（180s）时仅将数字柔和切换为琥珀色并提示「建议收束结论」，**绝不强制中断或踢出**；提交本轮时随请求上报 `durationSec`。
  2. **零成本面试官语音播报（TTS）**：新增 `speech-tts.ts` 调用 `window.speechSynthesis`（零后端成本、零 API Key），根据文本语种特征与 `companyStyle` 自动匹配 `zh-CN` / `en-US` 语音；新问题流式落定（`turn_ready`）且播报开关开启时自动朗读，提供随时静音 / 重播按钮，且**用户点击麦克风口述或提交回答时自动 `cancel()` 打断播报**，与修复后的语音输入形成“戴耳机免打字对话面试”闭环。
  3. **双模式 UI 边界**：`practice` 模式保留阶梯式 Hint、实时答案信号芯片（代码引用/边界/取舍）与即时复盘；`realistic` 模式隐藏提示按钮、信号芯片、连击与即时评分，呈现极简沉浸对话体验。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm --filter @codegrill/web test && pnpm verify && pnpm build`
  - 验收：单测覆盖 TTS 语种判定（`faang_en` / 英文问题 → `en-US`，中文 → `zh-CN`）、安全取消与无 `speechSynthesis` 环境兜底；浏览器实测计时器满 3 分钟仅温和提醒不打断；开启播报后点麦克风会立即打断朗读。

---

#### Task P2-5：诊断报告升级（大厂高频考点命中图谱 + 职级对标 + A4 打印兼容）
- **推荐 Commit**：`feat(shared,api,web): add hotspot coverage map and seniority benchmark to report and print layout`
- **预计耗时**：4 ~ 5 小时
- **涉及文件**：
  - `packages/shared/src/schemas/interview.ts`（`DiagnosticReportSchema` 新增可选 `hotspotCoverage` 与 `seniorityBenchmark`）
  - `apps/api/src/modules/interview/prompt-builder.ts`（报告 Prompt 增补考点掌握度与职级对标输出；`formatReportMarkdown` 同步导出新章节）
  - `apps/api/src/modules/interview/interview.service.ts`、`apps/api/src/modules/interview/llm-client.service.ts`（解析并校验考点覆盖与职级点评，确保 Mock 模式也能产出结构化示例数据）
  - `apps/web/src/components/DiagnosticReportView.tsx`（新增「大厂高频考点覆盖图谱」与「职级对标与表达节奏点评」区块，同步适配 `@media print` 浅色 A4 排版与 PDF 分页防截断）
  - `apps/web/src/lib/demo-report.ts`（保持现有 `/demo` 不报错，可按需补示例数据验证新区块）
  - `apps/api/src/modules/interview/__tests__/prompt-builder.test.ts`、`apps/api/src/modules/interview/__tests__/interview.service.test.ts`
- **数据结构改动**：
  - `hotspotCoverage?: Array<{ hotspotId: string; title: string; status: 'mastered' | 'partial' | 'missed'; evidenceFilePath?: string; gapAndTip: string }>`
  - `seniorityBenchmark?: { targetSeniority: 'intern' | 'junior' | 'senior'; companyStyle: string; verdict: 'strong_hire' | 'hire' | 'borderline' | 'no_hire'; paceComment: string; avgTurnDurationSec?: number; nextActionSummary: string }`
- **具体实现细节**：
  1. **大厂高频考点覆盖图谱**：可视化列出本场命中的真实高频考点，按 `mastered`（已掌握）/ `partial`（部分覆盖）/ `missed`（盲区未答出）着色，关联对应真实源码文件路径与针对性补齐建议。
  2. **职级对标与表达节奏点评**：结合目标 `seniority`、`companyStyle`、各轮深度得分曲线与 `durationSec` 平均耗时，输出客观录用参考档位（`strong_hire / hire / borderline / no_hire`）、表达节奏诊断（如“回答偏长但核心结论滞后”或“过快跳答缺少边界”）与下一步刷题行动建议。
  3. **向后兼容与打印排版**：旧报告或不含新字段的 `/share/[id]` 优雅跳过新区块、零运行时报错；新区块统一包裹 `.report-card` 并使用语义 CSS Variables，确保 `@media print` 浅色 A4 导出完整清晰、不截断卡片。
- **验证命令与验收标准**：
  - 命令：`pnpm --filter @codegrill/shared build && pnpm --filter @codegrill/api test && pnpm verify && pnpm build`
  - 验收：新完成会话的报告页、导出的 `.md` 与 A4 打印预览均完整展示高频考点覆盖图谱与职级/节奏点评；无新字段的历史会话及只读分享页 `/share/[id]` 正常渲染零报错。

---

## 四、 轻量技术选型结论（质感 vs 个人可维护性取舍）

所有选型严格遵循 **“单台低配云服务器（2C4G Docker Compose）零额外运维、零服务端执行仓库代码、前端首屏包体克制”** 三项前提：

| 决策领域 | 最终选型 | 备选放弃方案及原因 | 对个人部署/维护成本的影响 |
|---|---|---|---|
| **代码语法高亮** | **`Shiki`（强制 `shiki/core` + `createJavaScriptRegexEngine()` + 仅注册 6 语言 + 单套主题 + `codeToTokens`）** | 放弃 `Highlight.js`（对 TS/Rust 复杂语法着色明显弱于 TextMate）；放弃全量 `shiki` 入口与 Oniguruma WASM（引入 600KB+ `.wasm` 与客户端包体膨胀/CSP 隐患） | **极低**：纯客户端按需异步加载（~45KB gzipped），服务端 0 CPU 开销，无 `dangerouslySetInnerHTML` 安全风险 |
| **轻量代码编辑器** | **`CodeMirror 6`（精简扩展 + `next/dynamic` 懒加载）** | 放弃 `Monaco Editor`（包体 > 2MB、Next.js Worker 打包脆弱、移动端不可用）；放弃 `react-simple-code-editor`（无括号匹配、行号与撤销栈体验差） | **极低**：仅在打开实战/补丁面板时加载（~90KB gzipped），API 稳定无额外构建插件 |
| **私有仓库接入** | **按次传入只读 Fine-grained PAT（纯内存透传、用完即焚、跳过共享缓存、日志脱敏、禁公开分享）** | P1 暂不上 `GitHub OAuth 登录`（需维护用户表、Cookie/Session、Token 加密存储、OAuth App 审核与回调域名配置，显著拉高个人运维门槛；后续若做多端历史同步再演进） | **零额外基础设施**：不新增用户表与环境变量，前端直达官方 PAT 创建页 30 秒创建只读单仓令牌即可用，安全边界清晰可审计 |
| **PDF 诊断报告导出** | **前端专属 `@media print` 浅色 A4 出版样式 + `window.print()`** | 放弃服务端 `Puppeteer / Playwright`（单实例吃掉 300~500MB 内存，极易打爆 2C4G 单机）；放弃 `html2pdf.js`（Canvas 截图模糊、文字无法选中复制、分页截断文字） | **零依赖零开销**：无新 npm 包、服务端零负担、导出 PDF 为矢量高清可检索文本 |
| **非 JS 仓库实战** | **双模分流：JS/TS 走现有浏览器 Web Worker 沙箱；Python/Go/Rust/Java 走「真实源码改写 + AI 逐行 Review」** | 放弃服务端 Docker/Judge0 判题（违背 `AGENTS.md` 严禁执行外部代码底线且运维极重）；放弃浏览器 WASM 运行时如 `Pyodide`（仅 Python 就 15~30MB 下载，且无法覆盖 Go/Java/Rust） | **极低**：复用现有 `fast` 模型与 CodeMirror 6，单次 Review 成本可忽略，且题面直接锚定求职者自己项目的真实代码 |
| **流式追问体验** | **OpenAI 兼容 `stream: true` + “纯文本问题 + 分隔符 + 元数据 JSON”两段式流式协议** | 放弃依赖 LLM 保持 JSON 键序的流式解析（容易因乱序或转义截断翻车）；放弃拆成两次独立 LLM 串行调用（多 1 次完整 RTT 与提示词重复计费）；放弃假流式 `splitIntoChunks` | **稳健更快**：单次调用同时实现零反转义纯文本实时吐字与流结束后的严格证据校验/原子兜底，断线 `AbortSignal` 还能省掉无效 Token |
| **大厂高频考点库与指纹识别** | **纯静态清单/Import 提取 + 仓库内 TS 结构化规则库（`hotspot-bank.ts`）+ 确定性匹配** | 放弃向量数据库 / 外部题库 SaaS / 在线爬虫（引入额外运维依赖、RAG 幻觉与版权/稳定性风险） | **零额外基础设施**：离线毫秒级匹配，可单测、可审计、随 git 版本化持续扩充考点 |
| **面试官语音播报（TTS）** | **浏览器原生 `window.speechSynthesis`（自动中英文切换 + 随时静音/打断）** | 放弃付费云端 TTS（如 OpenAI TTS / ElevenLabs / Edge 非官方接口，增加 API 成本、首音延迟与流式音频运维负担） | **零成本零延迟**：无新依赖与服务端开销，和 Web Speech 语音输入闭环配对 |

---

## 五、 建议执行顺序与验收节奏

```text
P0-1 (设计 Token 与视觉去噪)
  → P0-2 (首页重排与内部文案清洗)
  → P0-3 (Shiki 代码证据高亮)
  → P0-4 (CodeMirror 6 编辑器)
  → P0-5 (真 LLM Token 级流式追问)
  → P0-6 (满视口响应式 + 草稿持久 + 骨架屏)
  ══ P0 里程碑：第一眼与第一轮达到 Cursor / Linear 级顺滑 ══
  → P1-2 (DB 熔断自恢复 + 解析任务断线恢复 + 出版级 PDF)   ← 优先保数据不丢
  → P1-4 (阶梯 Hint + 修语音权限 Bug + STAR/弱项重练打磨)   ← 立刻补齐高频交互断点
  → P1-3 (非 JS 仓库源码改写 + AI 逐行 Review)
  → P1-1 (私有仓库只读 PAT 用完即焚接入)                    ← 实施前确认范围边界修订
  ══ P1 里程碑：个人求职者完整闭环无断点 ══
  → P2-1 (技术栈指纹提取 + 大厂高频考点库)
  → P2-2 (大厂风格预设 + 职级校准 + 压测/复盘蓝图)
  → P2-3 (第 0 轮项目自述 + 自然口吻承接 + 真实沉浸模式)
  → P2-4 (参考计时器 + 浏览器 TTS 语音播报闭环)
  → P2-5 (高频考点覆盖图谱 + 职级对标 + A4 打印兼容)
  ══ P2 里程碑：无限逼近真实大厂资深面试官一对一深挖 ══
```

> **提示**：P1 内部建议按 **`P1-2 → P1-4 → P1-3 → P1-1`** 顺序推进；待 P0 / P1 全部完成后再按 **`P2-1 → P2-2 → P2-3 → P2-4 → P2-5`** 顺序施工，每完成 1 个 Task 独立运行 `pnpm verify && pnpm build` 并做一次原子 Commit。
