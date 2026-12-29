import type { Metadata } from 'next';
import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import { TopNav } from '../components/TopNav';
import './globals.css';

export const metadata: Metadata = {
  title: 'CodeGrill — 基于真实代码仓库的硬核 AI 模拟面试官',
  description:
    '输入目标岗位 JD 与公开 GitHub 仓库，静态解析核心代码结构并针对真实代码实现进行连环深挖追问。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] font-sans text-[var(--text-primary)] antialiased selection:bg-blue-500/25 selection:text-zinc-50">
        <TopNav />
        <div className="flex-1">{children}</div>
        <footer className="flex h-12 shrink-0 items-center justify-center border-t border-[var(--border-subtle)] px-6 text-center font-mono text-[11px] text-[var(--text-muted)] print:hidden">
          CodeGrill · 纯静态只读 · 诊断结果仅供面试练习参考
        </footer>
      </body>
    </html>
  );
}
