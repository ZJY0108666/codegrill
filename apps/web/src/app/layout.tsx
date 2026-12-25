import type { Metadata } from 'next';
import { TopNav } from '../components/TopNav';
import './globals.css';

export const metadata: Metadata = {
  title: 'CodeGrill — 基于真实代码仓库的硬核 AI 模拟面试官',
  description:
    '输入目标岗位 JD 与公开 GitHub 仓库，静态解析 AST 骨架并针对真实代码实现进行连环深挖追问。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="flex min-h-dvh flex-col antialiased selection:bg-emerald-500/30 selection:text-emerald-200">
        <TopNav />
        <div className="flex-1">{children}</div>
        <footer className="border-t border-white/[0.06] px-6 py-7 text-center font-mono text-[11px] text-slate-500 print:hidden">
          CodeGrill · 纯静态只读分析，绝不执行任何目标仓库代码 · 诊断报告与 STAR 建议仅供面试练习参考
        </footer>
      </body>
    </html>
  );
}
