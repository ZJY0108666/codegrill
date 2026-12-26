'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FileText, History, Play } from 'lucide-react';

function BrandMark() {
  return (
    <svg
      width="26"
      height="26"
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
  const isDemo = pathname === '/demo';
  const isHistory = pathname === '/history';

  return (
    <header className="sticky top-4 z-30 mx-auto mt-4 w-fit max-w-[calc(100vw-1rem)] px-1 sm:max-w-[calc(100vw-2rem)] sm:px-2 print:hidden">
      <div className="flex items-center gap-2 rounded-full border border-white/[0.1] bg-[#0c0f16]/85 px-2.5 py-1.5 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl sm:gap-5 sm:px-4">
        <Link
          href="/"
          className="inline-flex shrink-0 items-center gap-2 text-slate-50 transition-opacity duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:opacity-85"
          aria-label="CodeGrill 首页"
        >
          <BrandMark />
          <span className="hidden text-sm font-semibold tracking-tight sm:inline">CodeGrill</span>
        </Link>

        <span className="h-4 w-px shrink-0 bg-white/[0.08]" aria-hidden="true" />

        <nav className="flex items-center gap-0.5 sm:gap-1" aria-label="主导航">
          <Link
            href="/"
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] sm:gap-1.5 sm:px-3 sm:text-xs ${
              isHome
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
            }`}
          >
            <Play className="h-3 w-3 shrink-0" />
            开始面试
          </Link>
          <Link
            href="/demo"
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] sm:gap-1.5 sm:px-3 sm:text-xs ${
              isDemo
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
            }`}
          >
            <FileText className="h-3 w-3 shrink-0" />
            示例报告
          </Link>
          <Link
            href="/history"
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] sm:gap-1.5 sm:px-3 sm:text-xs ${
              isHistory
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
            }`}
          >
            <History className="h-3 w-3 shrink-0" />
            历史记录
          </Link>
        </nav>

        <span className="hidden h-4 w-px bg-white/[0.08] md:block" aria-hidden="true" />

        <span className="hidden items-center gap-1.5 pr-1 font-mono text-[10px] text-slate-400 md:inline-flex">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          ≤ 200MB
        </span>
      </div>
    </header>
  );
}
