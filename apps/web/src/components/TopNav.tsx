'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FileText, History, Play } from 'lucide-react';

function BrandMark() {
  return (
    <svg
      width="24"
      height="24"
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
        rx="6"
        fill="rgba(255, 255, 255, 0.06)"
        stroke="rgba(255, 255, 255, 0.16)"
        strokeWidth="1.25"
      />
      <path
        d="M8.5 10.25L12.5 14L8.5 17.75"
        stroke="#FAFAFA"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15 10.25H19.5M15 14H18.5M15 17.75H19.5"
        stroke="#A1A1AA"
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
    <header className="sticky top-0 z-30 h-14 w-full overflow-x-clip border-b border-[var(--border-subtle)] bg-[#0A0A0B]/85 backdrop-blur-md print:hidden">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        <Link
          href="/"
          className="inline-flex shrink-0 items-center gap-2 text-zinc-100 transition-opacity duration-150 hover:opacity-80 sm:gap-2.5"
          aria-label="CodeGrill 首页"
        >
          <BrandMark />
          <span className="text-[13px] font-semibold tracking-tight sm:text-sm">CodeGrill</span>
        </Link>

        <nav className="flex min-w-0 items-center gap-0.5 sm:gap-1" aria-label="主导航">
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors duration-150 sm:px-3 sm:text-xs ${
              isHome
                ? 'bg-white/[0.08] text-zinc-100'
                : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
            }`}
          >
            <Play className="hidden h-3 w-3 shrink-0 sm:inline-block" />
            开始面试
          </Link>
          <Link
            href="/demo"
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors duration-150 sm:px-3 sm:text-xs ${
              isDemo
                ? 'bg-white/[0.08] text-zinc-100'
                : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
            }`}
          >
            <FileText className="hidden h-3 w-3 shrink-0 sm:inline-block" />
            示例报告
          </Link>
          <Link
            href="/history"
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors duration-150 sm:px-3 sm:text-xs ${
              isHistory
                ? 'bg-white/[0.08] text-zinc-100'
                : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
            }`}
          >
            <History className="hidden h-3 w-3 shrink-0 sm:inline-block" />
            历史记录
          </Link>
        </nav>
      </div>
    </header>
  );
}
