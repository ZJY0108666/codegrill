import type {
  IndexedFile,
  TechStackCategory,
  TechStackFingerprint,
} from '@codegrill/shared';

export interface RawManifestFile {
  path: string;
  content: string;
}

export interface ExtractFingerprintsInput {
  manifests: RawManifestFile[];
  indexedFiles: Array<Pick<IndexedFile, 'path' | 'language' | 'fullContent' | 'previewSnippet'>>;
}

interface FingerprintAccumulator {
  id: string;
  name: string;
  category: TechStackCategory;
  manifestPath?: string;
  importPath?: string;
}

interface FingerprintMeta {
  name: string;
  category: TechStackCategory;
}

const FINGERPRINT_META: Record<string, FingerprintMeta> = {
  react: { name: 'React', category: 'frontend' },
  nextjs: { name: 'Next.js', category: 'frontend' },
  nestjs: { name: 'NestJS', category: 'backend' },
  express_fastify: { name: 'Node HTTP (Express/Fastify)', category: 'backend' },
  typescript_node: { name: 'TypeScript / Node.js', category: 'backend' },
  redis: { name: 'Redis / 队列', category: 'cache_queue' },
  prisma: { name: 'Prisma ORM', category: 'database' },
  postgresql: { name: 'PostgreSQL', category: 'database' },
  mysql: { name: 'MySQL', category: 'database' },
  drizzle_typeorm: { name: 'SQL ORM (Drizzle/TypeORM)', category: 'database' },
  gin: { name: 'Go / Gin', category: 'backend' },
  go_web: { name: 'Go Web Framework', category: 'backend' },
  gorm: { name: 'GORM', category: 'database' },
  go_concurrency: { name: 'Go 并发与 Context', category: 'systems' },
  fastapi: { name: 'FastAPI / ASGI', category: 'backend' },
  flask: { name: 'Flask', category: 'backend' },
  django: { name: 'Django', category: 'backend' },
  python_asyncio: { name: 'Python Asyncio', category: 'backend' },
  sqlalchemy: { name: 'SQLAlchemy / SQLModel', category: 'database' },
  tokio: { name: 'Rust / Tokio', category: 'systems' },
  rust_web: { name: 'Rust HTTP (Axum/Actix/Hyper)', category: 'backend' },
  sqlx_diesel: { name: 'SQLx / Diesel', category: 'database' },
  rust_ownership: { name: 'Rust 所有权与错误处理', category: 'systems' },
  spring_boot: { name: 'Java / Spring', category: 'backend' },
  sql_jpa: { name: 'JPA / MyBatis / JDBC', category: 'database' },
  http_sse_security: { name: 'HTTP / SSE / 安全边界', category: 'protocol_security' },
};

const NODE_DEV_ONLY_BLOCKLIST = new Set([
  'eslint',
  'prettier',
  'vitest',
  'jest',
  'mocha',
  'playwright',
  'cypress',
  'tailwindcss',
  'postcss',
  'autoprefixer',
  'vite',
  'webpack',
  'rollup',
  'esbuild',
  'tsx',
  'ts-node',
  'typescript',
  'husky',
  'lint-staged',
]);

const PYTHON_DEV_TOOLS = new Set([
  'pytest',
  'ruff',
  'black',
  'flake8',
  'mypy',
  'coverage',
  'tox',
  'isort',
  'pre-commit',
]);

function recordSignal(
  acc: Map<string, FingerprintAccumulator>,
  id: string,
  sourceType: 'manifest' | 'import',
  sourcePath: string,
): void {
  const meta = FINGERPRINT_META[id];
  if (!meta) return;
  const existing = acc.get(id) ?? { id, name: meta.name, category: meta.category };
  if (sourceType === 'manifest' && !existing.manifestPath) {
    existing.manifestPath = sourcePath;
  }
  if (sourceType === 'import' && !existing.importPath) {
    existing.importPath = sourcePath;
  }
  acc.set(id, existing);
}

function parsePackageJson(
  manifest: RawManifestFile,
  acc: Map<string, FingerprintAccumulator>,
): boolean {
  let parsed: {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
  try {
    parsed = JSON.parse(manifest.content) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
  } catch {
    return false;
  }

  // Strictly read runtime dependencies + peerDependencies, ignoring devDependencies.
  const runtimeDeps = new Set<string>();
  for (const source of [parsed.dependencies, parsed.peerDependencies]) {
    if (!source || typeof source !== 'object') continue;
    for (const name of Object.keys(source)) {
      const normalized = name.toLowerCase();
      if (normalized.startsWith('@types/') || NODE_DEV_ONLY_BLOCKLIST.has(normalized)) continue;
      runtimeDeps.add(normalized);
    }
  }

  const has = (predicate: (dep: string) => boolean) => {
    for (const dep of runtimeDeps) {
      if (predicate(dep)) return true;
    }
    return false;
  };

  let hasNodeServerRuntime = false;
  if (has((d) => d === 'react' || d === 'react-dom')) {
    recordSignal(acc, 'react', 'manifest', manifest.path);
  }
  if (has((d) => d === 'next')) {
    recordSignal(acc, 'nextjs', 'manifest', manifest.path);
    hasNodeServerRuntime = true;
  }
  if (has((d) => d.startsWith('@nestjs/'))) {
    recordSignal(acc, 'nestjs', 'manifest', manifest.path);
    hasNodeServerRuntime = true;
  }
  if (has((d) => d === 'express' || d === 'fastify' || d === 'koa' || d === 'hono')) {
    recordSignal(acc, 'express_fastify', 'manifest', manifest.path);
    hasNodeServerRuntime = true;
  }
  if (has((d) => d === 'ioredis' || d === 'redis' || d === 'bullmq' || d === '@upstash/redis')) {
    recordSignal(acc, 'redis', 'manifest', manifest.path);
    hasNodeServerRuntime = true;
  }
  if (has((d) => d === '@prisma/client')) {
    recordSignal(acc, 'prisma', 'manifest', manifest.path);
    hasNodeServerRuntime = true;
  }
  if (has((d) => d === 'pg' || d === 'postgres')) {
    recordSignal(acc, 'postgresql', 'manifest', manifest.path);
    hasNodeServerRuntime = true;
  }
  if (has((d) => d === 'mysql2' || d === 'mysql')) {
    recordSignal(acc, 'mysql', 'manifest', manifest.path);
    hasNodeServerRuntime = true;
  }
  if (has((d) => d === 'drizzle-orm' || d === 'typeorm' || d === 'sequelize')) {
    recordSignal(acc, 'drizzle_typeorm', 'manifest', manifest.path);
    hasNodeServerRuntime = true;
  }

  return hasNodeServerRuntime;
}

function parseGoMod(manifest: RawManifestFile, acc: Map<string, FingerprintAccumulator>): void {
  const lines = manifest.content.split(/\r?\n/);
  let inRequireBlock = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    if (/^require\s*\($/.test(line)) {
      inRequireBlock = true;
      continue;
    }
    if (inRequireBlock && line === ')') {
      inRequireBlock = false;
      continue;
    }
    // Skip indirect Go dependencies unless backed by direct imports.
    if (/\/\/\s*indirect\b/i.test(line)) continue;
    if (!inRequireBlock && !line.startsWith('require ')) continue;

    const dep = line.replace(/^require\s+/, '').split(/\s+/)[0]?.toLowerCase() ?? '';
    if (!dep) continue;

    if (dep.includes('github.com/gin-gonic/gin')) {
      recordSignal(acc, 'gin', 'manifest', manifest.path);
    } else if (
      dep.includes('gofiber/fiber') ||
      dep.includes('labstack/echo') ||
      dep.includes('go-chi/chi')
    ) {
      recordSignal(acc, 'go_web', 'manifest', manifest.path);
    }
    if (dep.includes('go-redis')) {
      recordSignal(acc, 'redis', 'manifest', manifest.path);
    }
    if (dep.includes('jackc/pgx') || dep.includes('lib/pq')) {
      recordSignal(acc, 'postgresql', 'manifest', manifest.path);
    }
    if (dep.includes('go-sql-driver/mysql')) {
      recordSignal(acc, 'mysql', 'manifest', manifest.path);
    }
    if (dep.includes('gorm.io/gorm')) {
      recordSignal(acc, 'gorm', 'manifest', manifest.path);
    }
  }
}

function extractPythonRuntimeSection(manifest: RawManifestFile): string {
  const lowerPath = manifest.path.toLowerCase();
  if (lowerPath.endsWith('requirements.txt')) {
    return manifest.content;
  }

  // For pyproject.toml, include only runtime dependency tables and skip dev/optional groups.
  const lines = manifest.content.split(/\r?\n/);
  const kept: string[] = [];
  let section = '';
  let inProjectDepsArray = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const headerMatch = /^\[([^\]]+)\]$/.exec(trimmed);
    if (headerMatch) {
      section = (headerMatch[1] ?? '').toLowerCase();
      inProjectDepsArray = false;
      continue;
    }

    const isOptionalOrDev =
      section.includes('optional-dependencies') ||
      section.includes('dev-dependencies') ||
      section.includes('group.dev') ||
      section.includes('dependency-groups');
    if (isOptionalOrDev) continue;

    if (section === 'project') {
      if (/^dependencies\s*=\s*\[/.test(trimmed)) {
        inProjectDepsArray = !trimmed.includes(']');
        kept.push(trimmed);
      } else if (inProjectDepsArray) {
        kept.push(trimmed);
        if (trimmed.includes(']')) inProjectDepsArray = false;
      }
    } else if (section === 'tool.poetry.dependencies') {
      kept.push(trimmed);
    }
  }

  return kept.join('\n');
}

function normalizePythonDepName(rawLine: string): string | null {
  const clean = rawLine
    .replace(/#.*$/, '')
    .trim()
    .replace(/^["',]+|["',]+$/g, '');
  if (!clean || clean.startsWith('-') || clean === 'dependencies = [' || clean === ']') {
    return null;
  }
  const match = /^([A-Za-z0-9_.-]+)/.exec(clean);
  const name = match?.[1]?.toLowerCase().replace(/_/g, '-');
  if (!name || name === 'python' || PYTHON_DEV_TOOLS.has(name)) return null;
  return name;
}

function parsePythonManifest(
  manifest: RawManifestFile,
  acc: Map<string, FingerprintAccumulator>,
): void {
  const runtimeText = extractPythonRuntimeSection(manifest);
  for (const line of runtimeText.split(/\r?\n/)) {
    const name = normalizePythonDepName(line);
    if (!name) continue;
    if (name === 'fastapi' || name === 'starlette' || name === 'uvicorn') {
      recordSignal(acc, 'fastapi', 'manifest', manifest.path);
    }
    if (name === 'flask') {
      recordSignal(acc, 'flask', 'manifest', manifest.path);
    }
    if (name === 'django') {
      recordSignal(acc, 'django', 'manifest', manifest.path);
    }
    if (name === 'aiohttp' || name === 'httpx' || name === 'anyio' || name === 'asyncio') {
      recordSignal(acc, 'python_asyncio', 'manifest', manifest.path);
    }
    if (name === 'redis' || name === 'aioredis' || name === 'celery') {
      recordSignal(acc, 'redis', 'manifest', manifest.path);
    }
    if (name === 'psycopg' || name === 'psycopg2' || name === 'psycopg2-binary' || name === 'asyncpg') {
      recordSignal(acc, 'postgresql', 'manifest', manifest.path);
    }
    if (name === 'sqlalchemy' || name === 'sqlmodel') {
      recordSignal(acc, 'sqlalchemy', 'manifest', manifest.path);
    }
  }
}

function parseCargoToml(manifest: RawManifestFile, acc: Map<string, FingerprintAccumulator>): void {
  const lines = manifest.content.split(/\r?\n/);
  let inRuntimeDeps = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const headerMatch = /^\[([^\]]+)\]$/.exec(trimmed);
    if (headerMatch) {
      const section = (headerMatch[1] ?? '').toLowerCase();
      inRuntimeDeps =
        section === 'dependencies' ||
        section.startsWith('dependencies.') ||
        section === 'workspace.dependencies';
      continue;
    }
    if (!inRuntimeDeps || !trimmed || trimmed.startsWith('#')) continue;

    const depName = /^([A-Za-z0-9_-]+)\s*=/.exec(trimmed)?.[1]?.toLowerCase() ?? '';
    if (!depName) continue;

    if (depName === 'tokio' || depName === 'tokio-util') {
      recordSignal(acc, 'tokio', 'manifest', manifest.path);
    }
    if (depName === 'axum' || depName === 'actix-web' || depName === 'hyper') {
      recordSignal(acc, 'rust_web', 'manifest', manifest.path);
    }
    if (depName === 'redis' || depName === 'deadpool-redis') {
      recordSignal(acc, 'redis', 'manifest', manifest.path);
    }
    if (depName === 'sqlx' || depName === 'diesel') {
      recordSignal(acc, 'sqlx_diesel', 'manifest', manifest.path);
    }
  }
}

function parseJavaManifest(manifest: RawManifestFile, acc: Map<string, FingerprintAccumulator>): void {
  const lowerPath = manifest.path.toLowerCase();
  let runtimeText = manifest.content;

  if (lowerPath.endsWith('pom.xml')) {
    // Strip only individual test-scoped Maven dependency blocks.
    runtimeText = runtimeText.replace(/<dependency>[\s\S]*?<\/dependency>/gi, (block) =>
      /<scope>\s*test\s*<\/scope>/i.test(block) ? '' : block,
    );
  } else {
    // Strip Gradle testImplementation/testRuntimeOnly/androidTestImplementation lines.
    runtimeText = runtimeText
      .split(/\r?\n/)
      .filter((line) => !/\b(?:testImplementation|testRuntimeOnly|androidTestImplementation|testCompileOnly)\b/i.test(line))
      .join('\n');
  }

  const lower = runtimeText.toLowerCase();
  if (/spring-boot|spring-web|spring-webflux|spring-core/.test(lower)) {
    recordSignal(acc, 'spring_boot', 'manifest', manifest.path);
  }
  if (/spring-data-redis|\bjedis\b|\blettuce\b|\bredisson\b/.test(lower)) {
    recordSignal(acc, 'redis', 'manifest', manifest.path);
  }
  if (/spring-data-jpa|mybatis|postgresql|mysql-connector|hikaricp/.test(lower)) {
    recordSignal(acc, 'sql_jpa', 'manifest', manifest.path);
  }
}

const IMPORT_SIGNAL_RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: 'react', pattern: /(?:from\s+['"]react['"]|require\(\s*['"]react['"]\))/ },
  { id: 'nextjs', pattern: /(?:from\s+['"]next\/|require\(\s*['"]next\/)/ },
  { id: 'nestjs', pattern: /from\s+['"]@nestjs\// },
  { id: 'express_fastify', pattern: /from\s+['"](?:express|fastify|koa|hono)['"]/ },
  { id: 'redis', pattern: /(?:from\s+['"](?:ioredis|redis|bullmq)['"]|go-redis|import\s+redis\b|spring\.data\.redis|redis::Client)/ },
  { id: 'prisma', pattern: /(?:from\s+['"]@prisma\/client['"]|\bPrismaClient\b)/ },
  { id: 'postgresql', pattern: /(?:from\s+['"](?:pg|postgres)['"]|jackc\/pgx|lib\/pq|\basyncpg\b|\bpsycopg)/ },
  { id: 'mysql', pattern: /(?:from\s+['"]mysql2?['"]|go-sql-driver\/mysql)/ },
  { id: 'drizzle_typeorm', pattern: /from\s+['"](?:drizzle-orm|typeorm)['"]/ },
  { id: 'gin', pattern: /github\.com\/gin-gonic\/gin|\*gin\.Context/ },
  { id: 'go_web', pattern: /(?:gofiber\/fiber|labstack\/echo|go-chi\/chi)/ },
  { id: 'gorm', pattern: /gorm\.io\/gorm/ },
  { id: 'go_concurrency', pattern: /\bgo\s+func\s*\(|\bchan\s+|\bsync\.(?:Mutex|RWMutex|WaitGroup)\b|context\.Context/ },
  { id: 'fastapi', pattern: /(?:from\s+fastapi\s+import|import\s+fastapi|\bFastAPI\s*\()/ },
  { id: 'flask', pattern: /(?:from\s+flask\s+import|import\s+flask|\bFlask\s*\()/ },
  { id: 'django', pattern: /(?:from\s+django\.|import\s+django\b)/ },
  { id: 'python_asyncio', pattern: /(?:\basync\s+def\b|\bimport\s+asyncio\b|\bfrom\s+asyncio\b|\bimport\s+aiohttp\b)/ },
  { id: 'sqlalchemy', pattern: /(?:from\s+sqlalchemy\b|from\s+sqlmodel\b)/ },
  { id: 'tokio', pattern: /(?:\btokio::|#\[tokio::main\]|#\[tokio::test\])/ },
  { id: 'rust_web', pattern: /(?:\baxum::|\bactix_web::|\bhyper::)/ },
  { id: 'sqlx_diesel', pattern: /(?:\bsqlx::|\bdiesel::)/ },
  { id: 'rust_ownership', pattern: /(?:\bArc<|\bMutex<|\bResult<|\bOption<)/ },
  { id: 'spring_boot', pattern: /(?:org\.springframework\.|@RestController|@SpringBootApplication|@Transactional)/ },
  { id: 'sql_jpa', pattern: /(?:javax\.persistence|jakarta\.persistence|@Repository|org\.apache\.ibatis)/ },
  {
    id: 'http_sse_security',
    pattern: /(?:text\/event-stream|\bEventSource\b|Permissions-Policy|rate[-_]?limit|jsonwebtoken|\bAuthorization\b|createHash\()/i,
  },
];

export function extractTechStackFingerprints(
  input: ExtractFingerprintsInput,
): TechStackFingerprint[] {
  const acc = new Map<string, FingerprintAccumulator>();
  let hasNodeServerManifest = false;

  for (const manifest of input.manifests) {
    const base = manifest.path.split('/').pop()?.toLowerCase() ?? '';
    if (base === 'package.json') {
      if (parsePackageJson(manifest, acc)) hasNodeServerManifest = true;
    } else if (base === 'go.mod') {
      parseGoMod(manifest, acc);
    } else if (base === 'requirements.txt' || base === 'pyproject.toml') {
      parsePythonManifest(manifest, acc);
    } else if (base === 'cargo.toml') {
      parseCargoToml(manifest, acc);
    } else if (base === 'pom.xml' || base === 'build.gradle' || base === 'build.gradle.kts') {
      parseJavaManifest(manifest, acc);
    }
  }

  let hasTsOrJs = false;
  let tsSamplePath = '';
  let hasGoFile = false;
  let goSamplePath = '';
  let hasRustFile = false;
  let rustSamplePath = '';

  for (const file of input.indexedFiles) {
    const content = file.fullContent ?? file.previewSnippet ?? '';
    if (file.language === 'typescript' || file.language === 'javascript') {
      if (!hasTsOrJs) {
        hasTsOrJs = true;
        tsSamplePath = file.path;
      }
    } else if (file.language === 'go' && !hasGoFile) {
      hasGoFile = true;
      goSamplePath = file.path;
    } else if (file.language === 'rust' && !hasRustFile) {
      hasRustFile = true;
      rustSamplePath = file.path;
    }

    for (const rule of IMPORT_SIGNAL_RULES) {
      if (rule.pattern.test(content)) {
        recordSignal(acc, rule.id, 'import', file.path);
      }
    }
  }

  // Emit language-level baseline fingerprints when backed by real source files or server deps.
  if (hasTsOrJs && (hasNodeServerManifest || tsSamplePath.endsWith('.ts') || tsSamplePath.endsWith('.tsx'))) {
    recordSignal(acc, 'typescript_node', 'import', tsSamplePath);
  }
  if (hasGoFile) {
    recordSignal(acc, 'go_concurrency', 'import', goSamplePath);
  }
  if (hasRustFile) {
    recordSignal(acc, 'rust_ownership', 'import', rustSamplePath);
  }

  const fingerprints: TechStackFingerprint[] = [];
  for (const entry of acc.values()) {
    let confidence: number;
    let evidenceSource: string;
    if (entry.manifestPath && entry.importPath) {
      confidence = 0.95;
      evidenceSource = `manifest:${entry.manifestPath} + import:${entry.importPath}`;
    } else if (entry.manifestPath) {
      confidence = 0.78;
      evidenceSource = `manifest:${entry.manifestPath}`;
    } else {
      confidence = 0.72;
      evidenceSource = `import:${entry.importPath ?? 'unknown'}`;
    }
    fingerprints.push({
      id: entry.id,
      name: entry.name,
      category: entry.category,
      evidenceSource,
      confidence,
    });
  }

  fingerprints.sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return a.id.localeCompare(b.id);
  });

  return fingerprints;
}
