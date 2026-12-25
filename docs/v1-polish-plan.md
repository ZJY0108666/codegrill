# CodeGrill v1.0 → v2.0 产品与工程深度打磨总计划

> **文档定位**：将当前的 `v0.1` 工程骨架，系统性打磨为**经得起真实公众考验、经得起技术面深挖、具备量化评测证据**的完整产品。
> **关联文档**：[`ROADMAP.md`](../ROADMAP.md) · [`PROJECT_PLAN.md`](../PROJECT_PLAN.md) · [`AGENTS.md`](../AGENTS.md) · [`docs/deployment.md`](./deployment.md)

---

## 一、 现状诊断（v0.1 骨架 vs 真正公众级 v1.0 的 6 大差距）

目前 `main` 分支已经跑通了基础工程骨架与 37 项 Mock 单元测试，但距离真正可推广给公众使用、并在校招面试中脱颖而出，仍存在 **6 个关键硬伤**：

| 编号 | 当前 v0.1 现状 | 差距 / 真实风险 | 对应解决 Sprint |
|---|---|---|---|
| G1 | 代码证据侧栏只显示文件**前 24 行预览** | 无法精准看到被拷打的 `L120-L155` 函数源码，无真行号、无高亮、无 GitHub 直链 | Sprint 1 |
| G2 | 6 轮追问为**孤立按轮出题** | 缺乏真实二面压迫感：不会针对候选人回答里的含糊处继续“连环深挖” | Sprint 1 |
| G3 | SSE 为校验后切片的“假流式”，等待期无反馈 | 真实大模型推理 5~10s 时用户只看到转圈，体验差、易流失 | Sprint 1 |
| G4 | `SessionStoreService` 仍是内存 `Map`，解析为同步 HTTP | 服务重启数据全丢、刷新页面丢状态、无法支持历史回看与异步进度条 | Sprint 2 |
| G5 | 文件打分仅靠目录名与 JD 关键词 | 缺乏**跨文件 Import Graph 扇入度**分析，容易漏掉真正的架构枢纽文件 | Sprint 2 |
| G6 | **0 真实大模型实测、0 基准评测表、0 真实用户** | 无真实 P95 耗时、Token 成本、幻觉拦截率与真实用户留存/吐槽迭代记录 | Sprint 3 & 4 |

---

## 二、 目标用户画像与完整产品旅程

### 2.1 目标用户画像
1. **春招 / 秋招计算机校招生**：简历上挂着公开课程/个人项目，怕技术面被面试官盯着代码细节问穿。
2. **实习冲刺大二/大三学生**：缺乏真实面试经验，需要低成本高频演练并把项目包装成 STAR 表达。
3. **转行 / 自学开发者**：项目跑通了但说不清并发、边界与架构取舍，需要“诊断盲区 + 补课建议”。
4. **开源作者 / 独立开发者**：想检验自己仓库在资深工程师眼中的代码质量、安全性与可维护性隐患。

### 2.2 完整端到端产品旅程

```text
首页配置（GitHub URL + JD + 岗位方向 + 严格度/轮数/自述聚焦）
  → 异步解析四级漏斗实时进度页（元数据门禁 → Git Trees → Import Graph/打分 → AST 骨架）
  → 自适应连环拷打工作台（精准行号高亮源码 + 阶段进度 SSE + 逐轮即时评估/深挖或切题）
  → 多维诊断报告页（总分 + 5 维能力条 + 证据归因盲区 + 逐轮对照复盘 + 中英文 STAR + 分享链接/MD 导出）
  → 历史会话与二刷对比页（刷新不丢、同一仓库多次评分曲线、薄弱点跟踪）
```

---

## 三、 完整功能矩阵与 4 个 Sprint 演进路线

### Sprint 1：核心体验质变（产品灵魂）

> **目标**：让用户第一眼就觉得“这真的在盯着我的某一行代码拷打我”。

1. **精准代码行切片与高亮证据面板**
   - 缓存核心文件完整源码（单文件 `≤ 200KB`），在后端按证据精确提取 `[startLine - 5, endLine + 5]` 语境片段并标记命中行区间；
   - 前端升级证据查看器：**真实行号列、高亮被拷打行、轻量语法高亮（Shiki 或 Highlight.js）、一键展开查看完整文件、一键跳转 GitHub 原文 `#Lstart-Lend`**。
2. **自适应“连环深挖”追问状态机**
   - 每次提交回答后，先由评估步骤输出结构化评判：
     ```json
     {
       "depthScore": 1-5,
       "coveredPoints": ["..."],
       "gapSummary": "回答未说明并发请求下的取消/去重机制",
       "action": "follow_up | next_topic",
       "referenceAnswerHint": "可补充 AbortController 或请求合并 Map..."
     }
     ```
   - 当 `depthScore <= 3` 且当前文件连续追问 `< 2` 次时，触发 **`follow_up` 连环深挖**（继续揪住同一段代码与回答漏洞往下问）；否则切换 **`next_topic`** 考察下一个核心枢纽文件。
   - 在每轮候选人回答下方展示可折叠的**「即时复盘气泡」**（评分 + 漏点提示，不打断面试节奏）。
3. **真流式阶段进度 SSE**
   - 在等待 LLM 推理时实时推送结构化阶段事件：`evaluating_answer` → `selecting_evidence` → `verifying_evidence` → `generating_question`（或 `generating_report`），并支持实时展示模型流式文本与取消/重试。
4. **面试自定义配置项**
   - **面试严格度**：`gentle`（引导鼓励型）/ `standard`（常规技术面）/ `pressure`（压力深挖型，直戳漏洞）
   - **面试轮数**：`4`（速通）/ `6`（标准）/ `8`（深度）
   - **可选自述/重点考察方向**（最多 500 字）：如“这个项目是我负责缓存和鉴权模块，请重点问我这部分”。

**Sprint 1 验收标准（DoD）**：
- 精准行切片覆盖 100% 证据面板，GitHub 锚点链接可准确跳转对应行；
- 离线单测覆盖 `follow_up` 连追上限（≤ 2）与 `next_topic` 切换逻辑；
- SSE 阶段事件在前端完整渲染，断线有明确重试入口。

---

### Sprint 2：硬核后端架构（拉满校招简历含金量）

> **目标**：彻底脱离“单机内存 Demo”，沉淀可写入简历的高含金量后端/全栈工程点。

1. **Prisma + PostgreSQL 真实持久化与独立会话路由**
   - 实现 `SessionRepository` 抽象与双适配器：`PrismaSessionRepository`（生产/配 `DATABASE_URL` 时自动启用）+ `InMemorySessionRepository`（无 Docker 本地开发降级）；
   - 补齐 Prisma Migration 脚本；支持独立前端路由：
     - `/sessions/[id]` — 刷新页面自动恢复进行中或已完成会话
     - `/history` — 历史面试记录列表、筛选与**同一仓库二刷分数变化对比**
2. **异步仓库解析任务队列 + 实时漏斗进度 SSE**
   - 引入异步解析 Job 编排（有 Redis 时走 **BullMQ**，无 Redis 本地降级异步内存执行器）；
   - 新增 `GET /api/jobs/:jobId/stream` SSE 进度流，实时展示四级漏斗统计：
     `原始文件数 → 过滤噪音后 → 依赖枢纽+JD打分 → AST符号总数 → Repo Map Token 压缩比`。
3. **跨文件 Import Graph 依赖分析**
   - 静态提取 TS/JS（`import` / `require`）、Python（`import` / `from ... import`）、Go（`import`）、Java（`import`）依赖关系；
   - 计算每个核心文件的**扇入度（in-degree：被多少其他模块引用）**，作为高权重因子并入 `file-scorer.ts`，显著提升“架构枢纽文件”命中率；
   - 在分析详情面板展示**关键依赖枢纽 Top 5**（直接可讲给面试官听的工程亮点）。

**Sprint 2 验收标准（DoD）**：
- 本地/Docker PG 实测重启后端进程后 `/sessions/[id]` 与 `/history` 完整保留；
- Import Graph 对 TS/Py/Go/Java 离线单测全绿，扇入度正确改变枢纽文件排序；
- 异步解析进度 SSE 实时展示每步耗时与淘汰数。

---

### Sprint 3：量化评测体系 + 多维报告与前端体验加固

> **目标**：拿出让技术面面试官信服的**真实数据表**，并把交互质感打磨到公开发布水准。

1. **可复现自动化基准评测脚本（`scripts/eval-benchmark.mjs`）**
   - 固定 5 个跨语言公开基准仓库（`vercel/swr`、`expressjs/express`、`pallets/flask`、`gin-gonic/gin`、`spring-guides/gs-rest-service`）；
   - 自动采集并输出 Markdown 评测报告（同步写入 `README.md` 与简历）：
     - 各仓库平均/P95 解析耗时
     - 原始代码总 Token → `Repo Map` 压缩率
     - 代码证据**首次校验通过率**与**幻觉拦截重试率**
     - 单场完整面试平均 Token 消耗与预估成本（元/场）
2. **多维诊断报告全面升级**
   - **5 维能力评分可视化**（代码理解深度、边界与容错、并发与性能、架构权衡表达、JD 匹配度）；
   - **逐轮复盘对照**：折叠展示每一轮「我的回答 vs 高分参考回答思路 + 当轮评分 + 遗漏要点」；
   - **双语简历 STAR 改写**：支持中文 / 英文切换一键复制；
   - **只读报告分享页** `/share/[id]`（脱敏展示、不暴露完整 JD 敏感信息或允许开关，方便发朋友圈/小红书传播带来自然增长）。
3. **前端工程与全端体验加固**
   - 升级 `next` 至最新稳定小版本，消除 deprecated 警告，接入 `eslint-config-next`；
   - 移动端响应式适配（手机端采用 Tab 切换「对话区 / 代码证据」）；
   - 补齐前端 Vitest + Testing Library 核心组件单测；
   - 全局快捷键支持（`Ctrl+Enter` 提交、`Esc` 关闭弹窗、代码面板快捷切换轮次）。

**Sprint 3 验收标准（DoD）**：
- `README.md` 包含可复现的真实 5 仓基准评测表；
- 手机端（375px）与桌面端（1440px）布局无溢出；
- 前端 + 后端 + 共享包 CI 全绿（含 `eslint-config-next` 零警告）。

---

### Sprint 4：真实 LLM 调优 + 公网上线 + 首批 30~50 人内测迭代

> **当前进展**：✅ **工程与三语言真模型实测已完成**（结构化 JSON 日志 + `x-request-id` + 每日 Token 成本告警 + 自动化 `smoke:e2e` CI 冒烟 + JS/TS/Go 三仓 DeepSeek 实测 100% 证据校验通过）；⏳ 仅剩**云服务器上线部署**与**真实用户冷启动推广迭代**。

> **目标**：完成从“代码写完了”到“真有人用并迭代出 v1.1/v1.2”的闭环。

1. **真实大模型联调与 Prompt 精调**
   - 接入真实 DeepSeek / 智谱 API Key 与 GitHub PAT；
   - 亲自拿 3 个真实项目（包括你自己的开源项目）各跑完 1 场完整面试，记录所有蠢问题、慢请求、JSON 格式错误并迭代 Prompt 版本。
2. **公网部署与可观测性**
   - 按 `docs/deployment.md` 在云服务器部署 Docker Compose + Caddy 自动 HTTPS；
   - 补充结构化 JSON 日志（请求 ID、阶段耗时、Token 用量、错误码分布）与每日成本阈值告警。
3. **冷启动推广与真实反馈迭代**
   - 用 `docs/phase0-validation.md` 文案在掘金、V2EX、小红书、校内计算机群发布；
   - 收集 30~50 名真实求职者使用记录，修复真实反馈出的 Top 5 痛点，发布 `v1.1` / `v1.2` Release 与变更日志。

---

## 四、 页面信息架构与异常态矩阵

### 4.1 路由规划
| 路由 | 用途 | 关键状态 |
|---|---|---|
| `/` | 首页：输入表单、样本一键填入、自定义面试配置、产品说明 | `idle / validating / submitting / error` |
| `/sessions/[id]` | 核心工作台：解析进度 → 6 轮自适应拷打 + 精准高亮代码面板 → 多维报告 | `parsing / interviewing / streaming / completed / not_found / error` |
| `/history` | 历史面试列表、按仓库筛选、二刷分数趋势对比 | `loading / empty / list / error` |
| `/share/[id]` | 只读脱敏诊断报告分享页（支持裂变传播） | `loading / ready / private_or_missing` |

### 4.2 全异常与边界处理矩阵
| 场景 | 预期行为 |
|---|---|
| 私有仓 / 404 / 非 GitHub 域名 | 提交前或 API 立即拦截，明确中文提示（零泄露内网信息） |
| 超大仓库（>50MB 或 >3000 文件） | 友好提示超出 MVP 限制，建议提交核心子目录项目 |
| 空仓库或无可解析源码 | 明确返回 `UNSUPPORTED_REPO` 提示，不进入死循环 |
| GitHub API 403/429 限流 | 返回重置时间倒计时提示，优先提示缓存命中策略 |
| LLM 超时 / 非法 JSON / 幻觉证据 | 阶段提示重试 → 自动带错重试 1 次 → 安全降级至真实符号 |
| SSE 中途断线 | 保留已输入回答与已完成轮次，显示“重新连接/重试本轮” |
| 单 IP / 全站配额触顶或 Redis 故障 | 返回 HTTP 429 / 503，明确文案引导次日再试 |
| 手机端窄屏访问 | 自动切为 Tab 布局，代码块支持横向滚动不撑破页面 |

---

## 五、 数据模型与 API / SSE 契约演进

### 5.1 新增 / 扩展数据表（Prisma）
- `RepoSnapshot`：增加 `importGraphJson`（文件扇入/扇出关系）、`fullFilesJson`（仅保留 Top 12 文件源码缓存，24h TTL 过期清理）；
- `InterviewSession`：增加 `clientIdHash`（匿名浏览器标识哈希，用于历史记录归属）、`strictness`（`gentle | standard | pressure`）、`focusNote`、`promptVersion`、`shareEnabled`；
- `InterviewTurn`：增加 `depthScore`、`gapSummary`、`nextAction`（`follow_up | next_topic`）、`referenceAnswerHint`、`codeSliceJson`（精确行切片与高亮区间）；
- `DiagnosticReport`：增加 `dimensionScoresJson`（5 维评分）、`englishStarRewritesJson`；
- `EvalRun`（可选）：保存基准评测历史，方便追踪每次 Prompt/打分改动的效果变化。

### 5.2 核心 API 列表演进
- `POST /api/repos/analyze` — 同步静态解析（保留供调试与快速预览）
- `POST /api/interviews/jobs` — 创建异步解析 + 面试启动任务（返回 `jobId`）
- `GET /api/jobs/:jobId/stream` — SSE 实时推送四级漏斗解析进度
- `GET /api/interviews` — 按 `clientIdHash` 查询历史会话列表
- `GET /api/interviews/:id` — 获取完整会话（支持刷新恢复）
- `POST /api/interviews/:id/answer-stream` — SSE 真流式阶段进度 + 评估 + 下一轮追问/报告
- `GET /api/interviews/:id/report.md` — 导出完整 Markdown 报告
- `GET /api/share/:id` — 只读脱敏分享数据（受 `shareEnabled` 控制）

---

## 六、 AI 工程、防幻觉与成本控制升级

1. **双模型精细路由**：
   - `fast` 模型：每轮回答评估、即时漏点总结、核心文件摘要（低延迟、极低成本）；
   - `strong` 模型：连环深挖追问生成、最终 5 维报告与中英文 STAR 改写。
2. **证据校验器 v2**：除验证 `filePath` / `symbolName` / `startLine-endLine` 外，校验返回的代码切片确实与真实源码对应行一致，绝不允许“张冠李戴”。
3. **Prompt 版本化**：所有 System Prompt 集中管理并附 `promptVersion`（如 `q-v2.0`、`r-v2.0`），配合 `eval-benchmark.mjs` 量化每次改动对幻觉率与成本的影响。
4. **预算熔断与单会话封顶**：单场会话总 Token 硬上限（如 `80k tokens`），超限优雅收束生成报告；生产环境 Redis 故障严格 `fail-closed`。

---

## 七、 安全、隐私与质量门禁升级

- **零代码执行底线**：始终纯静态解析，严禁 `git clone` 后运行任何构建/安装/脚本；
- **SSRF / Prompt Injection 隔离**：维持严格 URL 白名单与 `<untrusted_repo_content>` 标签隔离；
- **隐私脱敏**：`clientId` 与 IP 均仅存 SHA-256 哈希，分享页默认不展示原始 JD 与用户匿名 ID；
- **质量门禁升级**：
  - `pnpm build` / `pnpm typecheck` / `pnpm lint`（接入 `eslint-config-next`）/ `pnpm check-secrets` / `pnpm test`（新增前端组件测试 + 后端 Import Graph / 自适应深挖 / Repository 双实现单测）
  - 每次 Sprint 完成执行一次**本地真实仓库冒烟 + GitHub Actions CI 全绿验证**后再 push。

---

## 八、 启动 Sprint 1 前需要你拍板的 3 个产品决策

1. **历史记录与登录形态**：
   - **A（推荐）**：v1.0 采用 **匿名浏览器 `clientId`（Cookie/LocalStorage 哈希）+ PostgreSQL 持久化**——零门槛免登录，打开即用且刷新不丢历史；v2.0 再加 GitHub OAuth 多端同步。
   - **B**：直接上 GitHub OAuth 登录（多端同步强，但会提高首次体验流失率且需要申请 OAuth App）。
2. **私有仓库支持时机**：
   - **A（推荐）**：v1.0 坚持仅公开仓库（聚焦把核心拷打体验做到极致，避免 OAuth 权限审核与隐私合规拖慢上线），私有仓库放入 v2.0。
   - **B**：在 Sprint 2 提前接入 GitHub OAuth 读私有仓库。
3. **真实大模型联调安排**：
   - **A（推荐）**：Sprint 1 结束后你提供测试用 `LLM_API_KEY`（如 DeepSeek / 智谱）填入本地 `.env`，我们一起跑通真实仓库联调并调优 Prompt。
   - **B**：暂时继续全离线开发，等全部 Sprint 完成后再统一联调真实模型。
