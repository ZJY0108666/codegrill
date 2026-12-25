'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { History, Play } from 'lucide-react';

function BrandMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1"
        y="1"
        width="26"
        height="26"
        rx="8"
        fill="rgba(16, 185, 129, 0.14)"
        stroke="rgba(52, 211, 153, 0.45)"
        strokeWidth="1.25"
      />
      <path
        d="M8.5 10.25L12.5 14L8.5 17.75"
        stroke="#34d399"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15 10.25H19.5M15 14H18.5M15 17.75H19.5"
        stroke="#e2e8f0"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TopNav() {
  const pathname = usePathname();
  const isHome = pathname === '/';
  const isHistory = pathname === '/history';

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#090b0f]/80 backdrop-blur-xl print:hidden">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
        <div className="flex items-center gap-7">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-slate-50 transition hover:opacity-90"
          >
            <BrandMark />
            <span className="text-[15px] font-semibold tracking-tight">CodeGrill</span>
          </Link>

          <nav className="flex items-center gap-1" aria-label="主导航">
            <Link
              href="/"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                isHome
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                  : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
              }`}
            >
              <Play className="h-3 w-3" />
              开始面试
            </Link>
            <Link
              href="/history"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                isHistory
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                  : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
              }`}
            >
              <History className="h-3 w-3" />
              历史记录
            </Link>
          </nav>
        </div>

        <span className="hidden items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 font-mono text-[11px] text-slate-400 sm:inline-flex">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          纯静态只读 · ≤ 200MB
        </span>
      </div>
    </header>
  );
}
