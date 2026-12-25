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
      <div className="mb-4 rounded-full border border-rose-500/40 bg-rose-500/10 p-3">
        <AlertCircle className="h-6 w-6 text-rose-400" />
      </div>
      <h1 className="text-xl font-semibold text-slate-50">页面遇到了意外错误</h1>
      <p className="mt-2 text-sm text-slate-400">
        {error.message || '前端渲染发生异常，你可以尝试重新加载或返回首页。'}
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-xs text-slate-600">ref: {error.digest}</p>
      )}
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          重试
        </button>
        <Link
          href="/"
          className="rounded border border-slate-700 px-4 py-2 text-xs text-slate-200 hover:border-slate-500"
        >
          返回首页
        </Link>
      </div>
    </main>
  );
}
