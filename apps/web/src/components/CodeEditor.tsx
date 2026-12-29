'use client';

import dynamic from 'next/dynamic';
import type { CodeEditorProps } from './CodeEditorInner';

const DynamicCodeEditorInner = dynamic(() => import('./CodeEditorInner'), {
  ssr: false,
  loading: () => (
    <div className="min-h-[160px] w-full bg-[var(--bg-elevated)] px-3 py-2.5 font-mono text-[12px] text-zinc-500">
      正在加载编辑器…
    </div>
  ),
});

export function CodeEditor(props: CodeEditorProps) {
  return (
    <div
      className="w-full overflow-hidden bg-[var(--bg-elevated)]"
      style={props.minHeight ? { minHeight: props.minHeight } : undefined}
    >
      <DynamicCodeEditorInner {...props} />
    </div>
  );
}
