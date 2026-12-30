# CodeGrill 完整部署与运维指南

本文档覆盖 CodeGrill 的全部三种运行方式：**本地开发 / 持久化**、**Windows 本地生产 + 桌面一键快捷方式**、以及 **Linux 云服务器单机 Docker Compose + Caddy 自动 HTTPS 生产部署**。

---

## 1. 部署方案对比

| 方案 | 适用场景 | 是否需要 Docker | 数据持久化 | HTTPS / 麦克风 |
|---|---|---|---|---|
| **本地开发模式** | 零成本试玩、二开调试 | 可选（默认内存降级） | 可选 PG + Redis | `http://localhost:3000` 可直接用麦克风 |
| **Windows 桌面一键启动** | 个人日常随时打开练习 | 可选（默认内存降级） | 可选 PG + Redis | `http://localhost:3000` 可直接用麦克风 |
| **Linux 单机 Docker Compose** | 公网部署、团队/个人远程使用 | 必须（Compose v2） | 内置 PG 16 + Redis 7 卷持久化 | 绑定域名后 Caddy 自动 HTTPS |

---

## 2. 前置条件与关键环境变量

### 基础环境
- **本地开发 / 桌面启动**：Node.js `>= 20`、`pnpm`（锁版本 `12.30.1`，可执行 `corepack enable` 启用）。
- **Linux 单机生产**：Docker Engine + Docker Compose v2，服务器建议配置 `≥ 2C2G`，开放入站端口 `80` / `443`。

### 环境变量核心说明
先从模板复制 `.env`：

```bash
cp .env.example .env
```

关键字段含义：
- **LLM 路由（Mock vs Live）**：`LLM_API_KEY` 留空即运行零成本离线 Mock 模式；填入 OpenAI 兼容接口的 Key 后重启自动切换真模型（模板默认为 DeepSeek：`LLM_BASE_URL="https://api.deepseek.com/v1"`、`LLM_FAST_MODEL="deepseek-chat"`、`LLM_STRONG_MODEL="deepseek-reasoner"`）。
- **GitHub API**：`GITHUB_TOKEN` 选填；建议生产环境填入只读 PAT，将 GitHub API 配额从 60 次/小时提升至 5,000 次/小时。私有仓库也可由用户在首页按次输入 Fine-grained PAT（仅内存使用，不落盘）。
- **数据库与缓存**：
  - 本地开发或个人体验留空 `DATABASE_URL` / `REDIS_URL` 时，后端自动降级为内存存储与内存限流；
  - 生产环境（`NODE_ENV=production`）下，`REDIS_URL` 故障时限流器严格 **fail-closed** 返回 HTTP `503` 防止账单失控；
  - `SessionStoreService` 内置 30s 冷却熔断与自动探活恢复，不会因为单次数据库抖动永久锁死在内存模式。
- **前端 API 地址（`NEXT_PUBLIC_API_URL`）**：
  - **Docker Compose + Caddy 同域反代部署时必须保持留空 `""`**（浏览器会自动向同域 `/api/*` 发起请求，避免硬编码 `localhost`）；
  - 本地开发或桌面模式未注入该变量时，前端会自动默认连接 `http://localhost:3001`；
  - 前后端分开域名部署时，才填写完整后端域名（例如 `https://api.example.com`），并在后端同步配置 `CORS_ORIGINS`。

---

## 3. 方案一：本地开发与本地持久化

### 3.1 零依赖极速启动（Mock / Live LLM）

```bash
pnpm install
# 终端 1：后端 API (http://localhost:3001)
pnpm dev:api
# 终端 2：前端 Web (http://localhost:3000)
pnpm dev:web
```

### 3.2 启用本地 PostgreSQL + Redis 持久化（可选）

如果希望跨重启保留历史面试记录：

```bash
# 启动本地 PostgreSQL 16 和 Redis 7（docker-compose.yml）
docker compose up -d

# 确认 .env 中已保留本地 DATABASE_URL 和 REDIS_URL，然后执行数据库迁移
pnpm --filter @codegrill/api exec prisma migrate deploy

# 启动前后端
pnpm dev:api
pnpm dev:web
```

---

## 4. 方案二：Windows 本地生产模式与桌面一键快捷方式

适合在个人 Windows 电脑上平时随时双击调用，无需每次开终端敲命令：

```powershell
# 1. 复制环境变量模板（如尚未创建 .env）
Copy-Item .env.example .env

# 2. 安装依赖并构建生产包
pnpm install
pnpm build

# 3. 自动在当前用户桌面生成两个快捷方式（无硬编码路径）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/desktop/install-shortcuts.ps1
```

桌面将生成：
- **`CodeGrill-启动.lnk`**：调用 `scripts/desktop/start-codegrill.ps1`；若尚未构建会自动跑 `pnpm build`，自动默认注入本地 `CORS_ORIGINS="http://localhost:3000,http://127.0.0.1:3000"`，在后台拉起 `apps/api/dist/main.js`（`:3001`）与 `next start -p 3000`（`:3000`），轮询健康检查通过后自动打开浏览器。重复点击幂等。
- **`CodeGrill-停止.lnk`**：调用 `scripts/desktop/stop-codegrill.ps1`；根据 `.runtime/pids.json` 停止进程树，并对 `3000` / `3001` 端口执行仅限命令行匹配 `codegrill` 的安全清理。

### 查看本地运行日志
后台启动的输出与错误日志保存在 `.runtime/`（已被 `.gitignore` 忽略）：
- `.runtime/api.log` / `.runtime/api.err.log`
- `.runtime/web.log` / `.runtime/web.err.log`

---

## 5. 方案三：Linux 云服务器 Docker Compose + Caddy 自动 HTTPS 生产部署

### 5.1 准备配置

```bash
git clone https://github.com/ZJY0108666/codegrill.git
cd codegrill
cp .env.example .env
```

编辑 `.env`，**务必确认以下生产项**：
- `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`：**务必修改默认密码**；
- `CODEGRILL_DOMAIN`：填写已解析到本机 IP 的域名（如 `codegrill.example.com`），Caddy 会自动申请并续期 HTTPS 证书；仅 IP 测试可留空走 `80` 端口；
- `RUN_MIGRATIONS="true"`：API 容器启动前自动执行 `prisma migrate deploy` 完成首次建表与后续迁移；
- `NEXT_PUBLIC_API_URL=""`：保持留空，所有浏览器请求经 Caddy 同域反代至 `api:3001`（同时 `docker-compose.prod.yml` 已为 `web` 容器注入 `INTERNAL_API_URL=http://api:3001`，确保 `/share/[id]` SSR 元数据直连后端容器）；
- `GITHUB_TOKEN`：推荐配置只读 PAT；
- `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_FAST_MODEL` / `LLM_STRONG_MODEL`：按所选模型填写；
- `RATE_LIMIT_DAILY_IP` / `RATE_LIMIT_DAILY_GLOBAL`：按预算设置每日上限。

> 若使用云服务器安全组，请放行入站 TCP **`80`** 与 **`443`** 端口；不要直接把 `5432`（PostgreSQL）和 `6379`（Redis）暴露到公网（`docker-compose.prod.yml` 默认未映射这两个端口）。

### 5.2 构建并启动

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

检查服务健康与日志：

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api
docker compose -f docker-compose.prod.yml logs -f caddy
```

### 5.3 日常升级与数据库备份

**拉取最新代码并滚动重建**：

```bash
git pull origin main
docker compose -f docker-compose.prod.yml up -d --build
```

**备份 PostgreSQL 数据库**：

```bash
# 导出（确保读取 .env 中的 POSTGRES_USER / POSTGRES_DB）
docker compose -f docker-compose.prod.yml exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup-$(date +%Y%m%d).sql
```

**恢复 PostgreSQL 数据库**：

```bash
cat backup-20261230.sql | docker compose -f docker-compose.prod.yml exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'
```

---

## 6. 上线冒烟验收清单与常见问题排查（FAQ）

### 上线冒烟验收清单
1. 访问 `https://<你的域名>/api/health` 返回 HTTP `200` 且包含 `"status":"ok"` 与正确的 `llmMode`；
2. 访问首页，点击 `vercel/swr` 示例仓库并发起 4 或 6 轮面试，验证第 1 轮返回真实 `src/...` 代码证据与 Shiki 语法高亮；
3. 提交回答，观察追问是否**逐字真流式输出**（验证 Caddy `flush_interval -1` 未缓冲）；
4. 完成后确认五维雷达图、高频考点命中图谱、职级与节奏点评、STAR 改写复制、`.md` 下载与 A4 打印排版均正常；
5. 连续创建超过 `RATE_LIMIT_DAILY_IP` 次会话，确认返回 HTTP `429` 限流提示。

### 常见问题排查

- **Q1：浏览器报错 CORS 被拦截或 `Failed to fetch`**
  - 若使用 Caddy 同域部署：确认 `.env` 中 `NEXT_PUBLIC_API_URL=""` 且重建了 `web` 镜像（该变量在 Next.js 构建阶段内联）。
  - 若前后端分开域名：确认后端 `.env` 的 `CORS_ORIGINS` 包含前端完整域名（含协议 `https://`，无尾部斜杠）。
- **Q2：流式追问不是逐字输出，而是一大段突然出现**
  - 检查是否在 Caddy 之前又套了一层 Nginx / CDN 代理并开启了响应缓冲。`deploy/Caddyfile` 已配置 `flush_interval -1`；若前置 Nginx，请对 `/api/*` 增加 `proxy_buffering off;`。
- **Q3：点击「语音口述」没反应或提示权限被拒绝**
  - 浏览器安全策略规定：**Web Speech 麦克风仅在 `https://` 或 `http://localhost` 下可用**；使用纯 HTTP 公网 IP 访问会被浏览器禁用麦克风。请绑定域名启用 Caddy 自动 HTTPS。
  - 项目已在 `next.config.ts`、`apps/api/src/main.ts` 和 `deploy/Caddyfile` 统一配置 `Permissions-Policy: camera=(), microphone=(self), geolocation=()`。
- **Q4：分析公开仓库频繁报错触发 GitHub 限流**
  - 匿名请求每小时仅 60 次。请在 `.env` 配置只读 `GITHUB_TOKEN` 后重启 `api` 服务，配额提升至 5,000 次/小时。
- **Q5：分析私有仓库报 `401` 或 `403`**
  - `401`：Fine-grained PAT 已过期、粘贴有空格或被吊销，请重新生成；
  - `403`：创建 Token 时未选中目标仓库或缺少 `Repository permissions → Contents: Read-only` 权限。
- **Q6：生产环境发起面试直接返回 HTTP `503 QUOTA_EXCEEDED`**
  - 这是生产环境的 **fail-closed 成本熔断保护**：当 `NODE_ENV=production` 且 Redis 不可达时，后端会拒绝创建新会话以防账单失控。请执行 `docker compose -f docker-compose.prod.yml ps` 与 `logs redis` 检查 Redis 容器健康状态。
