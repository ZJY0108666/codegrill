import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CodeGrill — 基于真实代码仓库的硬核 AI 模拟面试官',
  description:
    '输入目标岗位 JD 与公开 GitHub 仓库，静态解析 AST 骨架并针对真实代码实现进行 6 轮追问拷打。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
