# CodeGrill 单机生产部署指南

本指南适用于一台装有 Docker Engine 与 Docker Compose v2 的 Linux 云服务器（建议 ≥ 2C2G）。

## 1. 准备环境变量

```bash
git clone https://github.com/ZJY0108666/codegrill.git
cd codegrill
cp .env.example .env
```

编辑 `.env`，重点配置：
- `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`（务必修改默认密码）
- `CODEGRILL_DOMAIN`（你的域名，Caddy 会自动申请 HTTPS 证书；仅 IP 测试可留空走 80 端口）
- `NEXT_PUBLIC_API_URL`（同域经 Caddy 反代时留空即可，自动请求 `/api/*`）
- `GITHUB_TOKEN`（推荐配置只读 PAT，将 GitHub API 配额从 60 提升至 5,000 次/小时）
- `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_FAST_MODEL` / `LLM_STRONG_MODEL`（不填 `LLM_API_KEY` 时自动以离线 Mock 模式运行）
- `RATE_LIMIT_DAILY_IP` / `RATE_LIMIT_DAILY_GLOBAL`（生产环境 Redis 故障时严格 **fail-closed** 返回 503，防止账单失控）

## 2. 一键构建并启动

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

查看服务状态与日志：

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api
```

## 3. 上线冒烟验收清单

1. 访问 `https://<你的域名>/api/health` 应返回 `{"status":"ok",...}`；
2. 打开首页，点击示例仓库 `vercel/swr` 并发起 6 轮模拟面试，验证第 1 轮返回真实 `src/...` 代码证据；
3. 提交回答并观察 SSE 逐字流式追问（验证 Caddy `flush_interval -1` 未缓冲）；
4. 完成第 6 轮回答后，验证诊断报告、STAR 改写与 `.md` 下载正常；
5. 连续创建超过 `RATE_LIMIT_DAILY_IP` 次会话，确认返回 HTTP `429` 限流提示。
