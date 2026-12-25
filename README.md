# CodeGrill

**基于真实公开 GitHub 仓库的硬核 AI 模拟面试官。**

输入目标岗位 JD 与公开 GitHub 仓库链接，静态解析仓库结构、依赖清单与 AST 骨架，针对你代码里的真实实现进行 6 轮追问拷打，并输出《面试盲区诊断 + 简历 STAR 改写建议》。

> **当前状态**：`Phase 0`（需求验证与 Monorepo 工程脚手架已完成；代码静态解析与多轮追问引擎将在 Phase 1–2 接入）。

## 系统架构

```mermaid
flowchart LR
    U["用户浏览器"] --> W["Next.js Web (apps/web)"]
    W -->|"REST / SSE 流式"| A["NestJS API (apps/api)"]
    A --> PG[("PostgreSQL (Prisma)")]
    A --> R[("Redis (缓存 / 限流 / BullMQ)")]
    R --> Q["解析 Worker"]
    Q --> GH["GitHub API (Trees & Blobs)"]
    Q --> TS["Tree-sitter AST"]
    A --> LLM["OpenAI 兼容双模型路由"]
```

## 技术栈

- **Monorepo**：`pnpm` workspace
- **前端 (`apps/web`)**：Next.js (App Router) · React · TypeScript · Tailwind CSS
- **后端 (`apps/api`)**：NestJS · TypeScript · Prisma · BullMQ
- **共享契约 (`packages/shared`)**：Zod Schema · DTO · 标准错误码
- **数据与缓存**：PostgreSQL · Redis
- **部署形态**：Docker Compose + Caddy/Nginx 自动 HTTPS

## 目录结构

```text
codegrill/
├── apps/
│   ├── web/            # Next.js 前端
│   └── api/            # NestJS 后端 & Prisma Schema
├── packages/
│   └── shared/         # 前后端共享 Zod Schema / URL 安全校验 / 错误码
├── docs/               # Phase 0 需求验证材料与设计文档
├── scripts/            # 密钥防泄漏扫描等工程脚本
├── docker-compose.yml  # 本地 PostgreSQL + Redis
├── ROADMAP.md          # P0 / P1 总路线图
├── PROJECT_PLAN.md     # MVP 边界、里程碑与风控预案
└── AGENTS.md           # 工程规范与质量门禁（唯一源头）
```

## 本地快速启动

```bash
# 1. 复制环境变量模板（按需填入密钥，切勿提交 .env）
cp .env.example .env

# 2. 启动 PostgreSQL 与 Redis（需安装 Docker）
docker compose up -d

# 3. 安装依赖并运行全套检查
pnpm install
pnpm build
pnpm verify
```

## 文档导航

- [项目总路线图 (`ROADMAP.md`)](./ROADMAP.md)
- [产品与 MVP 计划 (`PROJECT_PLAN.md`)](./PROJECT_PLAN.md)
- [工程规范与质量门禁 (`AGENTS.md`)](./AGENTS.md)
- [Phase 0 需求验证材料 (`docs/phase0-validation.md`)](./docs/phase0-validation.md)
