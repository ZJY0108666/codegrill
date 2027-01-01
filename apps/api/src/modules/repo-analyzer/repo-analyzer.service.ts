import { Injectable } from '@nestjs/common';
import {
  AnalyzeRepoRequestSchema,
  ErrorCode,
  parsePublicGitHubUrl,
  type IndexedFile,
  type InterviewJobStage,
  type ManifestSummary,
  type RepoAnalysisResult,
} from '@codegrill/shared';
import { buildPreviewSnippet, buildRepoMap, extractSymbols } from './ast-extractor';
import { filterTreeFiles } from './file-filter';
import { scoreAndSelectFiles } from './file-scorer';
import { GitHubClientService } from './github-client.service';
import { buildImportGraph } from './import-graph';
import { RepoAnalyzerError } from './repo-analyzer.errors';
import { RepoCacheService } from './repo-cache.service';
import { getSampleRepoFallback } from './sample-snapshots';
import {
  extractTechStackFingerprints,
  type RawManifestFile,
} from './tech-stack-extractor';

export interface AnalyzeProgressEvent {
  stage: InterviewJobStage;
  message: string;
  elapsedMs: number;
  stats?: Record<string, number | string>;
}

const CACHE_TTL_SECONDS = 86_400; // 24 hours
const REF_CACHE_TTL_SECONDS = 300; // 5 minutes short cache for public branch+SHA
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

  async analyze(
    rawInput: unknown,
    onProgress?: (evt: AnalyzeProgressEvent) => void,
    tokenOverride?: string,
  ): Promise<RepoAnalysisResult> {
    const startTime = Date.now();
    const emit = (
      stage: InterviewJobStage,
      message: string,
      stats?: Record<string, number | string>,
    ) => {
      onProgress?.({ stage, message, elapsedMs: Date.now() - startTime, stats });
    };

    const parsed = AnalyzeRepoRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '请求参数不合法。';
      throw new RepoAnalyzerError(ErrorCode.INVALID_REPO_URL, message, 400);
    }

    const { owner, repo, normalizedUrl, branch, subpath } = parsePublicGitHubUrl(parsed.data.repoUrl);
    emit(
      'metadata_gate',
      subpath
        ? `正在核验 ${owner}/${repo}（目录 ${subpath}）仓库信息…`
        : `正在核验 ${owner}/${repo} 仓库信息…`,
    );
    const hasUserToken = Boolean(tokenOverride?.trim());
    const refCacheKey = `codegrill:ref:${owner.toLowerCase()}/${repo.toLowerCase()}:${branch ?? 'default'}`;

    let metadata: { owner: string; repo: string; defaultBranch: string; sizeKb: number; isPrivate: boolean };
    let targetBranch: string;
    let commitSha: string;

    try {
      const cachedRef =
        !hasUserToken
          ? await this.cache.get<{
              metadata: typeof metadata;
              targetBranch: string;
              commitSha: string;
            }>(refCacheKey)
          : null;

      if (cachedRef && !cachedRef.metadata.isPrivate) {
        metadata = cachedRef.metadata;
        targetBranch = cachedRef.targetBranch;
        commitSha = cachedRef.commitSha;
      } else {
        metadata = await this.githubClient.getRepoMetadata(owner, repo, tokenOverride);
        targetBranch = branch || metadata.defaultBranch;
        commitSha = await this.githubClient.getDefaultBranchSha(
          owner,
          repo,
          targetBranch,
          tokenOverride,
        );
        if (!hasUserToken && !metadata.isPrivate) {
          await this.cache.set(
            refCacheKey,
            { metadata, targetBranch, commitSha },
            REF_CACHE_TTL_SECONDS,
          );
        }
      }
    } catch (error) {
      if (
        error instanceof RepoAnalyzerError &&
        error.code === ErrorCode.GITHUB_RATE_LIMITED &&
        !hasUserToken &&
        !subpath
      ) {
        const fallback = getSampleRepoFallback(owner, repo, parsed.data.targetRole);
        if (fallback) {
          emit(
            'extracting_ast',
            'GitHub 公共配额暂时受限，已自动切换为内置示例快照',
            { cached: 'true', fallback: 'sample_snapshot', coreFiles: fallback.indexedFiles.length },
          );
          return fallback;
        }
      }
      throw error;
    }

    const skipSharedCache = Boolean(tokenOverride?.trim()) || metadata.isPrivate;
    const cacheKey = `codegrill:repo:${owner}/${repo}@${commitSha}:${parsed.data.targetRole}${subpath ? `:${subpath}` : ''}`;
    if (!skipSharedCache) {
      const cached = await this.cache.get<RepoAnalysisResult>(cacheKey);
      if (cached) {
        emit('extracting_ast', `已命中 ${commitSha.slice(0, 7)} 缓存，跳过重复拉取`, {
          cached: 'true',
          coreFiles: cached.indexedFiles.length,
        });
        return {
          ...cached,
          importHubs: cached.importHubs ?? [],
          techStackFingerprints: cached.techStackFingerprints ?? [],
          isPrivateRepo: cached.isPrivateRepo ?? false,
          cached: true,
        };
      }
    }

    emit('fetching_tree', `正在扫描 ${targetBranch}@${commitSha.slice(0, 7)} 目录结构…`);
    const rawTreeEntries = await this.githubClient.getRecursiveTree(
      owner,
      repo,
      commitSha,
      tokenOverride,
    );
    const treeEntries = subpath
      ? rawTreeEntries.filter((entry) => {
          if (entry.path.startsWith(`${subpath}/`)) return true;
          if (!entry.path.includes('/')) {
            const lower = entry.path.toLowerCase();
            return (
              lower === 'readme.md' ||
              lower === 'readme.rst' ||
              lower === 'readme.txt' ||
              lower === 'package.json' ||
              lower === 'tsconfig.json' ||
              lower === 'go.mod' ||
              lower === 'pyproject.toml' ||
              lower === 'requirements.txt' ||
              lower === 'pom.xml' ||
              lower === 'cargo.toml'
            );
          }
          return false;
        })
      : rawTreeEntries;

    const filtered = filterTreeFiles(treeEntries);
    emit('filtering_noise', '已过滤构建产物、依赖与静态资源文件', {
      totalFiles: treeEntries.length,
      filteredFiles: filtered.filteredCount,
    });

    const selectedFiles = scoreAndSelectFiles(
      filtered.sourceFiles,
      parsed.data.jdText,
      parsed.data.targetRole,
      TOP_FILES_LIMIT,
    );

    emit('scoring_and_graph', `正在读取 ${selectedFiles.length} 个核心源文件并梳理模块依赖…`, {
      selected: selectedFiles.length,
    });

    const [readmeContent, manifests, indexedFileCandidates, hotPaths] = await Promise.all([
      filtered.readmeFile
        ? this.githubClient
            .getFileContent(owner, repo, filtered.readmeFile.path, commitSha, tokenOverride)
            .catch(() => null)
        : Promise.resolve(null),
      mapWithConcurrency(filtered.manifestFiles, FETCH_CONCURRENCY, async (entry) => {
        const text = await this.githubClient
          .getFileContent(owner, repo, entry.path, commitSha, tokenOverride)
          .catch(() => null);
        if (!text) return null;
        return {
          path: entry.path,
          summary: summarizeManifest(entry.path, text),
          rawContent: text,
        };
      }),
      mapWithConcurrency(selectedFiles, FETCH_CONCURRENCY, async (file) => {
        const text = await this.githubClient
          .getFileContent(owner, repo, file.path, commitSha, tokenOverride)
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
          scoreReasons: [...file.scoreReasons],
          symbols,
          previewSnippet: buildPreviewSnippet(text),
          fullContent: text,
        } satisfies IndexedFile;
      }),
      typeof this.githubClient.getRecentHotPaths === 'function'
        ? this.githubClient
            .getRecentHotPaths(owner, repo, targetBranch, tokenOverride)
            .catch(() => ({} as Record<string, number>))
        : Promise.resolve({} as Record<string, number>),
    ]);

    const fetchedManifests = manifests.filter(
      (item): item is NonNullable<typeof item> => item !== null,
    );
    const validManifests: ManifestSummary[] = fetchedManifests.map(({ path, summary }) => ({
      path,
      summary,
    }));
    const rawManifests: RawManifestFile[] = fetchedManifests.map(({ path, rawContent }) => ({
      path,
      content: rawContent,
    }));
    const rawIndexedFiles: IndexedFile[] = indexedFileCandidates.filter(
      (item): item is NonNullable<typeof item> => item !== null,
    );

    if (rawIndexedFiles.length === 0) {
      throw new RepoAnalyzerError(
        ErrorCode.UNSUPPORTED_REPO,
        '该仓库未检测到可解析的源码文件（支持 TS/JS/Python/Go/Java/Rust），请更换包含源码的仓库。',
        422,
      );
    }

    const importGraph = buildImportGraph(
      rawIndexedFiles.map((file) => ({
        path: file.path,
        language: file.language,
        content: file.fullContent ?? file.previewSnippet,
      })),
    );

    const indexedFiles: IndexedFile[] = rawIndexedFiles
      .map((file) => {
        let nextScore = file.score;
        const nextReasons = [...file.scoreReasons];
        const inDeg = importGraph.inDegreeByPath[file.path] ?? 0;
        if (inDeg > 0) {
          nextScore += inDeg * 1.5;
          nextReasons.push(`hub:in=${inDeg}`);
        }
        const touches = hotPaths[file.path] ?? 0;
        if (touches > 0) {
          nextScore += Math.min(6, touches * 2);
          nextReasons.push(`churn:${touches}`);
        }
        const maxRisk = file.symbols.reduce((max, s) => Math.max(max, s.riskScore ?? 0), 0);
        if (maxRisk >= 4) {
          nextScore += Math.min(5, maxRisk * 0.4);
          nextReasons.push(`hotspot:${maxRisk.toFixed(1)}`);
        }
        return {
          ...file,
          score: Number(nextScore.toFixed(2)),
          scoreReasons: nextReasons,
        };
      })
      .sort((a, b) => b.score - a.score);

    const techStackFingerprints = extractTechStackFingerprints({
      manifests: rawManifests,
      indexedFiles,
    });

    const totalSymbols = indexedFiles.reduce((sum, f) => sum + f.symbols.length, 0);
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

    emit('extracting_ast', `已提取 ${totalSymbols} 个关键函数与模块结构`, {
      symbols: totalSymbols,
      repoMapTokens: estimatedTokens,
    });

    const result: RepoAnalysisResult = {
      owner,
      repo,
      normalizedUrl,
      defaultBranch: targetBranch,
      ...(subpath ? { subpath } : {}),
      commitSha,
      totalFiles: treeEntries.length,
      filteredFiles: filtered.filteredCount,
      sizeKb: metadata.sizeKb,
      languageSummary: filtered.languageSummary,
      manifests: validManifests,
      readmeExcerpt,
      indexedFiles,
      importHubs: importGraph.hubs.slice(0, 5),
      techStackFingerprints,
      repoMap,
      estimatedRepoMapTokens: estimatedTokens,
      isPrivateRepo: metadata.isPrivate,
      cached: false,
      analyzedAt: new Date().toISOString(),
    };

    if (!skipSharedCache) {
      await this.cache.set(cacheKey, result, CACHE_TTL_SECONDS);
    }
    return result;
  }
}
