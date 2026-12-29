import Link from 'next/link';
import { ArrowLeft, History, Terminal } from 'lucide-react';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-6 text-center">
      <Terminal className="mb-4 h-8 w-8 text-zinc-400" />
      <p className="font-mono text-sm text-zinc-500">404 · NOT FOUND</p>
      <h1 className="mt-2 text-2xl font-semibold text-zinc-50">页面或面试会话不存在</h1>
      <p className="mt-2 text-sm text-zinc-400">
        链接可能已失效或会话已过期，请返回首页发起新一轮模拟面试。
      </p>
      <div className="mt-6 flex items-center gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回首页
        </Link>
        <Link
          href="/history"
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-4 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
        >
          <History className="h-3.5 w-3.5" />
          历史记录
        </Link>
      </div>
    </main>
  );
}
