# Phase 0 需求验证与测试样本包

> 在全面投入 Phase 1–2 开发前，用 1~2 天验证真实求职者痛点，并锁定 5 个跨语言公开仓库作为解析器基准样本。

---

## 一、 可直接发布的验证文案

### 版本 A：小红书 / 校内群（轻松直观）

**标题**：做了个专门拷打你 GitHub 代码的 AI 面试官，敢来测吗？

准备春招/实习的同学，你有没有遇到过：
市面上的 AI 模拟面试全是通用八股文，贴了简历问出来的问题千篇一律，根本不会去看你项目到底怎么写的。

我打算做一个免费工具 **CodeGrill**：
1. 贴入**目标岗位 JD** + 你的**公开 GitHub 仓库链接**
2. 它先静态读完你的目录结构、依赖和核心源码（**不运行你的代码，安全只读**）
3. 像真实二面面试官一样，**直接指着你某一个文件、某一个函数追问 6 轮**
4. 结束给一份《**代码面试盲区诊断 + 2~3 条可直接粘贴的简历 STAR 改写**》

目前正在做 MVP，想找第一批求职/在读同学内测。
觉得刚需的评论区扣个「**蹲**」+ 你的方向（前端/后端/全栈/AI），上线我第一时间发体验链接！

---

### 版本 B：V2EX / 掘金（偏工程向）

**标题**：打算做一个“基于真实 GitHub 仓库代码的 AI 模拟面试官”，来验证下是否真刚需

现在的 AI 模拟面试工具大多停留在“背八股”或“只看简历文本”，真到了技术面，面试官往往是打开你的项目问实现细节、并发、缓存、异常边界和架构取舍。

计划用 **Next.js + NestJS + PostgreSQL + Redis + Tree-sitter** 开源做一个工具（CodeGrill）：
- **四级漏斗剪裁**：Git Trees 拉取 → 过滤噪音 → JD 关键词/清单打分选 Top 10–15 核心文件 → AST 骨架生成 Repo Map（≤4k tokens）
- **证据强校验防幻觉**：要求 LLM 每次追问必须输出真实存在的 `filePath` / `symbolName` / `startLine-endLine`，后端强校验存在性，杜绝编造函数名拷打
- **安全边界**：纯静态只读解析、严禁执行仓库任何代码、URL 白名单防 SSRF、`<untrusted_repo_content>` 防 Prompt Injection

想听听大家两个问题：
1. 你会愿意把公开学习项目丢进去被拷打 6 轮吗？
2. 相比“盲区诊断 + 简历 STAR 改写”，你更希望报告里看到什么？

---

## 二、 反馈收集与验证 Checklist

- [ ] 发布到至少 2 个渠道（小红书 / V2EX / 掘金 / 学校计算机专业群）
- [ ] 记录 48 小时内数据：浏览量 / 评论数 / 明确“求链接/蹲内测”人数（目标 **≥ 15~20 条有效反馈**）
- [ ] 汇总用户最关心的 Top 3 担忧（例如：隐私/额度/私有仓支持/语言覆盖）
- [ ] 若出现强烈方向性建议，先更新 `PROJECT_PLAN.md` 并确认后再推进 Phase 1

---

## 三、 Phase 1 基准测试用 5 个公开仓库样本（跨语言）

选择原则：体积均 ≤ 50MB、文件数 ≤ 3,000、结构清晰、代表真实全栈/后端/前端/Python/Go 常见工程。

| # | 语言 / 方向 | 推荐测试仓库 | 考察重点 |
|---|---|---|---|
| 1 | **TypeScript / 前端** | `https://github.com/vercel/swr` | TS 泛型、缓存状态机、Hook 源码解析 |
| 2 | **TypeScript / 后端** | `https://github.com/nestjs/nest`（注：较大，Phase 1 可先用官方示例 `https://github.com/expressjs/express` 或轻量 NestJS starter） | 路由中间件、错误处理、JS/TS AST 提取 |
| 3 | **Python / 后端** | `https://github.com/pallets/flask` | 装饰器路由、WSGI 核心、Python AST 骨架 |
| 4 | **Go / 后端** | `https://github.com/gin-gonic/gin` | 中间件链、路由树、Go 结构体与接口提取 |
| 5 | **Java / 后端** | `https://github.com/spring-guides/gs-rest-service` | Spring Boot Controller、Gradle/Maven 清单识别 |

> **说明**：第 2 项在 Phase 1 实际压测前会用 GitHub Metadata API 确认文件数与体积均在 `maxSizeKb: 51200` / `maxFiles: 3000` 门禁内；`expressjs/express` 是轻巧的 Node 后端样本，非常适合快速回归。
