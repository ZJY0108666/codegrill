import type { ChallengeTestCase } from '@codegrill/shared';

export interface SandboxCaseResult {
  name: string;
  args: unknown[];
  expected: unknown;
  actual: unknown;
  passed: boolean;
  error?: string;
  logs: string[];
  durationMs: number;
}

export interface SandboxRunResult {
  passedCount: number;
  totalCount: number;
  allPassed: boolean;
  totalDurationMs: number;
  compileError?: string;
  timedOut?: boolean;
  cases: SandboxCaseResult[];
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) {
    return true;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
    if (!deepEqual(objA[key], objB[key])) return false;
  }
  return true;
}

export function formatSandboxValue(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'function') return '[Function]';
  if (typeof value === 'string') return JSON.stringify(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function buildWorkerSource(): string {
  return `
    function deepEqual(a, b) {
      if (Object.is(a, b)) return true;
      if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) return true;
      if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
      if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
        for (var i = 0; i < a.length; i += 1) {
          if (!deepEqual(a[i], b[i])) return false;
        }
        return true;
      }
      var keysA = Object.keys(a);
      var keysB = Object.keys(b);
      if (keysA.length !== keysB.length) return false;
      for (var j = 0; j < keysA.length; j += 1) {
        var k = keysA[j];
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        if (!deepEqual(a[k], b[k])) return false;
      }
      return true;
    }

    function safeClone(value) {
      if (value === undefined) return null;
      if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' || value === null) return value;
      try {
        return JSON.parse(JSON.stringify(value));
      } catch (e) {
        return String(value);
      }
    }

    self.onmessage = function (event) {
      var payload = event.data || {};
      var code = String(payload.code || '');
      var fnName = String(payload.functionName || '');
      var tests = Array.isArray(payload.tests) ? payload.tests : [];
      var activeLogs = [];
      var sandboxConsole = {
        log: function () {
          var parts = [];
          for (var i = 0; i < arguments.length; i += 1) {
            var item = arguments[i];
            try {
              parts.push(typeof item === 'string' ? item : JSON.stringify(item));
            } catch (e) {
              parts.push(String(item));
            }
          }
          if (activeLogs.length < 30) activeLogs.push(parts.join(' '));
        },
        warn: function () { sandboxConsole.log.apply(null, arguments); },
        error: function () { sandboxConsole.log.apply(null, arguments); }
      };

      if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(fnName)) {
        self.postMessage({
          passedCount: 0,
          totalCount: tests.length,
          allPassed: false,
          totalDurationMs: 0,
          compileError: '非法函数名：' + fnName,
          cases: []
        });
        return;
      }

      var targetFn;
      try {
        var factory = new Function('console', '"use strict";\\n' + code + '\\n;return typeof ' + fnName + ' === "function" ? ' + fnName + ' : undefined;');
        targetFn = factory(sandboxConsole);
      } catch (err) {
        self.postMessage({
          passedCount: 0,
          totalCount: tests.length,
          allPassed: false,
          totalDurationMs: 0,
          compileError: err && err.message ? err.message : String(err),
          cases: []
        });
        return;
      }

      if (typeof targetFn !== 'function') {
        self.postMessage({
          passedCount: 0,
          totalCount: tests.length,
          allPassed: false,
          totalDurationMs: 0,
          compileError: '未找到函数 ' + fnName + '，请保留顶层 function ' + fnName + '(...) 声明。',
          cases: []
        });
        return;
      }

      var results = [];
      var passedCount = 0;
      var totalStart = performance.now();

      for (var t = 0; t < tests.length; t += 1) {
        var tc = tests[t];
        activeLogs = [];
        var clonedArgs;
        try {
          clonedArgs = JSON.parse(JSON.stringify(tc.args || []));
        } catch (e) {
          clonedArgs = tc.args || [];
        }
        var t0 = performance.now();
        try {
          var actual = targetFn.apply(null, clonedArgs);
          var dt = Math.max(0, performance.now() - t0);
          var passed = deepEqual(actual, tc.expected);
          if (passed) passedCount += 1;
          results.push({
            name: tc.name,
            args: tc.args,
            expected: tc.expected,
            actual: actual === undefined ? '__CG_UNDEFINED__' : safeClone(actual),
            passed: passed,
            logs: activeLogs.slice(),
            durationMs: Math.round(dt * 100) / 100
          });
        } catch (err) {
          var dtErr = Math.max(0, performance.now() - t0);
          results.push({
            name: tc.name,
            args: tc.args,
            expected: tc.expected,
            actual: '__CG_UNDEFINED__',
            passed: false,
            error: err && err.message ? err.message : String(err),
            logs: activeLogs.slice(),
            durationMs: Math.round(dtErr * 100) / 100
          });
        }
      }

      var totalDt = Math.max(0, performance.now() - totalStart);
      self.postMessage({
        passedCount: passedCount,
        totalCount: tests.length,
        allPassed: tests.length > 0 && passedCount === tests.length,
        totalDurationMs: Math.round(totalDt * 100) / 100,
        cases: results
      });
    };
  `;
}

export function runChallengeInSandbox(
  code: string,
  functionName: string,
  tests: ChallengeTestCase[],
  timeoutMs = 2_000,
): Promise<SandboxRunResult> {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return Promise.resolve({
      passedCount: 0,
      totalCount: tests.length,
      allPassed: false,
      totalDurationMs: 0,
      compileError: '当前环境不支持浏览器 Web Worker 沙箱。',
      cases: [],
    });
  }

  const workerSource = buildWorkerSource();
  const blob = new Blob([workerSource], { type: 'application/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  const worker = new Worker(blobUrl);

  return new Promise<SandboxRunResult>((resolve) => {
    let settled = false;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve({
        passedCount: 0,
        totalCount: tests.length,
        allPassed: false,
        totalDurationMs: timeoutMs,
        timedOut: true,
        compileError: `执行超时（>${timeoutMs}ms），可能存在死循环或复杂度过高。`,
        cases: [],
      });
    }, timeoutMs);

    worker.onmessage = (event: MessageEvent<SandboxRunResult>) => {
      const raw = event.data;
      cleanup();
      const cases = (raw.cases ?? []).map((c) => ({
        ...c,
        actual: c.actual === '__CG_UNDEFINED__' ? undefined : c.actual,
      }));
      resolve({ ...raw, cases });
    };

    worker.onerror = (event) => {
      cleanup();
      resolve({
        passedCount: 0,
        totalCount: tests.length,
        allPassed: false,
        totalDurationMs: 0,
        compileError: event.message || '沙箱执行出现未捕获异常。',
        cases: [],
      });
    };

    worker.postMessage({ code, functionName, tests });
  });
}
