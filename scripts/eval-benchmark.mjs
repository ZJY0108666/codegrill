import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// Load root .env if present (never log secrets)
try {
  process.loadEnvFile(path.resolve(process.cwd(), '.env'));
} catch {
  // Missing .env is fine in offline mode
}

const args = process.argv.slice(2);
const modeArg = args.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'offline';
const repoArg = args.find((a) => a.startsWith('--repo='))?.split('=')[1] ?? 'expressjs/express';

const { RepoAnalyzerService } = require(
  path.resolve(process.cwd(), 'apps/api/dist/modules/repo-analyzer/repo-analyzer.service.js'),
);
const { RepoCacheService } = require(
  path.resolve(process.cwd(), 'apps/api/dist/modules/repo-analyzer/repo-cache.service.js'),
);
const { GitHubClientService } = require(
  path.resolve(process.cwd(), 'apps/api/dist/modules/repo-analyzer/github-client.service.js'),
);
const { InterviewService } = require(
  path.resolve(process.cwd(), 'apps/api/dist/modules/interview/interview.service.js'),
);
const { LlmClientService } = require(
  path.resolve(process.cwd(), 'apps/api/dist/modules/interview/llm-client.service.js'),
);
const { SessionStoreService } = require(
  path.resolve(process.cwd(), 'apps/api/dist/modules/interview/session-store.service.js'),
);
const { verifyCodeEvidence } = require(
  path.resolve(process.cwd(), 'apps/api/dist/modules/interview/evidence-verifier.js'),
);

async function runOffline() {
  const fakeGitHub = {
    getRepoMetadata: async (owner, repo) => ({
      owner,
      repo,
      defaultBranch: 'main',
      sizeKb: 2400,
      isPrivate: false,
    }),
    getDefaultBranchSha: async () => 'deadbeef1234567',
    getRecursiveTree: async () => [
      { path: 'README.md', type: 'blob', size: 800, sha: 'r' },
      { path: 'package.json', type: 'blob', size: 400, sha: 'p' },
      { path: 'src/core/cache.ts', type: 'blob', size: 2200, sha: 'c' },
      { path: 'src/auth/token.ts', type: 'blob', size: 3100, sha: 't' },
      { path: 'src/auth/__tests__/token.test.ts', type: 'blob', size: 1500, sha: 'tt' },
    ],
    getFileContent: async (_o, _r, p) => {
      if (p === 'README.md') return '# Benchmark Repo\nOffline benchmark sample.';
      if (p === 'package.json') return JSON.stringify({ name: 'bench', dependencies: { zod: '^3' } });
      if (p === 'src/core/cache.ts') {
        return 'export function getCache(k: string) {\n  return k;\n}\n';
      }
      if (p === 'src/auth/token.ts') {
        return "import { getCache } from '../core/cache';\nexport function verify(tok: string) {\n  return getCache(tok);\n}\n";
      }
      return '';
    },
  };

  const t0 = Date.now();
  const analyzer = new RepoAnalyzerService(fakeGitHub, new RepoCacheService());
  const llm = new LlmClientService();
  const origGetMode = llm.getMode.bind(llm);
  llm.getMode = () => 'mock';
  const service = new InterviewService(analyzer, llm, new SessionStoreService());

  let session = await service.createSession({
    repoUrl: 'https://github.com/acme/bench',
    jdText: '负责后端鉴权、缓存架构与并发控制，熟悉 TypeScript 与 Node.js。',
    targetRole: 'backend',
    maxTurns: 4,
    strictness: 'pressure',
  });
  const t1 = Date.now();
  const turn1Ev = session.turns[0].evidence;
  const evOk = verifyCodeEvidence(turn1Ev, session.repoAnalysis.indexedFiles).valid;
  session = await service.submitAnswer(session.id, { answer: '大概就是简单校验一下' });
  const followUpTriggered = Boolean(session.turns[1]?.isFollowUp);
  llm.getMode = origGetMode;

  console.log('| Mode | Repo | Parse+T1 (ms) | Files (raw→filtered) | RepoMap Tokens | Hubs Top1 | T1 Evidence OK | Follow-Up | Tokens |');
  console.log('|---|---|---:|---|---:|---|---|---|---|');
  console.log(
    `| offline | acme/bench | ${t1 - t0} | ${session.repoAnalysis.totalFiles}→${session.repoAnalysis.filteredFiles} | ${session.repoAnalysis.estimatedRepoMapTokens} | ${session.repoAnalysis.importHubs[0]?.path ?? '-'} | ${evOk} | ${followUpTriggered} | ${session.tokenUsed} |`,
  );
}

async function runLive() {
  const analyzer = new RepoAnalyzerService(new GitHubClientService(), new RepoCacheService());
  const llm = new LlmClientService();
  const llmMode = llm.getMode();
  const store = new SessionStoreService();
  const service = new InterviewService(analyzer, llm, store);

  const repoUrl = `https://github.com/${repoArg}`;
  const t0 = Date.now();
  let session = await service.createSession({
    repoUrl,
    jdText:
      '负责核心 Web 框架与后端 API 架构设计，深入理解 HTTP 路由调度、中间件责任链、缓存与异常边界处理。',
    targetRole: 'backend',
    maxTurns: 4,
    strictness: 'standard',
  });
  const t1 = Date.now();
  const evOk = verifyCodeEvidence(session.turns[0].evidence, session.repoAnalysis.indexedFiles).valid;

  session = await service.submitAnswer(session.id, {
    answer: '这里主要是按注册顺序依次执行，没有做额外的并发保护，超时的话会往上抛错误。',
  });
  const t2 = Date.now();
  const evalScore = session.turns[0].evaluation?.depthScore ?? '-';
  const followUpTriggered = Boolean(session.turns[1]?.isFollowUp);

  console.log('| Mode | Repo | Parse+T1 (ms) | T2+Eval (ms) | Files (raw→filtered) | RepoMap Tokens | Hubs Top1 | T1 Evidence OK | Eval | Follow-Up | Total Tokens |');
  console.log('|---|---|---:|---:|---|---:|---|---|---|---|---:|');
  console.log(
    `| live (${llmMode}) | ${repoArg} | ${t1 - t0} | ${t2 - t1} | ${session.repoAnalysis.totalFiles}→${session.repoAnalysis.filteredFiles} | ${session.repoAnalysis.estimatedRepoMapTokens} | ${session.repoAnalysis.importHubs[0]?.path ?? '-'} | ${evOk} | ${evalScore}/5 | ${followUpTriggered} | ${session.tokenUsed} |`,
  );
  console.log('\nSample T1 Evidence:', `${session.turns[0].evidence.filePath}::${session.turns[0].evidence.symbolName} [L${session.turns[0].evidence.startLine}-L${session.turns[0].evidence.endLine}]`);
  console.log('Sample T1 Question:', session.turns[0].question);
  console.log('Sample T2 Question:', session.turns[1]?.question ?? '(none)');
}

const main = modeArg === 'live' ? runLive : runOffline;
main().catch((err) => {
  console.error('[eval-benchmark] failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
