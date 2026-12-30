# CodeGrill

[![CI](https://github.com/ZJY0108666/codegrill/actions/workflows/ci.yml/badge.svg)](https://github.com/ZJY0108666/codegrill/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/Node-%3E%3D20-339933?logo=node.js&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-12.30.1-F69220?logo=pnpm&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

**基于真实 GitHub 仓库的 AI 模拟面试工作台。**

输入你的目标岗位 JD 和 GitHub 仓库地址（支持公开库与按次授权的私有库），CodeGrill 会纯静态解析代码结构、依赖指纹与函数调用枢纽，结合大厂高频考点库对你代码里的真实实现进行 **4 / 6 / 8 轮真流式追问**，并输出《大厂高频考点命中图谱 + 职级与节奏点评 + 简历 STAR 改写建议》。

**快速导航**：[核心功能](#核心功能) · [5 分钟上手指南](#5-分钟上手指南) · [启动与部署](#启动与部署) · [环境变量](#环境变量速查) · [系统架构](#系统架构) · [目录结构](#目录结构) · [基准实测](#真实端到端基准实测2026-12-25) · [文档导航](#文档导航)

---

## 核心功能

### 1. 纯静态多语言解析 + 私有仓库安全接入
- **支持 6 大语言**：TypeScript / JavaScript、Python、Go、Java、Rust，并支持 Monorepo 子目录链接（`/tree/<branch>/<subpath>`）。
- **零代码执行**：只通过 GitHub REST API 拉取只读文本与目录树，绝不执行目标仓库的任何代码、安装或构建脚本；硬上限 `≤ 200MB` / `≤ 10,000` 文件。
- **私有仓库按次授权**：首页折叠面板支持传入只读 Fine-grained PAT（仅勾目标仓库 + `Contents: Read-only`），**仅在当次请求内存中用完即焚**，不落盘、不入日志、跳过公共缓存、并自动禁用该会话的公开分享链接。

### 2. 大厂高频考点引擎与双语面试风格
- **技术栈指纹 + 9 大栈考点库**：自动从清单文件与核心 import 提取技术栈指纹（区分运行时依赖与测试/构建工具），精准匹配 `hotspot-bank.ts` 覆盖的 9 大主流栈高频考点。
- **5 种大厂风格预设**：`通用大厂`、`字节（底层深挖）`、`阿里/美团（高并发与稳定性）`、`腾讯（基础与系统设计）`、`海外大厂英文面（faang_en，全程纯英文）`。
- **3 档职级校准**：`实习/校招`、`1–3 年`、`3–5 年资深`，动态校准追问深度与 Rubric 评分标准。
- **强制终局压测与复盘**：每场面试倒数第 2 轮固定为极端故障/10 倍流量推演（`stress_test`），最后一轮固定为踩坑复盘与架构演进（`retrospective`）。
- **练习模式 vs 真实沉浸模式**：支持可选的第 0 轮「30–60 秒项目开场自述」（也可一键跳过）；`realistic` 真实沉浸模式下隐藏过程打分、Rubric 与提示，面试官在每轮追问前先用 1 句自然口语承接你的回答，全部评分留到最终报告统一揭晓。

### 3. IDE 级双栏工作台与真流式追问
- **两段式真 LLM Token 流式输出**：首字即时流出，支持跨 Chunk 分隔符防泄漏与重试重置；每道问题和诊断盲区都经过后端代码证据存在性与行号校验。
- **Shiki 语法高亮侧栏**：按需注册 6 大语言暗色主题，支持证据行高亮、点击行号一键引用到回答草稿、以及挖空/遮罩记忆模式（Cloze）。
- **CodeMirror 6 双模代码实战**：JS/TS 仓库走浏览器隔离 Web Worker 沙箱实测；Python / Go / Java / Rust 仓库自动切换为基于当前源码的 Bug 修复 / 边界补全 / 重构题 + AI 逐行 Review。
- **语音与练习辅助**：内置浏览器语音听写（中间字幕实时预览 + 状态提示）、可选面试官 TTS 朗读（中英文自动切换、开口即打断）、3 分钟柔和参考计时器（记录 `durationSec`）、3 阶递进提示（不直接剧透答案）以及按会话与轮次隔离的本地草稿自动保存。

### 4. 可导出、可分享、可打印的诊断报告
- 提供免配置旗舰示例报告 **`/demo`**，无需填仓库或启动后端调用即可预览完整能力。
- 正式报告包含：**五维能力雷达图 + S–D 分级详情**、**大厂高频考点命中图谱**、**职级对标与表达节奏点评**、**弱项单题重练**、**一键复制简历 STAR 改写**、**Markdown 下载**与 **浅色高对比 A4 PDF 打印排版**（公开仓库报告额外支持只读分享链接 `/share/[id]`）。

---

## 5 分钟上手指南

1. **打开首页 `/` 或先看 `/demo`**：想先感受最终输出质量，直接点顶栏「示例报告」访问 `/demo`。
2. **填写仓库与目标 JD**：
   - 输入公开 GitHub 仓库（或点选首页示例仓库 `vercel/swr`、`pallets/flask`、`gin-gonic/gin`、`dtolnay/anyhow`）；
   - 如果是私有仓库，展开「私有仓库访问（选填）」，按指引填入只读 Fine-grained PAT；
   - 填入目标岗位 JD（≥ 20 字），并在紧凑配置条按需选择轮数（4 / 6 / 8）、公司风格、职级、模式（练习 / 真实沉浸）以及是否开启第 0 轮项目自述。
3. **（可选）第 0 轮 30–60 秒开场自述**：简述项目痛点与你负责的模块（支持语音口述或一键跳过），第 1 轮会顺着你的自述自然切入真实源码。
4. **进入双栏面试工作台**：
   - 桌面端左右独立滚动，窄屏可通过顶部 Tab 在「对话 / 代码证据 / 代码实战」间切换；
   - 点击右侧 Shiki 代码行号即可将源码位置引用进回答框；
   - 练习模式下可逐级展开 3 阶 Hint；开启右上角朗读开关 + 麦克风按钮即可免打字口述对话；
   - 随时可切到「代码实战」完成 JS/TS 沙箱测试或非 JS 代码 AI Review，并一键带入本轮作答。
5. **查看报告与复盘历史**：
   - 完成所有轮次（或至少作答 1 轮后提前结束）生成诊断报告；
   - 可针对薄弱轮次点击重练对比提分、一键复制中/英文 STAR 简历句子、下载 `.md`、或点击「打印 / 导出 PDF」保存为浅色 A4 文档；
   - 在 **`/history`** 按仓库检索与管理过往会话。

---

## 启动与部署

### 方式 A：本地极速体验（零 Docker、零 API Key）

适合第一次克隆仓库快速试用或二次开发。**不填 `LLM_API_KEY` 会自动运行确定性 Mock 模式，不花一分钱也能完整走完所有流程**；数据库与 Redis 本地均可留空（自动使用内存存储）。

**前置要求**：Node.js `>= 20`、`pnpm`（可通过 `corepack enable` 启用，锁版本 `12.30.1`）。

**macOS / Linux**：

```bash
git clone https://github.com/ZJY0108666/codegrill.git
cd codegrill
cp .env.example .env
pnpm install

# 终端 1：启动后端 API (http://localhost:3001)
pnpm dev:api

# 终端 2：启动前端 Web (http://localhost:3000)
pnpm dev:web
```

**Windows (PowerShell)**：

```powershell
git clone https://github.com/ZJY0108666/codegrill.git
cd codegrill
Copy-Item .env.example .env
pnpm install

# 终端 1：启动后端 API (http://localhost:3001)
pnpm dev:api

# 终端 2：启动前端 Web (http://localhost:3000)
pnpm dev:web
```

浏览器访问 `http://localhost:3000` 即可使用。

> **切换到真实大模型**：在 `.env` 中填入任意 OpenAI 兼容接口的 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_FAST_MODEL`、`LLM_STRONG_MODEL` 后重启后端即可（默认模板已适配 DeepSeek）。
> **需要本地数据库持久化**：可运行 `docker compose up -d` 启动本地 PostgreSQL + Redis，再执行 `pnpm --filter @codegrill/api exec prisma migrate deploy`。

### 方式 B：Windows 本地生产模式 & 桌面一键启动

克隆并构建一次后，可生成桌面快捷方式，随时双击启动/停止生产构建（自动守护端口、等待健康检查并弹出浏览器）：

```powershell
pnpm install
pnpm build
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/desktop/install-shortcuts.ps1
```

完成后桌面会出现两个快捷方式：
- **`CodeGrill-启动`**：自动在后台拉起 API (`:3001`) 与 Web (`:3000`) 并打开浏览器（重复双击幂等，不会起多份进程）；
- **`CodeGrill-停止`**：安全停止后台进程树与相关端口监听。

运行日志位于本地 `.runtime/`（已被 `.gitignore` 忽略）。

### 方式 C：Linux 云服务器 Docker Compose + Caddy 自动 HTTPS

适用于装有 Docker Engine 与 Docker Compose v2 的单机云服务器（建议 ≥ 2C2G）：

```bash
git clone https://github.com/ZJY0108666/codegrill.git
cd codegrill
cp .env.example .env
# 编辑 .env：修改 POSTGRES_PASSWORD、配置 CODEGRILL_DOMAIN 与 LLM_API_KEY
# 注意：同域反代下保持 NEXT_PUBLIC_API_URL=""，RUN_MIGRATIONS="true"

docker compose -f docker-compose.prod.yml up -d --build
```

完整上线步骤、防火墙配置、数据备份与 FAQ 排障见 **[`docs/deployment.md`](./docs/deployment.md)**。

---

## 环境变量速查

完整模板与注释见 [`.env.example`](./.env.example)。

| 变量 | 是否必填 | 默认值 | 说明 |
|---|---|---|---|
| `LLM_API_KEY` | 选填 | `""` | 留空自动进入零成本离线 Mock 模式；填入即切换真模型 |
| `LLM_BASE_URL` | 选填 | `https://api.deepseek.com/v1` | OpenAI 兼容接口地址 |
| `LLM_FAST_MODEL` | 选填 | `deepseek-chat` | 快模型（打分 / 摘要 / 降级兜底） |
| `LLM_STRONG_MODEL` | 选填 | `deepseek-reasoner` | 强模型（追问 / 诊断报告） |
| `GITHUB_TOKEN` | 选填 | `""` | 只读 PAT，将匿名 GitHub API 额度从 60 提升至 5,000 次/小时 |
| `DATABASE_URL` | 生产推荐 | — | PostgreSQL 连接串；本地留空降级内存（Docker 生产自动注入） |
| `REDIS_URL` | 生产必选 | — | Redis 连接串；生产故障时限流严格 fail-closed 返回 `503` |
| `API_PORT` | 选填 | `3001` | 后端监听端口 |
| `NEXT_PUBLIC_API_URL` | 选填 | `""` | **Docker+Caddy 同域反代务必留空**（走 `/api/*`）；本地未注入时自动默认 `http://localhost:3001` |
| `CORS_ORIGINS` | 跨域部署必填 | `""` | 生产前后端分域时填写允许的 Origin（英文逗号分隔） |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Docker 生产 | `codegrill` / 占位值 / `codegrill` | `docker-compose.prod.yml` 使用，上线前务必改密 |
| `CODEGRILL_DOMAIN` | Docker 生产 | `""` | 绑定域名后 Caddy 自动申请 HTTPS 证书；留空仅走 80 端口 |
| `RUN_MIGRATIONS` | Docker 生产 | `"true"` | API 容器启动时自动执行 `prisma migrate deploy` |
| `RATE_LIMIT_DAILY_IP` / `RATE_LIMIT_DAILY_GLOBAL` | 选填 | `5` / `200` | 每日单 IP / 全局面试会话创建上限 |

---

## 系统架构

```mermaid
flowchart LR
    U["用户浏览器"] --> C["Caddy (HTTPS / SSE flush_interval -1)"]
    C --> W["Next.js 15 Web (apps/web)"]
    C -->|"REST / SSE 真流式"| A["NestJS 11 API (apps/api)"]
    A --> PG[("PostgreSQL (Prisma + 30s 熔断恢复)")]
    A --> R[("Redis (缓存 / 原子限流)")]
    A --> GH["GitHub REST API (只读 / 私有 PAT 内存即焚)"]
    A --> AST["TS Compiler API / 多语言符号 & 技术栈指纹"]
    A --> LLM["OpenAI 兼容双模型路由 / Mock 降级"]
```

- **Monorepo**：`pnpm` workspace
- **前端 (`apps/web`)**：Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · Shiki (`shiki/core`) · CodeMirror 6 · Web Speech API / SpeechSynthesis
- **后端 (`apps/api`)**：NestJS 11 · TypeScript · Prisma 6 · ioredis · Zod
- **共享契约 (`packages/shared`)**：Zod Schema · URL SSRF 防护 · SSE 事件契约 · 标准错误码
- **工程与部署**：Docker Compose · Caddy · GitHub Actions CI · Vitest · ESLint · 密钥防泄漏扫描

---

## 目录结构

```text
codegrill/
├── apps/
│   ├── web/                  # Next.js 15 App Router 前端（工作台、报告、/demo、/history、/share）
│   └── api/                  # NestJS 11 后端（静态解析、考点库、流式追问、Prisma、Redis 限流）
├── packages/
│   └── shared/               # 前后端唯一共享 Zod Schema、DTO、SSRF 校验与错误码
├── deploy/
│   └── Caddyfile             # 生产 Caddy 反代配置（HTTPS、SSE 无缓冲、microphone=(self)）
├── docs/
│   ├── deployment.md         # 完整本地 / Windows 桌面 / Linux Docker 部署与排查指南
│   ├── api-contract.md       # REST / SSE 接口契约参考
│   ├── polish-plan.md        # P0 / P1 / P2 完整设计与施工记录
│   ├── v1-polish-plan.md     # 早期 v1.0 打磨记录
│   └── phase0-validation.md  # Phase 0 需求验证材料
├── scripts/
│   ├── desktop/              # Windows 桌面一键启动 / 停止 / 创建快捷方式脚本
│   ├── check-secrets.mjs     # 密钥防泄漏扫描脚本
│   ├── eval-benchmark.mjs    # 离线 / 实网端到端基准评测脚本
│   └── smoke-e2e.mjs         # HTTP 端到端冒烟测试脚本
├── docker-compose.yml        # 本地开发用 PostgreSQL + Redis
├── docker-compose.prod.yml   # 单机生产编排（PG + Redis + API + Web + Caddy）
└── .env.example              # 环境变量占位模板
```

### 常用工程命令

```bash
pnpm build          # 依次构建 shared → api → web
pnpm typecheck      # 全仓库 TypeScript 严格类型检查
pnpm lint           # ESLint 静态检查
pnpm check-secrets  # 扫描源码与暂存区疑似密钥
pnpm test           # 运行 shared / api / web 全部离线单元测试
pnpm verify         # 一键执行 typecheck + lint + check-secrets + test
pnpm smoke:e2e      # 启动临时 Mock API 跑通完整 HTTP E2E 冒烟
```

---

## 真实端到端基准实测（2026-12-25）

通过 `node scripts/eval-benchmark.mjs --mode=live --repo=<owner/repo>` 实测（`LLM_FAST_MODEL=deepseek-flash` / `LLM_STRONG_MODEL=deepseek-v4-pro`）：

| Language / Mode | Repo | Parse+T1 (ms) | T2+Eval (ms) | Files (raw→filtered) | RepoMap Tokens | Hubs Top1 | T1 Evidence OK | Eval | Follow-Up | Total Tokens |
|---|---|---:|---:|---|---:|---|---|---|---|---:|
| offline | `acme/bench` | 4,157 | — | 5→5 | 127 | `src/core/cache.ts` | `true` | — | `true` | 0 |
| JavaScript (live) | `expressjs/express` | 41,144 | 14,762 | 216→144 | 808 | `lib/utils.js` | `true` | `1/5` | `true` | 7,138 |
| TypeScript (live) | `vercel/swr` | 28,954 | 28,644 | 346→295 | 2,103 | `src/_internal/types.ts` | `true` | `2/5` | `true` | 11,393 |
| Go (live) | `gin-gonic/gin` | 20,388 | 14,117 | 134→105 | 3,896 | `codec/json/api.go` | `true` | `1/5` | `true` | 12,864 |

> **安全边界提醒**：外部仓库内容一律包裹在 `<untrusted_repo_content>` 标签内防 Prompt Injection；所有生成问题与诊断盲区均须通过文件/符号/行号确定性校验；禁止提交任何真实密钥到公开仓库（提交前请运行 `pnpm check-secrets`）。

---

## 文档导航

- [完整部署与运维指南 (`docs/deployment.md`)](./docs/deployment.md)
- [REST / SSE 接口契约 (`docs/api-contract.md`)](./docs/api-contract.md)
- [P0 / P1 / P2 体验与考点整改方案 (`docs/polish-plan.md`)](./docs/polish-plan.md)
- [工程规范与 AI 协作守则 (`AGENTS.md`)](./AGENTS.md)
- [产品与 MVP 边界 (`PROJECT_PLAN.md`)](./PROJECT_PLAN.md)
- [项目总路线图 (`ROADMAP.md`)](./ROADMAP.md)
