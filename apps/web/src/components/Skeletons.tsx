export function WorkspaceSkeleton() {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3"
      role="status"
      aria-label="正在加载面试工作台"
    >
      <div className="surface-card flex h-12 shrink-0 items-center justify-between gap-3 rounded-xl px-4">
        <div className="flex items-center gap-2.5">
          <div className="h-5 w-5 animate-pulse rounded-md bg-white/[0.06]" />
          <div className="h-4 w-44 animate-pulse rounded-md bg-white/[0.06]" />
          <div className="hidden h-5 w-20 animate-pulse rounded-md bg-white/[0.06] sm:block" />
          <div className="hidden h-5 w-24 animate-pulse rounded-md bg-white/[0.06] md:block" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-7 w-20 animate-pulse rounded-lg bg-white/[0.06]" />
          <div className="h-7 w-16 animate-pulse rounded-lg bg-white/[0.06]" />
        </div>
      </div>

      <div className="surface-card flex h-10 shrink-0 gap-2 rounded-xl p-1 lg:hidden">
        <div className="h-full flex-1 animate-pulse rounded-lg bg-white/[0.06]" />
        <div className="h-full flex-1 animate-pulse rounded-lg bg-white/[0.04]" />
        <div className="h-full flex-1 animate-pulse rounded-lg bg-white/[0.04]" />
      </div>

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-12">
        <div className="surface-card flex min-h-[420px] flex-col overflow-hidden rounded-xl lg:col-span-7 lg:min-h-0">
          <div className="flex-1 space-y-4 p-5">
            <div className="space-y-2.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="h-3.5 w-32 animate-pulse rounded-md bg-white/[0.06]" />
                <div className="h-5 w-36 animate-pulse rounded-md bg-white/[0.06]" />
              </div>
              <div className="h-4 w-11/12 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-4 w-4/5 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-4 w-2/3 animate-pulse rounded-md bg-white/[0.06]" />
            </div>

            <div className="ml-6 space-y-2 rounded-lg border border-white/[0.05] bg-white/[0.02] p-4">
              <div className="h-3 w-16 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-3.5 w-3/4 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-3.5 w-1/2 animate-pulse rounded-md bg-white/[0.06]" />
            </div>
          </div>

          <div className="shrink-0 space-y-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between">
              <div className="h-6 w-36 animate-pulse rounded-full bg-white/[0.06]" />
              <div className="hidden h-5 w-40 animate-pulse rounded-full bg-white/[0.05] sm:block" />
            </div>
            <div className="h-20 w-full animate-pulse rounded-xl bg-white/[0.06]" />
            <div className="h-10 w-full animate-pulse rounded-lg bg-white/[0.08]" />
          </div>
        </div>

        <div className="hidden min-h-0 flex-col gap-3 lg:col-span-5 lg:flex">
          <div className="surface-card flex h-10 shrink-0 gap-1 rounded-xl p-1">
            <div className="h-full flex-1 animate-pulse rounded-lg bg-white/[0.06]" />
            <div className="h-full flex-1 animate-pulse rounded-lg bg-white/[0.04]" />
          </div>
          <div className="surface-card flex min-h-0 flex-1 flex-col gap-3 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="h-4 w-32 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-4 w-14 animate-pulse rounded-md bg-white/[0.06]" />
            </div>
            <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] p-3">
              <div className="h-3.5 w-3/4 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-3.5 w-1/2 animate-pulse rounded-md bg-white/[0.06]" />
            </div>
            <div className="min-h-0 flex-1 space-y-2.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] p-3.5">
              {['w-2/3', 'w-11/12', 'w-4/5', 'w-3/4', 'w-1/2', 'w-5/6', 'w-3/5', 'w-2/3'].map(
                (width, idx) => (
                  <div key={idx} className={`h-3.5 animate-pulse rounded-md bg-white/[0.06] ${width}`} />
                ),
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HistorySkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="正在加载历史记录">
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-xl p-5"
        >
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="h-4 w-44 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-4 w-16 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-4 w-20 animate-pulse rounded-md bg-white/[0.05]" />
            </div>
            <div className="h-3 w-56 animate-pulse rounded-md bg-white/[0.05]" />
          </div>
          <div className="flex items-center gap-3">
            <div className="h-6 w-16 animate-pulse rounded-md bg-white/[0.06]" />
            <div className="h-4 w-4 animate-pulse rounded-md bg-white/[0.05]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ReportSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="正在加载诊断报告">
      <div className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-xl p-6 sm:p-7">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="h-3.5 w-64 max-w-full animate-pulse rounded-md bg-white/[0.06]" />
          <div className="h-7 w-72 max-w-full animate-pulse rounded-md bg-white/[0.07]" />
          <div className="space-y-2 pt-1">
            <div className="h-3.5 w-full max-w-2xl animate-pulse rounded-md bg-white/[0.05]" />
            <div className="h-3.5 w-4/5 max-w-xl animate-pulse rounded-md bg-white/[0.05]" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-9 w-28 animate-pulse rounded-lg bg-white/[0.08]" />
          <div className="h-9 w-24 animate-pulse rounded-lg bg-white/[0.06]" />
          <div className="h-9 w-24 animate-pulse rounded-lg bg-white/[0.06]" />
          <div className="h-9 w-16 animate-pulse rounded-lg bg-white/[0.06]" />
        </div>
      </div>

      <div className="surface-card rounded-xl p-6 sm:p-7">
        <div className="mb-5 h-5 w-32 animate-pulse rounded-md bg-white/[0.06]" />
        <div className="grid items-center gap-6 md:grid-cols-2">
          <div className="mx-auto aspect-[320/232] w-full max-w-[320px] animate-pulse rounded-xl bg-white/[0.04]" />
          <div className="space-y-3">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="space-y-2 rounded-lg border border-white/[0.05] px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <div className="h-3.5 w-24 animate-pulse rounded-md bg-white/[0.06]" />
                  <div className="h-3.5 w-16 animate-pulse rounded-md bg-white/[0.06]" />
                </div>
                <div className="h-1.5 w-full animate-pulse rounded-full bg-white/[0.06]" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1].map((idx) => (
          <div key={idx} className="surface-card space-y-3 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="h-4 w-40 animate-pulse rounded-md bg-white/[0.06]" />
              <div className="h-5 w-14 animate-pulse rounded-md bg-white/[0.06]" />
            </div>
            <div className="h-7 w-full animate-pulse rounded-md bg-white/[0.05]" />
            <div className="h-3.5 w-11/12 animate-pulse rounded-md bg-white/[0.06]" />
            <div className="h-3.5 w-3/4 animate-pulse rounded-md bg-white/[0.05]" />
          </div>
        ))}
      </div>
    </div>
  );
}
