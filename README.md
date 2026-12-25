# CodeGrill

[![CI](https://github.com/ZJY0108666/codegrill/actions/workflows/ci.yml/badge.svg)](https://github.com/ZJY0108666/codegrill/actions/workflows/ci.yml)

**基于真实公开 GitHub 仓库的硬核 AI 模拟面试官。**

输入目标岗位 JD 与公开 GitHub 仓库链接，静态解析仓库结构、依赖清单与 AST 骨架，针对你代码里的真实实现进行 6 轮流式追问拷打，并输出《面试盲区诊断 + 简历 STAR 改写建议》。

> **当前状态**：`v1.0 Engineering Complete`（Phase 0–3 + Sprint 1–4 工程全部完成，已通过 **JavaScript / TypeScript / Go** 三语言真实 GitHub + DeepSeek 端到端实测与自动化 HTTP E2E 冒烟）。

## 真实端到端基准实测（2026-12-25）

通过 `node scripts/eval-benchmark.mjs --mode=live --repo=<owner/repo>` 实测（`LLM_FAST_MODEL=deepseek-flash` / `LLM_STRONG_MODEL=deepseek-v4-pro`）：

| Language / Mode | Repo | Parse+T1 (ms) | T2+Eval (ms) | Files (raw→filtered) | RepoMap Tokens | Hubs Top1 | T1 Evidence OK | Eval | Follow-Up | Total Tokens |
|---|---|---:|---:|---|---:|---|---|---|---|---:|
| offline | `acme/bench` | 4,157 | — | 5→5 | 127 | `src/core/cache.ts` | `true` | — | `true` | 0 |
| JavaScript (live) | `expressjs/express` | 41,144 | 14,762 | 216→144 | 808 | `lib/utils.js` | `true` | `1/5` | `true` | 7,138 |
| TypeScript (live) | `vercel/swr` | 28,954 | 28,644 | 346→295 | 2,103 | `src/_internal/types.ts` | `true` | `2/5` | `true` | 11,393 |
| Go (live) | `gin-gonic/gin` | 20,388 | 14,117 | 134→105 | 3,896 | `codec/json/api.go` | `true` | `1/5` | `true` | 12,864 |

> 实测结论：**3/3 跨语言真实仓库首轮代码证据校验通过率 100%**，Repo Map 全部控制在 `≤ 4,000 tokens` 硬上限内；面对敷衍回答时，均触发 `follow_up` 连环深挖并准确指出真实源码位置（如 Express `lib/application.js::tryRender`、SWR `withMiddleware`、Gin `tree.go::addRoute` 的通配符冲突检测）。

## 核心特性

1. **四级漏斗静态解析（零代码执行）**：严格 `https://github.com/<owner>/<repo>` 白名单防 SSRF，硬限制 `≤ 50MB` / `≤ 3,000` 文件；通过 GitHub REST API 拉取 Git Trees，结合中英文工程关键词打分精选 Top 12 核心文件，提取 TS/JS（官方 Compiler API）及 Python/Go/Java 结构符号并硬裁剪 `Repo Map ≤ 4k tokens`。
2. **代码证据强校验防幻觉**：要求 LLM 每道追问与诊断盲区都绑定真实的 `filePath` / `symbolName` / `startLine-endLine`；后端强校验存在性与行号范围，失败自动带错重试 1 次，仍失败则确定性回退至真实索引符号。
3. **防 Prompt Injection 与双模 LLM 路由**：所有外部源码均隔离在 `<untrusted_repo_content>` 标签内；支持 OpenAI 兼容双模型路由（配置 `LLM_API_KEY` 即启用真实模型），未配置 Key 时自动运行确定性 Mock 模式供零成本本地演示。
4. **生产级成本熔断与部署**：内置 `RateLimitGuard`（Redis `INCR` + `EXPIRE` 原子计数，生产环境 Redis 故障时严格 **fail-closed** 保护账单）；附完整 Dockerfiles、Caddy SSE 无缓冲反代配置与 GitHub Actions CI。

## 系统架构

```mermaid
flowchart LR
    U["用户浏览器"] --> C["Caddy (HTTPS / SSE flush_interval -1)"]
    C --> W["Next.js Web (apps/web)"]
    C -->|"REST / SSE 流式"| A["NestJS API (apps/api)"]
    A --> PG[("PostgreSQL (Prisma Schema)")]
    A --> R[("Redis (缓存 / 原子限流)")]
    A --> GH["GitHub REST API (只读)"]
    A --> AST["TS Compiler API / 多语言符号提取"]
    A --> LLM["OpenAI 兼容双模型路由 / Mock 降级"]
```

## 技术栈

- **Monorepo**：`pnpm` workspace
- **前端 (`apps/web`)**：Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS
- **后端 (`apps/api`)**：NestJS 11 · TypeScript · Prisma · ioredis · Zod
- **共享契约 (`packages/shared`)**：Zod Schema · URL SSRF 防护 · SSE 事件契约 · 标准错误码
- **部署与工程化**：Docker Compose · Caddy · GitHub Actions CI · Vitest · ESLint · 密钥防泄漏扫描

## 本地快速启动

```bash
# 1. 复制环境变量模板（不填 LLM_API_KEY 也能跑通完整 6 轮离线 Mock 流程）
cp .env.example .env

# 2. 安装依赖
pnpm install

# 3. 运行全套构建、质量门禁与自动化 HTTP E2E 冒烟
pnpm build
pnpm verify
pnpm smoke:e2e

# 4. 分别启动后端（3001）与前端（3000）
pnpm dev:api
pnpm dev:web
```

生产环境单机 Docker 部署见 [`docs/deployment.md`](./docs/deployment.md)。

## 文档导航

- [项目总路线图 (`ROADMAP.md`)](./ROADMAP.md)
- [产品与 MVP 计划 (`PROJECT_PLAN.md`)](./PROJECT_PLAN.md)
- [工程规范与质量门禁 (`AGENTS.md`)](./AGENTS.md)
- [单机生产部署指南 (`docs/deployment.md`)](./docs/deployment.md)
- [Phase 0 需求验证材料 (`docs/phase0-validation.md`)](./docs/phase0-validation.md)
