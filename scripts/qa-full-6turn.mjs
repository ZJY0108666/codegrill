import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';

// Load root .env locally (never print secrets)
try {
  process.loadEnvFile(path.resolve(process.cwd(), '.env'));
} catch {
  // Missing .env will fall back to mock mode
}

const PORT = 3198;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ENTRY = path.resolve(process.cwd(), 'apps/api/dist/main.js');
const CLIENT_ID = 'qa-full-6turn-client';
const REPO_URL = 'https://github.com/vercel/swr';

const CANDIDATE_ANSWERS = [
  '这里主要是按默认顺序调用，没有特别做异常捕获，出错直接抛出去。',
  '如果出现并发请求竞态，我会用请求 Key 做 in-flight 去重和版本时间戳校验，只允许最新一次响应写入缓存，并补充 AbortController 取消过期请求。',
  '我承认刚才没说清边界条件；具体来说应该在回调外层加 try/catch 和统一错误状态存储，同时设置重试退避上限避免无限风暴。',
  '如果数据量放大 100 倍，我会关注 Map/WeakMap 缓存淘汰策略、序列化开销以及订阅者通知节流，避免频繁触发组件重渲染。',
  '安全性方面主要是避免将外部不可信 Key 拼进原型链属性（如 __proto__），并对自定义 fetcher 的返回结构做运行时校验。',
  '单元测试我会先 mock fetcher 和时钟（fake timers），分别覆盖正常命中、并发去重、超时重试和组件卸载取消订阅四类场景。',
];

async function waitForHealth(timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return res.json();
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`API did not become healthy within ${timeoutMs}ms`);
}

async function readSseEvents(response) {
  const events = [];
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const dataLine = frame
        .split('\n')
        .find((line) => line.startsWith('data:'))
        ?.slice(5)
        .trim();
      if (!dataLine) continue;
      events.push(JSON.parse(dataLine));
    }
  }
  return events;
}

function assertNoRawJsonLeak(text, label) {
  const trimmed = String(text ?? '').trim();
  assert.ok(trimmed.length >= 10, `${label} is unexpectedly short`);
  assert.ok(
    !(trimmed.startsWith('{') && trimmed.endsWith('}')),
    `${label} leaked raw JSON: ${trimmed.slice(0, 120)}`,
  );
  assert.ok(!trimmed.includes('```json'), `${label} leaked markdown json fence`);
}

async function main() {
  const child = spawn(process.execPath, [ENTRY], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      API_PORT: String(PORT),
      DATABASE_URL: '',
      REDIS_URL: '',
      RATE_LIMIT_DAILY_IP: '20',
      RATE_LIMIT_DAILY_GLOBAL: '100',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
  });

  const globalStart = Date.now();
  try {
    const health = await waitForHealth();
    console.log(`[qa] API ready | llmMode=${health.llmMode} | version=${health.version}`);

    // 1. Create async job
    const jobStart = Date.now();
    const jobRes = await fetch(`${BASE_URL}/api/interviews/jobs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-codegrill-client-id': CLIENT_ID,
      },
      body: JSON.stringify({
        repoUrl: REPO_URL,
        targetRole: 'frontend',
        strictness: 'standard',
        maxTurns: 6,
        focusNote: '重点关注中间件链、缓存与请求去重实现',
        jdText:
          '负责前端核心架构设计与性能优化，深入理解 React Hooks、TypeScript 类型系统、并发请求去重与客户端缓存状态机。',
      }),
    });
    assert.equal(jobRes.status, 202, 'POST /api/interviews/jobs must return 202');
    const { jobId } = await jobRes.json();

    const jobStreamRes = await fetch(`${BASE_URL}/api/interviews/jobs/${jobId}/stream`);
    assert.equal(jobStreamRes.status, 200);
    const jobEvents = await readSseEvents(jobStreamRes);
    const jobStages = jobEvents.filter((e) => e.type === 'job_stage').map((e) => e.stage);
    const jobErr = jobEvents.find((e) => e.type === 'job_error');
    if (jobErr) {
      throw new Error(`Job failed: ${jobErr.code} — ${jobErr.message}`);
    }
    const jobDone = jobEvents.find((e) => e.type === 'job_completed');
    assert.ok(jobDone, 'Job SSE stream must emit job_completed');

    let session = jobDone.session;
    const jobMs = Date.now() - jobStart;
    console.log(
      `[qa] Job completed in ${jobMs}ms | stages=${jobStages.join(' -> ')} | hubsTop1=${session.repoAnalysis.importHubs[0]?.path ?? '-'} | repoMapTokens=${session.repoAnalysis.estimatedRepoMapTokens}`,
    );

    const turn1 = session.turns[0];
    assertNoRawJsonLeak(turn1.question, 'Turn 1 question');
    assert.ok(turn1.codeSlice && turn1.codeSlice.lines.length > 0, 'Turn 1 missing codeSlice');
    assert.ok(turn1.codeSlice.githubUrl.includes('#L'), 'Turn 1 missing GitHub line permalink');
    console.log(
      `  T1 [${turn1.evidence.filePath}::${turn1.evidence.symbolName} L${turn1.evidence.startLine}-L${turn1.evidence.endLine}] sliceLines=${turn1.codeSlice.lines.length}`,
    );

    // 2. Execute all 6 turns over real SSE stream
    const turnTimings = [];
    for (let i = 0; i < 6; i += 1) {
      const tStart = Date.now();
      const ansRes = await fetch(`${BASE_URL}/api/interviews/${session.id}/answer-stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-codegrill-client-id': CLIENT_ID,
        },
        body: JSON.stringify({ answer: CANDIDATE_ANSWERS[i] }),
      });
      assert.equal(ansRes.status, 200, `Turn ${i + 1} SSE HTTP status`);
      const events = await readSseEvents(ansRes);
      const errEvt = events.find((e) => e.type === 'error');
      if (errEvt) {
        throw new Error(`Turn ${i + 1} SSE error: ${errEvt.code} — ${errEvt.message}`);
      }

      const stages = events.filter((e) => e.type === 'stage').map((e) => e.stage);
      const evalEvt = events.find((e) => e.type === 'turn_evaluated');
      const chunks = events.filter((e) => e.type === 'turn_chunk').map((e) => e.delta).join('');
      const readyEvt = events.find((e) => e.type === 'turn_ready' || e.type === 'report_ready');
      assert.ok(readyEvt, `Turn ${i + 1} missing turn_ready/report_ready`);
      session = readyEvt.session;
      const elapsed = Date.now() - tStart;
      turnTimings.push(elapsed);

      if (i < 5) {
        const nextTurn = session.turns[session.turns.length - 1];
        assertNoRawJsonLeak(nextTurn.question, `Turn ${nextTurn.turnIndex} question`);
        assert.equal(chunks, nextTurn.question, `Turn ${nextTurn.turnIndex} SSE chunks mismatch`);
        assert.ok(nextTurn.codeSlice && nextTurn.codeSlice.lines.length > 0);
        console.log(
          `  T${i + 1}->T${nextTurn.turnIndex} ${elapsed}ms | eval=${evalEvt?.evaluation?.depthScore ?? '-'}/5 | followUp=${Boolean(nextTurn.isFollowUp)} | [${nextTurn.evidence.filePath}::${nextTurn.evidence.symbolName}] | tokens=${session.tokenUsed} | stages=${stages.join(',')}`,
        );
      } else {
        console.log(
          `  T6->REPORT ${elapsed}ms | eval=${evalEvt?.evaluation?.depthScore ?? '-'}/5 | totalTokens=${session.tokenUsed} | stages=${stages.join(',')}`,
        );
      }
    }

    // 3. Validate final report + exports + share + history
    assert.equal(session.status, 'COMPLETED');
    const report = session.report;
    assert.ok(report, 'Missing final report');
    assert.ok(report.overallScore >= 0 && report.overallScore <= 100);
    assert.ok(report.blindSpots.length >= 1);
    assert.ok(report.starRewrites.length >= 2);
    assert.ok(session.reportMarkdown && session.reportMarkdown.includes('CodeGrill'));

    const mdRes = await fetch(`${BASE_URL}/api/interviews/${session.id}/report.md`, {
      headers: { 'x-codegrill-client-id': CLIENT_ID },
    });
    assert.equal(mdRes.status, 200);
    const mdText = await mdRes.text();
    assert.ok(mdText.includes(report.summary));

    const shareRes = await fetch(`${BASE_URL}/api/share/${session.id}`);
    assert.equal(shareRes.status, 200);
    const shareBody = await shareRes.json();
    assert.equal('jdText' in shareBody, false, 'Share payload MUST NOT leak jdText');

    const histRes = await fetch(`${BASE_URL}/api/interviews`, {
      headers: { 'x-codegrill-client-id': CLIENT_ID },
    });
    assert.equal(histRes.status, 200);
    const histBody = await histRes.json();
    assert.ok(
      histBody.some((item) => item.id === session.id && item.overallScore === report.overallScore),
      'History endpoint must include completed session with overallScore',
    );

    const totalMs = Date.now() - globalStart;
    console.log('\n=== FULL 6-TURN QA SUMMARY ===');
    console.log(`Status: PASS | LLM Mode: ${session.llmMode}`);
    console.log(`Total Wall Time: ${(totalMs / 1000).toFixed(1)}s | Job+T1: ${(jobMs / 1000).toFixed(1)}s | Turns ms: [${turnTimings.join(', ')}]`);
    console.log(`Total Tokens: ${session.tokenUsed}`);
    console.log(`Overall Score: ${report.overallScore}/100 | Dimensions: ${JSON.stringify(report.dimensions ?? null)}`);
    console.log(`Blind Spots: ${report.blindSpots.length} | ZH STAR: ${report.starRewrites.length} | EN STAR: ${report.englishStarRewrites?.length ?? 0}`);
    console.log(`Sample Blind Spot: [${report.blindSpots[0].severity}] ${report.blindSpots[0].title} (${report.blindSpots[0].evidence.filePath}::${report.blindSpots[0].evidence.symbolName})`);
    console.log(`Sample STAR: ${report.starRewrites[0].markdown}`);
  } catch (err) {
    console.error('[qa-full-6turn] FAILED:', err instanceof Error ? err.message : String(err));
    if (stderrBuf) {
      console.error('[qa-full-6turn] API stderr:', stderrBuf.slice(0, 600));
    }
    process.exitCode = 1;
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 2_000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

void main();
