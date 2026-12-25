# CLAUDE.md — CodeGrill

> 本文件是 Claude Code 的入口指引。**完整且唯一的工程规范权威源头在 [`AGENTS.md`](./AGENTS.md)**，请先完整阅读后再执行任何开发或文档改动。

## 核心文档导航
- 总路线图（P0 / P1）：[`ROADMAP.md`](./ROADMAP.md)
- P0 产品计划与 MVP 边界：[`PROJECT_PLAN.md`](./PROJECT_PLAN.md)
- 工程规范与质量门禁：[`AGENTS.md`](./AGENTS.md)

## 5 条不可违反的红线（速查）
1. **严格按计划推进**：当前仅推进 P0（CodeGrill）；P1（合同与 Offer 风险条款扫描器）仅保留在 `ROADMAP.md`，禁止立项或写代码。
2. **绝不触碰 Anti-Scope**：v1.0 不做私有仓 OAuth、语音/数字人、多仓库、ZIP 上传、支付、后台管理或向量库。
3. **绝对零密钥与外部代码零执行**：公开仓库禁止硬编码任何密钥；禁止对被分析仓库执行任何安装/构建/脚本命令。
4. **Commit 前全绿门禁**：写代码阶段每次 commit 前必须通过 `pnpm typecheck`、`pnpm lint`、`pnpm check-secrets`、`pnpm test`。
5. **大决策与 Push 必确认**：涉及技术栈变更、范围变更、付费/预算/部署、安全边界调整或执行 `git push` 前，必须先向用户确认。
