import type { Metadata } from 'next';
import type { SharedReportPayload } from '@codegrill/shared';
import { SharedReportClient } from '../../../components/SharedReportClient';
import { resolveServerApiBaseUrl } from '../../../lib/api-base';

const API_BASE_URL = resolveServerApiBaseUrl();

const DEFAULT_META: Metadata = {
  title: 'CodeGrill 面试诊断报告（只读分享）',
  description: '基于真实公开 GitHub 仓库的硬核 AI 模拟面试诊断报告与简历 STAR 改写建议。',
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2_500);
  try {
    const res = await fetch(`${API_BASE_URL}/api/share/${encodeURIComponent(id)}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return DEFAULT_META;
    const data = (await res.json()) as SharedReportPayload;
    const title = `CodeGrill 诊断报告 · ${data.owner}/${data.repo} (${data.report.overallScore}/100)`;
    const description = data.report.summary.slice(0, 140);
    return {
      title,
      description,
      openGraph: {
        title,
        description,
        type: 'article',
      },
    };
  } catch {
    return DEFAULT_META;
  } finally {
    clearTimeout(timer);
  }
}

export default async function SharedReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SharedReportClient shareId={id} />;
}
