# CodeGrill 工程规范与 AI 协作守则（AGENTS.md）

> 本文档是 **CodeGrill** 仓库工程规范的**唯一权威源头（Single Source of Truth）**。所有人类开发者与 AI 编程助手（包括 Claude Code、Antigravity、Codex 等）在修改本仓库前必须先阅读并严格遵守。

---

## 1. 已锁定技术栈

| 层级 | 技术选型 | 说明 |
|---|---|---|
| **包管理与 Monorepo** | `pnpm` workspace | 前后端共享类型与校验逻辑 |
| **前端 (`apps/web`)** | `Next.js` (App Router) + `TypeScript` + `Tailwind CSS` + `shadcn/ui` | 负责交互界面、SSE 流式渲染、代码高亮侧栏与报告展示 |
| **后端 (`apps/api`)** | `NestJS` + `TypeScript` + `Prisma` + `BullMQ` | 分层架构（Controller / Service / Repository / Worker），处理 REST、SSE 与异步任务 |
| **共享包 (`packages/shared`)** | `TypeScript` + `Zod` | 前后端唯一共享的 DTO、Schema、错误码与常量 |
| **数据库** | `PostgreSQL` | 会话、轮次、报告与元数据持久化 |
| **缓存 / 队列 / 限流** | `Redis` | RepoSnapshot 缓存、BullMQ 任务队列、原子限流与成本熔断 |
| **代码解析** | `Octokit` + `tree-sitter` | 仅做纯静态只读解析，**严禁执行任何仓库代码** |
| **LLM 接入** | OpenAI 兼容 SDK（双模型路由） | 通过环境变量切换快模型（打分/摘要）与强模型（追问/报告） |
| **部署形态** | 单台云服务器 + `Docker Compose` | 编排 `web` + `api` + `postgres` + `redis` + `Caddy/Nginx` 自动 HTTPS |

---

## 2. 规划目录结构（初始化仓库时严格遵循）

```text
codegrill/
├── apps/
│   ├── web/                  # Next.js App Router 前端
│   └── api/                  # NestJS 独立后端 + BullMQ Worker
├── packages/
│   └── shared/               # 共享 Zod Schema、DTO 类型、错误码
├── docs/                     # 架构图、ADR 决策记录、压测与复盘文档
├── scripts/                  # 密钥扫描、本地检查与运维辅助脚本
├── docker-compose.yml        # 本地开发环境（PG + Redis）与生产部署编排
├── .env.example              # 环境变量占位模板（严禁填入真实密钥）
├── .gitignore                # 强制忽略 .env*、node_modules、dist、覆盖率报告等
├── ROADMAP.md                # P0 / P1 总路线图
├── PROJECT_PLAN.md           # P0 产品定位、MVP 边界与风控预案
├── AGENTS.md                 # 本文件：工程规范唯一源头
└── CLAUDE.md                 # 指向 AGENTS.md 的薄入口
```

---

## 3. 代码风格与架构规范

1. **TypeScript 严格模式**：所有包必须开启 `"strict": true`；**禁止无理由使用 `any`**、禁止用 `@ts-ignore` 掩盖类型问题。
2. **格式与静态检查**：统一使用 `ESLint` + `Prettier`（在根配置集中维护），提交前不得存在 lint error 或未格式化文件。
3. **边界校验**：所有外部输入（HTTP 请求体、Query 参数、GitHub API 响应、LLM JSON 输出）必须经过 `packages/shared` 中定义的 **Zod Schema** 校验后再进入业务逻辑。
4. **NestJS 分层纪律**：
   - `Controller` 只做参数校验、调用 Service、格式化响应/SSE，禁止写核心业务与数据库查询；
   - `Service` 承载业务逻辑、状态机与事务；
   - 外部依赖（GitHub、LLM、Redis）必须封装在独立 Adapter/Provider 中，便于测试 Mock 与切换供应商。
5. **前端状态与交互纪律**：所有流式输出、异步解析必须具备清晰的 `loading / streaming / error / retry` 四态；禁止在前端存放任何服务端密钥或直接调用第三方付费 LLM API。

---

## 4. 环境变量与密钥管理（红线）

- **零硬编码原则**：源码、测试 fixture、文档、commit 信息中**严禁出现任何真实 API Key、GitHub PAT、数据库密码或私钥**。
- **配置模板**：所有新增环境变量必须同步更新 `.env.example`（仅写变量名、默认值说明与占位符）。
- **启动强校验**：`apps/api` 启动时必须通过 Zod Schema 校验必填环境变量；缺失关键密钥时立即清晰报错退出，禁止静默降级运行。
- **`.gitignore` 强制规则**：必须忽略 `.env`、`.env.local`、`.env.*.local`、`*.pem`、`*.key`（保留 `.env.example`）。
- **公开仓库底线**：本项目为公开 GitHub 仓库，一旦误提交密钥必须立即吊销/轮换并清理历史，绝不允许“下次删掉就行”。

---

## 5. Git 工作流与 Commit 规范

1. **Commit 消息格式**：严格采用 Conventional Commits，提交信息简洁明确：
   - `feat:` 新增功能
   - `fix:` 修复缺陷
   - `refactor:` 重构（不改变外部行为）
   - `docs:` 文档改动
   - `test:` 新增或调整测试
   - `chore:` 构建、依赖、脚本或配置调整
2. **原子提交**：每次 commit 只做一件内聚的事，避免把不相关改动塞进同一个提交。
3. **Push 人工确认门禁**：**在执行 `git push` 推送到远端公开仓库之前，必须先向项目负责人（用户）汇报改动摘要与检查结果，获得明确确认后方可推送。**

---

## 6. 自动化测试与 Commit 前质量门禁

初始化代码后，**每次 `git commit` 前必须全部通过以下自动检查**（全绿才允许提交）：

1. **类型检查**：`pnpm typecheck`（覆盖 `web` / `api` / `shared`）
2. **静态与格式检查**：`pnpm lint`
3. **密钥防泄漏扫描**：`pnpm check-secrets`（扫描暂存区/源码中疑似 Token/Key 模式）
4. **单元测试**：`pnpm test`
   - **必测核心模块**（必须具备离线 Mock 单测，不依赖真实网络/LLM 扣费）：
     - GitHub URL 白名单与 SSRF 拦截器
     - 仓库文件噪音过滤与四级漏斗剪裁逻辑
     - `tree-sitter` AST 骨架提取与 Token 上限控制
     - LLM 输出 JSON Schema 与**代码证据存在性校验器**
     - Redis 限流与预算熔断逻辑（含 Redis 异常 fail-closed 分支）

---

## 7. 安全开发底线（不可突破）

- **禁止执行目标仓库代码**：严禁在 Worker/API 中对拉取的外部仓库执行安装依赖、编译、测试或 Git Hooks。
- **防 SSRF**：仅允许解析白名单域名的公开 GitHub 仓库 URL。
- **防 Prompt Injection**：外部代码/README 一律包裹在不可信数据边界标签中，严禁直接拼接进系统指令层级。
- **防成本失控**：所有会触发 GitHub 写/重拉取或 LLM 调用的入口必须走限流熔断校验，且故障时遵循 **fail-closed** 原则。

---

## 8. 重大决策升级规则（必问用户）

AI 助手在推进过程中，遇到以下任一情况**必须暂停执行并向用户请示**，不得擅自拍板：
1. 变更已锁定的技术栈、核心依赖选型或 Monorepo 结构；
2. 扩大/修改 v1.0 MVP 范围（特别是触碰 `PROJECT_PLAN.md` Anti-Scope 列表）；
3. 涉及付费 API、第三方云服务采购、预算熔断阈值变更或生产环境部署操作；
4. 破坏性数据库 Schema 变更、数据删除或安全边界调整；
5. 执行 `git push` 到公开远端仓库或公开发布动作。
