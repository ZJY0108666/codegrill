# CodeGrill API Contract Reference

Base URL: `/api` (default local API: `http://localhost:3001/api`; same-origin reverse proxy in Docker Compose: `/api`)

All JSON request bodies are limited to **64 KB** (`app.useBodyParser('json', { limit: '64kb' })`).

## 1. Common Headers

| Header | Direction | Description |
|---|---|---|
| `Content-Type` | Request / Response | `application/json` for REST, `text/event-stream; charset=utf-8` for SSE, `text/markdown; charset=utf-8` for report export. |
| `x-codegrill-client-id` | Request (optional) | Anonymous browser client identifier; SHA-256 hashed server-side before persistence, listing (`GET /api/interviews`), ownership enforcement on `/api/interviews/:id...`, and deletion (`DELETE /api/interviews/:id`). Public `/api/share/:id` reports omit this check. |
| `x-github-token` | Request (optional) | Ephemeral read-only GitHub Fine-grained PAT for analyzing private repositories. Held strictly in request memory, **never logged or persisted**, never echoed in error messages, and bypasses shared `RepoCacheService`. |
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
| `INVALID_REPO_URL` | `400` / `403` / `404` | Invalid URL/body parameters, forbidden action (e.g., sharing a private repo report), or session not found. |
| `REPO_TOO_LARGE` | `413` / `422` | Repository exceeds size (`204,800 KB` / 200 MB) or file count (`10,000`) hard gates. |
| `UNSUPPORTED_REPO` | `422` | Empty or documentation-only repository with no analyzable source files. |
| `GITHUB_RATE_LIMITED` | `429` / `503` | Upstream GitHub API quota exhausted. |
| `QUOTA_EXCEEDED` | `429` / `503` | Local daily IP/global quota exceeded (`429`), or Redis unavailable in production fail-closed mode (`503`). |
| `SESSION_BUSY` | `409` | Overlapping concurrent submission on the same interview session ID. |
| `SESSION_INVALID_STATE` | `409` | Invalid session lifecycle transition (e.g., exporting `report.md` or sharing before completion, answering/finishing an already-completed session). |
| `PAYLOAD_TOO_LARGE` | `413` | Request body exceeds `64 KB`. |
| `NOT_FOUND` | `404` | Missing route, session, ownership mismatch, or expired async job ID. |
| `EVIDENCE_VERIFICATION_FAILED` | `422` | LLM citation failed deterministic file/symbol/line verification. |
| `INTERNAL_ERROR` | `500` | Unhandled server error. |

## 3. Rate Limiting

All rate-limit counters use atomic Redis Lua `INCR` + conditional `EXPIRE` (86,400 s TTL) with SHA-256 hashed IP keys (falling back to `INCR` + `EXPIRE` for simplified clients). In `production`, missing or failing Redis triggers **fail-closed** (`503 QUOTA_EXCEEDED`) to protect LLM and GitHub API budgets. In `development`/`test`, counters fall back to bounded process memory (max 10,000 entries).

| Bucket | Endpoints | Default Per-IP / Day | Default Global / Day | Redis Key Pattern |
|---|---|---:|---:|---|
| Interview | `POST /api/interviews`, `POST /api/interviews/jobs` | `RATE_LIMIT_DAILY_IP` (default `5`) | `RATE_LIMIT_DAILY_GLOBAL` (default `200`) | `codegrill:quota:ip:{date}:{ipHash}`, `codegrill:quota:global:{date}` |
| Analyze | `POST /api/repos/analyze` | `RATE_LIMIT_DAILY_IP * 4` (default `20`) | `RATE_LIMIT_DAILY_GLOBAL * 4` (default `800`) | `codegrill:quota:analyze:ip:{date}:{ipHash}`, `codegrill:quota:analyze:global:{date}` |
| Session Action | `POST /api/interviews/:id/(intro|intro-stream|answer|answer-stream|finish)` and `POST /api/interviews/:id/turns/:turnIndex/(retry|challenge|challenge/review|hint)` | `RATE_LIMIT_DAILY_IP * 24` (default `120`) | `RATE_LIMIT_DAILY_GLOBAL * 24` (default `4,800`) | `codegrill:quota:action:ip:{date}:{ipHash}`, `codegrill:quota:action:global:{date}` |

Question generation model tier is configurable via `LLM_QUESTION_TIER` (`auto` default: `'strong'` for `stress_test` rounds and `pressure` strictness, `'fast'` for standard turns and retries; or explicit `fast` / `strong`).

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
- **Headers**: Optional `x-github-token` (Fine-grained PAT for private repos; bypasses shared cache).
- **Status**: `200 OK`
- **Body** (`AnalyzeRepoRequestSchema`):
  - `repoUrl`: GitHub `https://github.com/<owner>/<repo>` URL or Monorepo subdirectory `https://github.com/<owner>/<repo>/tree/<branch>/<subpath>` (strictly blocks non-HTTPS, credentials, ports, query/hash smuggling, path traversal `..`).
  - `jdText`: `20..8000` chars.
  - `targetRole`: `'frontend' | 'backend' | 'fullstack'`.
- **Response**: `RepoAnalysisResult` (metadata, shallowest-depth manifests up to 6, import hub graph, `techStackFingerprints[]`, scored `indexedFiles` with 1-based symbols across TS/JS/Python/Go/Java/Rust, `isPrivateRepo`, and hard-capped `<= 4,000`-token `repoMap`).

---

### Interview Sessions

#### `GET /api/interviews`
- **Headers**: `x-codegrill-client-id` (returns `[]` if omitted).
- **Query**: `repo` (optional filter).
- **Status**: `200 OK`
- **Response**: `InterviewSessionSummary[]` (includes optional `companyStyle`, `seniority`, `interviewMode`, `isPrivateRepo`, `overallScore`).

#### `POST /api/interviews`
- **Guard**: `RateLimitGuard` (Interview bucket).
- **Headers**: Optional `x-codegrill-client-id`, optional `x-github-token` (private repos).
- **Status**: `201 Created`
- **Body** (`CreateInterviewRequestSchema`):
  - `repoUrl`, `jdText`, `targetRole`
  - `strictness`: `'gentle' | 'standard' | 'pressure'` (default `'standard'`)
  - `maxTurns`: `4 | 6 | 8` (default `6`)
  - `focusNote`: `0..500` chars (optional)
  - `companyStyle`: `'general' | 'bytedance' | 'ali_meituan' | 'tencent' | 'faang_en'` (default `'general'`)
  - `seniority`: `'intern' | 'junior' | 'senior'` (default `'junior'`)
  - `interviewMode`: `'practice' | 'realistic'` (default `'practice'`)
  - `introPitch`: `0..1000` chars (optional)
  - `enableIntroRound`: `boolean` (default `false`; if `true` and no `introPitch` supplied, creates session awaiting Round 0 before generating Turn 1)
- **Response**: `InterviewSessionState` (includes `matchedHotspots`, `blueprint` with `stress_test` on penultimate round and `retrospective` on final round, `isPrivateRepo`, and Turn 1 question when not awaiting Round 0).

#### `POST /api/interviews/jobs`
- **Guard**: `RateLimitGuard` (Interview bucket).
- **Headers**: Optional `x-codegrill-client-id`, optional `x-github-token`.
- **Status**: `202 Accepted`
- **Body**: Same as `POST /api/interviews`.
- **Response**: `{ "jobId": "<uuid>" }`.

#### `GET /api/interviews/jobs/:jobId`
- **Status**: `200 OK` (`404 NOT_FOUND` if missing or expired).
- **Response**: `InterviewJobSnapshot` (`jobId`, `status`: `'running' | 'completed' | 'failed'`, `stages[]`, optional `sessionId`, optional `error`, `updatedAt`). Used for seamless recovery after page refresh during analysis.

#### `GET /api/interviews/jobs/:jobId/stream` (SSE)
- Streams real-time analysis funnel progress events for an async interview creation job; replays cached stages/result if the job already completed.
- Sends `: keepalive\n\n` heartbeat comment frames every **10 seconds**; timer and subscription are cleared on `req.on('close')` or job end.
- **Event types** (`SseJobEvent`):
  - `job_stage`: `{ type, stage, message, elapsedMs, stats? }`
  - `job_completed`: `{ type, sessionId, session }`
  - `job_error`: `{ type, code, message }`

#### `GET /api/interviews/:id`
- **Status**: `200 OK`
- **Response**: Full `InterviewSessionState` (`404` if missing).

#### `DELETE /api/interviews/:id`
- **Headers**: `x-codegrill-client-id` (required; must match session owner hash).
- **Status**: `200 OK` (`404 NOT_FOUND` if missing or client header absent/mismatched).
- **Response**: `{ "deleted": true }`.

#### `POST /api/interviews/:id/intro`
- **Status**: `200 OK`
- **Body** (`SubmitIntroPitchRequestSchema`): `{ "introPitch": "<10..1000 chars>", "skip"?: false }` or `{ "skip": true }`.
- Submits or skips optional Round-0 project intro pitch and generates Turn 1 grounded in the candidate's described module (isolated inside `<untrusted_repo_content>`).
- **Response**: Updated `InterviewSessionState`.

#### `POST /api/interviews/:id/intro-stream` (SSE)
- **Status**: `200 OK`
- **Body**: Same as `POST /api/interviews/:id/intro`.
- Streams Turn 1 generation via `SseInterviewEvent` (`stage`, `turn_chunk`, `turn_chunk_reset`, `turn_ready`, `error`) with 10-second `: keepalive\n\n` heartbeats.

#### `POST /api/interviews/:id/answer`
- **Status**: `200 OK`
- **Body** (`SubmitAnswerRequestSchema`): `{ "answer": "<5..4000 chars>", "durationSec"?: <int 0..3600> }`.
- **Concurrency**: Protected by per-session in-process lock (`409 SESSION_BUSY` on overlap).
- **Response**: Updated `InterviewSessionState` (persists `durationSec` on `InterviewTurnRecord`; evaluated turns include optional granular 4-bar `rubric` out of 100).

#### `POST /api/interviews/:id/answer-stream` (SSE)
- **Status**: `200 OK`
- **Body**: Same as `POST /api/interviews/:id/answer`.
- **Headers**: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`.
- **Streaming Protocol**: Uses true two-stage LLM token streaming (plain-text question + delimiter guard + metadata JSON), avoiding full-turn buffering or delimiter leakage. If verification triggers a retry, emits `turn_chunk_reset` so clients clear partial text before re-streaming.
- **Realistic Mode Behavior**: When `session.interviewMode === 'realistic'`, `turn_evaluated` is suppressed during active rounds so scoring and rubric details remain hidden until the final diagnostic report.
- **Heartbeat**: Emits `: keepalive\n\n` every **10 seconds**; cleaned up on `req.on('close')` and in `finally`.
- **Event types** (`SseInterviewEvent`):
  - `stage`: `{ type, stage, message }` (`evaluating_answer` | `selecting_evidence` | `generating_question` | `verifying_evidence` | `generating_report`)
  - `turn_evaluated`: `{ type, turnIndex, evaluation }` (omitted in `realistic` mode)
  - `turn_chunk`: `{ type, turnIndex, delta }`
  - `turn_chunk_reset`: `{ type, turnIndex }`
  - `turn_ready`: `{ type, session }`
  - `report_ready`: `{ type, session }`
  - `error`: `{ type, code, message }`

#### `POST /api/interviews/:id/finish`
- **Status**: `200 OK`
- Ends an active interview early and generates the verified diagnostic report (`dimensionDetails` with `S/A/B/C/D` grades, `hotspotCoverage`, `seniorityBenchmark` with pace/duration analysis, `starRewrites`, and optional `englishStarRewrites`).
- Requires at least 1 answered turn (`409` otherwise) and shares the per-session concurrency lock (`409 SESSION_BUSY`).

#### `POST /api/interviews/:id/turns/:turnIndex/hint`
- **Status**: `200 OK`
- **Response**: `TurnHintResponse` (`{ turnIndex, hints: { level1, level2, level3 }, cached }`).
- Returns 3-level progressive non-spoiler hints (direction → code-line clue → answer structure) cached per turn.

#### `POST /api/interviews/:id/turns/:turnIndex/retry`
- **Status**: `200 OK`
- **Body** (`SubmitAnswerRequestSchema`): `{ "answer": "<5..4000 chars>", "durationSec"?: <int 0..3600> }`.
- Re-evaluates a specific turn with the new practice answer, appends to `turn.practiceAttempts` (keeps latest 5), and returns `{ turnIndex, previousEvaluation?, attempt, deltaTotalScore?, deltaDepthScore?, session }`.
- Shares the per-session concurrency lock (`409 SESSION_BUSY`).

#### `POST /api/interviews/:id/turns/:turnIndex/challenge`
- **Status**: `200 OK`
- **Body** (`GenerateChallengeRequestSchema`, optional): `{ "preferBank": boolean }`.
- **Language-routed dual mode** (`CodeChallenge`):
  - **`sandbox` mode (JS/TS)**: Self-contained pure-JS/TS coding challenge (`functionName`, `starterCode`, `referenceSolution`, `tests`, `hint`, `source: 'llm' | 'bank'`) executed exclusively inside an isolated browser Web Worker (`2,000 ms` timeout).
  - **`review` mode (Python / Go / Java / Rust / other)**: Source-grounded bug-fix / edge-hardening / refactor task (`taskType`, `filePath`, `symbolName`, `starterCode`, `referenceSolution`, `checklist`, `hint`). Never falls back to JS bank questions.
- **Zero server-side execution**: No user or repository code is ever executed on the API server.

#### `POST /api/interviews/:id/turns/:turnIndex/challenge/review`
- **Status**: `200 OK`
- **Body** (`ReviewChallengeRequestSchema`): `{ "code": "<10..6000 chars>" }`.
- Performs structured AI/heuristic code review for `review`-mode challenges and returns `CodeChallengeReviewResult`:
  - `verdict`: `'pass' | 'partial' | 'needs_work'`
  - `score`: `0..100`
  - `summary`: concise evaluation summary
  - `checks[]`: correctness, edge cases, idiomatic/perf pass/fail breakdown
  - `lineNotes[]`: optional line-level notes (`issue | suggestion | praise`)
  - `improvements[]`: actionable next steps
  - `source`: `'llm' | 'heuristic'`

#### `GET /api/interviews/:id/report.md`
- **Status**: `200 OK` (`Content-Type: text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="codegrill-<owner>-<repo>.md"`).
- Includes `hotspotCoverage` and `seniorityBenchmark` sections when present (pure English when `companyStyle === 'faang_en'`).
- Returns `409` if session has not completed yet.

---

### Public Sharing

#### `GET /api/share/:id`
- **Status**: `200 OK`
- **Response**: Sanitized `SharedReportPayload` (**strips `jdText` and user raw answers**).
- Returns **`403`** if the session originated from a private repository (`isPrivateRepo: true`), `409` if incomplete, `404` if missing.

## 5. Security & Reliability Guarantees

- **Zero code execution**: External repository contents and submitted challenge code are never cloned to disk, installed, or executed on the server.
- **Private repo isolation**: `x-github-token` is strictly request-scoped in memory, never logged or stored, bypasses shared repo cache, and disables `/api/share/:id`.
- **Prompt-injection isolation**: Untrusted code, README excerpts, JD text, Round-0 intro pitch, and user answers are wrapped inside `<untrusted_repo_content>` tags with highest-priority system rules.
- **Deterministic evidence verification**: Every generated question and report blind spot must pass `verifyCodeEvidence` (file exists, symbol matches, `1 <= startLine <= endLine <= lineCount`).
- **Database resilience**: `SessionStoreService` uses a circuit breaker (`3` consecutive transient failures → `30 s` cooldown → automatic recovery probe) with structured JSON warnings (redacting DB URLs) instead of silently latching to in-memory mode permanently.
- **Model resilience**: Live generation strips Markdown code fences before `JSON.parse`, retries once with `strong → fast` model fallback, and falls back to indexed evidence only if both verified attempts fail.
- **Backward compatibility**: All P1/P2 schema additions (`companyStyle`, `seniority`, `interviewMode`, `introPitch`, `durationSec`, `isPrivateRepo`, `techStackFingerprints`, `matchedHotspots`, `hotspotCoverage`, `seniorityBenchmark`) are optional or defaulted so legacy sessions and `/share/[id]` remain fully readable.
