# CodeGrill API Contract Reference

Base URL: `/api` (default local API: `http://localhost:3001/api`)

All JSON request bodies are limited to **64 KB** (`app.useBodyParser('json', { limit: '64kb' })`).

## 1. Common Headers

| Header | Direction | Description |
|---|---|---|
| `Content-Type` | Request / Response | `application/json` for REST, `text/event-stream; charset=utf-8` for SSE, `text/markdown; charset=utf-8` for report export. |
| `x-codegrill-client-id` | Request (optional) | Anonymous browser client identifier; SHA-256 hashed server-side before persistence or listing (`GET /api/interviews`). |
| `x-request-id` | Request / Response | Distributed trace ID echoed back on every response and included in error envelopes. |
| `x-forwarded-for` / `x-real-ip` | Request (proxy) | Used by rate-limit guards to compute SHA-256 IP bucket hashes (raw IP is never stored). |

### Security Response Headers

Every API response includes:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(self), geolocation=()`
- `X-Powered-By` disabled.

## 2. Unified Error Envelope

All non-2xx REST responses return `ApiErrorPayload`:

```json
{
  "code": "INVALID_REPO_URL",
  "message": "仅支持标准格式：https://github.com/<owner>/<repo>",
  "requestId": "req-uuid",
  "timestamp": "2026-12-25T12:00:00.000Z",
  "details": {}
}
```

### Error Codes (`@codegrill/shared` → `ErrorCode`)

| Code | Typical HTTP Status | Description |
|---|---:|---|
| `INVALID_REPO_URL` | `400` / `404` | Invalid URL/body parameters, or session not found. |
| `REPO_TOO_LARGE` | `413` / `422` | Repository exceeds size (`204,800 KB` / 200 MB) or file count (`10,000`) hard gates. |
| `UNSUPPORTED_REPO` | `422` | Empty or documentation-only repository with no analyzable source files. |
| `GITHUB_RATE_LIMITED` | `429` / `503` | Upstream GitHub API quota exhausted. |
| `QUOTA_EXCEEDED` | `429` / `503` | Local daily IP/global quota exceeded (`429`), or Redis unavailable in production fail-closed mode (`503`). |
| `SESSION_BUSY` | `409` | Overlapping concurrent submission on the same interview session ID. |
| `PAYLOAD_TOO_LARGE` | `413` | Request body exceeds `64 KB`. |
| `NOT_FOUND` | `404` | Missing route or expired async job ID. |
| `EVIDENCE_VERIFICATION_FAILED` | `422` | LLM citation failed deterministic file/symbol/line verification. |
| `INTERNAL_ERROR` | `500` / `409` | Unhandled server error or invalid session lifecycle transition. |

## 3. Rate Limiting

All rate-limit counters use atomic Redis `INCR` + `EXPIRE` (86,400 s TTL) with SHA-256 hashed IP keys. In `production`, missing or failing Redis triggers **fail-closed** (`503 QUOTA_EXCEEDED`) to protect LLM and GitHub API budgets. In `development`/`test`, counters fall back to process memory.

| Bucket | Endpoints | Default Per-IP / Day | Default Global / Day | Redis Key Pattern |
|---|---|---:|---:|---|
| Interview | `POST /api/interviews`, `POST /api/interviews/jobs` | `RATE_LIMIT_DAILY_IP` (default `5`) | `RATE_LIMIT_DAILY_GLOBAL` (default `200`) | `codegrill:quota:ip:{date}:{ipHash}`, `codegrill:quota:global:{date}` |
| Analyze | `POST /api/repos/analyze` | `RATE_LIMIT_DAILY_IP * 4` (default `20`) | `RATE_LIMIT_DAILY_GLOBAL * 4` (default `800`) | `codegrill:quota:analyze:ip:{date}:{ipHash}`, `codegrill:quota:analyze:global:{date}` |

## 4. Endpoints

### Health & Observability

#### `GET /api/health`
Returns liveness status, active `llmMode` (`live` | `mock`), uptime, and telemetry snapshot (session counts, token usage, evidence retry/fallback counts, rate-limit blocks).

#### `GET /api/health/ready`
Lightweight container readiness probe returning `{ "ready": true, "service": "codegrill-api", "timestamp": "..." }`.

---

### Repository Analysis

#### `POST /api/repos/analyze`
- **Guard**: `AnalyzeRateLimitGuard` (`429` / `503 QUOTA_EXCEEDED`).
- **Status**: `200 OK`
- **Body** (`AnalyzeRepoRequestSchema`):
  - `repoUrl`: Public `https://github.com/<owner>/<repo>` URL or Monorepo subdirectory `https://github.com/<owner>/<repo>/tree/<branch>/<subpath>` (strictly blocks non-HTTPS, credentials, ports, query/hash smuggling, path traversal `..`).
  - `jdText`: `20..8000` chars.
  - `targetRole`: `'frontend' | 'backend' | 'fullstack'`.
- **Response**: `RepoAnalysisResult` (metadata, shallowest-depth manifests up to 6, import hub graph, scored `indexedFiles` with 1-based symbols across TS/JS/Python/Go/Java/Rust, and hard-capped `<= 4,000`-token `repoMap`).

---

### Interview Sessions

#### `GET /api/interviews`
- **Headers**: `x-codegrill-client-id` (returns `[]` if omitted).
- **Query**: `repo` (optional filter).
- **Status**: `200 OK`
- **Response**: `InterviewSessionSummary[]`.

#### `POST /api/interviews`
- **Guard**: `RateLimitGuard` (Interview bucket).
- **Status**: `201 Created`
- **Body** (`CreateInterviewRequestSchema`): `repoUrl`, `jdText`, `targetRole`, `strictness` (`gentle | standard | pressure`, default `standard`), `maxTurns` (`4 | 6 | 8`, default `6`), `focusNote` (`0..500` chars, optional).
- **Response**: `InterviewSessionState` (includes verified Turn 1 question and `codeSlice`).

#### `POST /api/interviews/jobs`
- **Guard**: `RateLimitGuard` (Interview bucket).
- **Status**: `202 Accepted`
- **Body**: Same as `POST /api/interviews`.
- **Response**: `{ "jobId": "<uuid>" }`.

#### `GET /api/interviews/jobs/:jobId/stream` (SSE)
- Streams real-time analysis funnel progress events for an async interview creation job.
- Sends `: keepalive\n\n` heartbeat comment frames every **10 seconds**; timer and subscription are cleared on `req.on('close')` or job end.
- **Event types** (`SseJobEvent`):
  - `job_stage`: `{ type, stage, message, elapsedMs, stats? }`
  - `job_completed`: `{ type, sessionId, session }`
  - `job_error`: `{ type, code, message }`

#### `GET /api/interviews/:id`
- **Status**: `200 OK`
- **Response**: Full `InterviewSessionState` (`404` if missing).

#### `POST /api/interviews/:id/answer`
- **Status**: `200 OK`
- **Body** (`SubmitAnswerRequestSchema`): `{ "answer": "<5..4000 chars>" }`.
- **Concurrency**: Protected by per-session in-process lock (`409 SESSION_BUSY` on overlap).
- **Response**: Updated `InterviewSessionState` (each evaluated turn includes optional granular 4-bar `rubric` out of 100).

#### `POST /api/interviews/:id/finish`
- **Status**: `200 OK`
- Ends an active interview early and generates the verified diagnostic report (`dimensionDetails` with `S/A/B/C/D` grades, evidence turns, rationales, and improvement tips).
- Requires at least 1 answered turn (`409` otherwise) and shares the per-session concurrency lock (`409 SESSION_BUSY`).

#### `POST /api/interviews/:id/turns/:turnIndex/retry`
- **Status**: `200 OK`
- **Body** (`SubmitAnswerRequestSchema`): `{ "answer": "<5..4000 chars>" }`.
- Re-evaluates a specific turn with the new practice answer, appends to `turn.practiceAttempts` (keeps latest 5), and returns `{ turnIndex, previousEvaluation?, attempt, deltaTotalScore?, deltaDepthScore?, session }`.
- Shares the per-session concurrency lock (`409 SESSION_BUSY`).

#### `POST /api/interviews/:id/turns/:turnIndex/challenge`
- **Status**: `200 OK`
- **Body** (`GenerateChallengeRequestSchema`, optional): `{ "preferBank": boolean }`.
- Returns a self-contained pure-JavaScript coding challenge (`CodeChallenge`: `title`, `description`, `functionName`, `starterCode`, `referenceSolution`, `tests`, `hint`, `source: 'llm' | 'bank'`) inspired by the turn's code evidence.
- **Zero server-side execution**: Challenges execute exclusively inside an isolated browser Web Worker sandbox with timeout termination (`2,000 ms`).
- Cached per turn when generated with `preferBank: false`; falls back cleanly to the built-in verified bank on timeout or invalid LLM schema.

#### `POST /api/interviews/:id/answer-stream` (SSE)
- **Status**: `200 OK`
- **Body**: Same as `POST /api/interviews/:id/answer`.
- **Headers**: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`.
- **Heartbeat**: Emits `: keepalive\n\n` every **10 seconds**; cleaned up on `req.on('close')` and in `finally`.
- **Event types** (`SseInterviewEvent`):
  - `stage`: `{ type, stage, message }` (`evaluating_answer` | `selecting_evidence` | `generating_question` | `verifying_evidence` | `generating_report`)
  - `turn_evaluated`: `{ type, turnIndex, evaluation }`
  - `turn_chunk`: `{ type, turnIndex, delta }`
  - `turn_ready`: `{ type, session }`
  - `report_ready`: `{ type, session }`
  - `error`: `{ type, code, message }`

#### `GET /api/interviews/:id/report.md`
- **Status**: `200 OK` (`Content-Type: text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="codegrill-<owner>-<repo>.md"`).
- Returns `409` if session has not completed yet.

---

### Public Sharing

#### `GET /api/share/:id`
- **Status**: `200 OK`
- **Response**: Sanitized `SharedReportPayload` (**strips `jdText` and user raw answers**). Returns `409` if session is incomplete, `404` if missing.

## 5. Security & Reliability Guarantees

- **Zero code execution**: External repository contents are never cloned to disk, installed, or executed; all analysis operates purely on GitHub API text blobs.
- **Prompt-injection isolation**: All untrusted code, README excerpts, JD text, and user answers are wrapped inside `<untrusted_repo_content>` tags with explicit highest-priority system rules.
- **Deterministic evidence verification**: Every generated question and report blind spot must pass `verifyCodeEvidence` (file exists, symbol matches, `1 <= startLine <= endLine <= lineCount`).
- **Model resilience**: Live generation strips Markdown code fences before `JSON.parse`, retries once with `strong → fast` model fallback (`deepseek-v4-pro` → `deepseek-flash`), and falls back to indexed evidence only if both verified attempts fail.
- **Rotation**: On `next_topic` turns, prompt context prioritizes top 2 indexed files not yet visited in `session.turns`.
