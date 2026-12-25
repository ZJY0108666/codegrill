import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

const IGNORED_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'out', 'coverage', '.turbo']);
const IGNORED_FILES = new Set(['pnpm-lock.yaml', 'check-secrets.mjs']);
const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.yml',
  '.yaml',
  '.prisma',
  '.css',
  '.env',
  '.example',
  '.txt',
]);

const SECRET_PATTERNS = [
  { name: 'GitHub classic PAT', regex: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { name: 'GitHub fine-grained PAT', regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'OpenAI / DeepSeek style API key', regex: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Private key header', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

const findings = [];

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(ROOT, fullPath);

    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }

    if (IGNORED_FILES.has(entry.name)) continue;

    // Flag any real .env files if present with non-example names
    if (
      (entry.name === '.env' ||
        (entry.name.startsWith('.env.') && entry.name !== '.env.example')) &&
      fs.statSync(fullPath).size > 0
    ) {
      findings.push(`${relPath}: forbidden non-example env file present in workspace`);
      continue;
    }

    const ext = path.extname(entry.name);
    if (!TEXT_EXTENSIONS.has(ext) && entry.name !== '.env.example') continue;

    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      for (const pattern of SECRET_PATTERNS) {
        if (pattern.regex.test(line)) {
          findings.push(`${relPath}:${i + 1}: matched ${pattern.name}`);
        }
      }
    }
  }
}

walk(ROOT);

if (findings.length > 0) {
  console.error('[check-secrets] Potential secrets detected:');
  for (const item of findings) {
    console.error(`  - ${item}`);
  }
  process.exit(1);
}

console.log('[check-secrets] Clean: no secret patterns found.');
