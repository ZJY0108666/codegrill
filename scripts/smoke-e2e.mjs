import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';

const PORT = 3199;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ENTRY = path.resolve(process.cwd(), 'apps/api/dist/main.js');

async function waitForHealth(timeoutMs = 12_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return res;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`API did not become healthy within ${timeoutMs}ms`);
}

async function main() {
  const child = spawn(process.execPath, [ENTRY], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      API_PORT: String(PORT),
      LLM_API_KEY: '',
      DATABASE_URL: '',
      REDIS_URL: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
  });

  try {
    // 1. Health endpoint + x-request-id header + telemetry snapshot
    const healthRes = await waitForHealth();
    assert.equal(healthRes.status, 200, 'health should return 200');
    const reqId = healthRes.headers.get('x-request-id');
    assert.ok(reqId && reqId.length >= 6, 'health should return x-request-id header');
    const healthBody = await healthRes.json();
    assert.equal(healthBody.status, 'ok');
    assert.equal(healthBody.service, 'codegrill-api');
    assert.equal(healthBody.llmMode, 'mock');
    assert.ok(healthBody.telemetry && typeof healthBody.telemetry.sessionsCreated === 'number');

    // 2. SSRF allowlist rejection
    const ssrfRes = await fetch(`${BASE_URL}/api/repos/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoUrl: 'https://127.0.0.1/internal/repo',
        targetRole: 'backend',
        jdText: '负责后端服务架构设计、并发控制与安全边界校验。',
      }),
    });
    assert.equal(ssrfRes.status, 400, 'SSRF URL must return 400');
    const ssrfBody = await ssrfRes.json();
    assert.equal(ssrfBody.code, 'INVALID_REPO_URL');

    // 3. History endpoint (empty without matching clientId)
    const listRes = await fetch(`${BASE_URL}/api/interviews`);
    assert.equal(listRes.status, 200, 'history list should return 200');
    assert.deepEqual(await listRes.json(), []);

    // 4. Share endpoint for missing session
    const shareRes = await fetch(`${BASE_URL}/api/share/nonexistent-id`);
    assert.equal(shareRes.status, 404, 'missing share report must return 404');

    console.log('[smoke-e2e] All 4 HTTP/security/observability smoke checks passed.');
  } catch (err) {
    console.error('[smoke-e2e] Failed:', err instanceof Error ? err.message : String(err));
    if (stderrBuf) {
      console.error('[smoke-e2e] API stderr:', stderrBuf.slice(0, 500));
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
