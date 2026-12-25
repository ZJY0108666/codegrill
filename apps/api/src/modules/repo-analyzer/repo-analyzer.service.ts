import { Injectable } from '@nestjs/common';
import {
  AnalyzeRepoRequestSchema,
  ErrorCode,
  parsePublicGitHubUrl,
  type IndexedFile,
  type ManifestSummary,
  type RepoAnalysisResult,
} from '@codegrill/shared';
import { buildPreviewSnippet, buildRepoMap, extractSymbols } from './ast-extractor';
import { filterTreeFiles } from './file-filter';
import { scoreAndSelectFiles } from './file-scorer';
import { GitHubClientService } from './github-client.service';
import { RepoAnalyzerError } from './repo-analyzer.errors';
import { RepoCacheService } from './repo-cache.service';

const CACHE_TTL_SECONDS = 86_400; // 24 hours
const TOP_FILES_LIMIT = 12;
const FETCH_CONCURRENCY = 4;

function summarizeManifest(filePath: string, content: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('package.json')) {
    try {
      const parsed = JSON.parse(content) as {
        name?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = Object.keys(parsed.dependencies ?? {}).slice(0, 12);
      const devDeps = Object.keys(parsed.devDependencies ?? {}).slice(0, 8);
      return `name=${parsed.name ?? 'unknown'}; deps=[${deps.join(', ')}]; devDeps=[${devDeps.join(', ')}]`;
    } catch {
      return content.slice(0, 200);
    }
  }
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('//'))
    .slice(0, 6)
    .join(' | ');
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const current = cursor;
      cursor += 1;
      const item = items[current];
      if (item !== undefined) {
        results[current] = await fn(item);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

@Injectable()
export class RepoAnalyzerService {
  constructor(
    private readonly githubClient: GitHubClientService,
    private readonly cache: RepoCacheService,
  ) {}

  async analyze(rawInput: unknown): Promise<RepoAnalysisResult> {
    const parsed = AnalyzeRepoRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '请求参数不合法。';
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, message, 400);
    }

    const { owner, repo, normalizedUrl } = parsePublicGitHubUrl(parsed.data.repoUrl);
    const metadata = await this.githubClient.getRepoMetadata(owner, repo);
    const commitSha = await this.githubClient.getDefaultBranchSha(
      owner,
      repo,
      metadata.defaultBranch,
    );

    const cacheKey = `codegrill:repo:${owner}/${repo}@${commitSha}:${parsed.data.targetRole}`;
    const cached = await this.cache.get<RepoAnalysisResult>(cacheKey);
    if (cached) {
      return {
        ...cached,
        cached: true,
      };
    }

    const treeEntries = await this.githubClient.getRecursiveTree(owner, repo, commitSha);
    const filtered = filterTreeFiles(treeEntries);
    const selectedFiles = scoreAndSelectFiles(
      filtered.sourceFiles,
      parsed.data.jdText,
      parsed.data.targetRole,
      TOP_FILES_LIMIT,
    );

    const [readmeContent, manifests, indexedFileCandidates] = await Promise.all([
      filtered.readmeFile
        ? this.githubClient
            .getFileContent(owner, repo, filtered.readmeFile.path, commitSha)
            .catch(() => null)
        : Promise.resolve(null),
      mapWithConcurrency(filtered.manifestFiles, FETCH_CONCURRENCY, async (entry) => {
        const text = await this.githubClient
          .getFileContent(owner, repo, entry.path, commitSha)
          .catch(() => null);
        if (!text) return null;
        return {
          path: entry.path,
          summary: summarizeManifest(entry.path, text),
        } satisfies ManifestSummary;
      }),
      mapWithConcurrency(selectedFiles, FETCH_CONCURRENCY, async (file) => {
        const text = await this.githubClient
          .getFileContent(owner, repo, file.path, commitSha)
          .catch(() => null);
        if (!text) return null;
        const symbols = extractSymbols(file.path, file.language, text);
        const lineCount = text.split(/\r?\n/).length;
        return {
          path: file.path,
          language: file.language,
          sizeBytes: file.sizeBytes,
          lineCount,
          score: file.score,
          scoreReasons: file.scoreReasons,
          symbols,
          previewSnippet: buildPreviewSnippet(text),
          fullContent: text,
        } satisfies IndexedFile;
      }),
    ]);

    const validManifests: ManifestSummary[] = manifests.filter(
      (item): item is NonNullable<typeof item> => item !== null,
    );
    const indexedFiles: IndexedFile[] = indexedFileCandidates.filter(
      (item): item is NonNullable<typeof item> => item !== null,
    );
    const readmeExcerpt = (readmeContent ?? '').trim().slice(0, 800);

    const { repoMap, estimatedTokens } = buildRepoMap({
      owner,
      repo,
      commitSha,
      languageSummary: filtered.languageSummary,
      manifests: validManifests,
      readmeExcerpt,
      indexedFiles,
    });

    const result: RepoAnalysisResult = {
      owner,
      repo,
      normalizedUrl,
      defaultBranch: metadata.defaultBranch,
      commitSha,
      totalFiles: treeEntries.length,
      filteredFiles: filtered.filteredCount,
      sizeKb: metadata.sizeKb,
      languageSummary: filtered.languageSummary,
      manifests: validManifests,
      readmeExcerpt,
      indexedFiles,
      repoMap,
      estimatedRepoMapTokens: estimatedTokens,
      cached: false,
      analyzedAt: new Date().toISOString(),
    };

    await this.cache.set(cacheKey, result, CACHE_TTL_SECONDS);
    return result;
  }
}
