import { z } from 'zod';
import { PublicGitHubUrlSchema } from './github';
import { TargetRoleSchema } from './interview';

export const SupportedLanguageSchema = z.enum([
  'typescript',
  'javascript',
  'python',
  'go',
  'java',
  'rust',
  'other',
]);
export type SupportedLanguage = z.infer<typeof SupportedLanguageSchema>;

export const CodeSymbolKindSchema = z.enum([
  'function',
  'class',
  'method',
  'interface',
  'type',
  'struct',
  'const',
]);
export type CodeSymbolKind = z.infer<typeof CodeSymbolKindSchema>;

export const CodeSymbolSchema = z
  .object({
    name: z.string().trim().min(1),
    kind: CodeSymbolKindSchema,
    signature: z.string().trim().min(1),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    exported: z.boolean(),
    complexity: z.number().int().positive().optional(),
    riskScore: z.number().nonnegative().optional(),
    riskTags: z.array(z.string()).optional(),
  })
  .refine((s) => s.endLine >= s.startLine, {
    message: 'endLine 必须大于或等于 startLine。',
    path: ['endLine'],
  });
export type CodeSymbol = z.infer<typeof CodeSymbolSchema>;

export const CodeLineSchema = z.object({
  lineNumber: z.number().int().positive(),
  content: z.string(),
});
export type CodeLine = z.infer<typeof CodeLineSchema>;

export const CodeSliceSchema = z
  .object({
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    highlightStart: z.number().int().positive(),
    highlightEnd: z.number().int().positive(),
    totalLines: z.number().int().positive(),
    lines: z.array(CodeLineSchema),
    githubUrl: z.string().url(),
  })
  .refine((s) => s.endLine >= s.startLine, {
    message: 'endLine 必须大于或等于 startLine。',
    path: ['endLine'],
  });
export type CodeSlice = z.infer<typeof CodeSliceSchema>;

export const IndexedFileSchema = z.object({
  path: z.string().trim().min(1),
  language: SupportedLanguageSchema,
  sizeBytes: z.number().int().nonnegative(),
  lineCount: z.number().int().nonnegative(),
  score: z.number(),
  scoreReasons: z.array(z.string()),
  symbols: z.array(CodeSymbolSchema),
  previewSnippet: z.string(),
  fullContent: z.string().optional(),
});
export type IndexedFile = z.infer<typeof IndexedFileSchema>;

export const ManifestSummarySchema = z.object({
  path: z.string().trim().min(1),
  summary: z.string(),
});
export type ManifestSummary = z.infer<typeof ManifestSummarySchema>;

export const ImportHubSchema = z.object({
  path: z.string().trim().min(1),
  inDegree: z.number().int().nonnegative(),
  outDegree: z.number().int().nonnegative(),
});
export type ImportHub = z.infer<typeof ImportHubSchema>;

export const TechStackCategorySchema = z.enum([
  'frontend',
  'backend',
  'database',
  'cache_queue',
  'systems',
  'protocol_security',
]);
export type TechStackCategory = z.infer<typeof TechStackCategorySchema>;

export const TechStackFingerprintSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  category: TechStackCategorySchema,
  evidenceSource: z.string().trim().min(1),
  confidence: z.number().min(0).max(1),
});
export type TechStackFingerprint = z.infer<typeof TechStackFingerprintSchema>;

export const AnalyzeRepoRequestSchema = z.object({
  repoUrl: PublicGitHubUrlSchema,
  jdText: z
    .string()
    .trim()
    .min(20, '目标岗位 JD 至少需要 20 个字符，以便提取考察重点。')
    .max(8_000, '目标岗位 JD 不能超过 8,000 个字符。'),
  targetRole: TargetRoleSchema,
});
export type AnalyzeRepoRequest = z.infer<typeof AnalyzeRepoRequestSchema>;

export const RepoAnalysisResultSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  normalizedUrl: z.string().url(),
  defaultBranch: z.string().trim().min(1),
  subpath: z.string().optional(),
  commitSha: z.string().trim().min(7),
  totalFiles: z.number().int().nonnegative(),
  filteredFiles: z.number().int().nonnegative(),
  sizeKb: z.number().int().nonnegative(),
  languageSummary: z.record(z.string(), z.number().int().nonnegative()),
  manifests: z.array(ManifestSummarySchema),
  readmeExcerpt: z.string(),
  indexedFiles: z.array(IndexedFileSchema),
  importHubs: z.array(ImportHubSchema).optional().default([]),
  techStackFingerprints: z.array(TechStackFingerprintSchema).optional(),
  repoMap: z.string(),
  estimatedRepoMapTokens: z.number().int().nonnegative(),
  isPrivateRepo: z.boolean().optional().default(false),
  cached: z.boolean(),
  analyzedAt: z.string(),
});
export type RepoAnalysisResult = z.infer<typeof RepoAnalysisResultSchema>;
