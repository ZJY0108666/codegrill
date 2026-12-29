'use client';

import Link from 'next/link';
import { AlertCircle, RotateCcw } from 'lucide-react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3">
        <AlertCircle className="h-6 w-6 text-red-400" />
      </div>
      <h1 className="text-xl font-semibold text-zinc-50">页面遇到了意外错误</h1>
      <p className="mt-2 text-sm text-zinc-400">
        {error.message || '前端渲染发生异常，你可以尝试重新加载或返回首页。'}
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-xs text-zinc-500">ref: {error.digest}</p>
      )}
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          重试
        </button>
        <Link
          href="/"
          className="rounded-lg border border-white/[0.1] bg-white/[0.03] px-4 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
        >
          返回首页
        </Link>
      </div>
    </main>
  );
}
