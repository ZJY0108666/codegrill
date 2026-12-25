'use client';

import { useRef, type ReactNode } from 'react';

interface SpotlightShellProps {
  children: ReactNode;
  className?: string;
  innerClassName?: string;
  delayMs?: number;
}

export function SpotlightShell({
  children,
  className = '',
  innerClassName = '',
  delayMs = 0,
}: SpotlightShellProps) {
  const outerRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const el = outerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${event.clientX - rect.left}px`);
    el.style.setProperty('--my', `${event.clientY - rect.top}px`);
  };

  return (
    <div
      ref={outerRef}
      onMouseMove={handleMouseMove}
      style={delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined}
      className={`double-bezel-outer spotlight-shell animate-spring-in ${className}`}
    >
      <div className={`double-bezel-inner ${innerClassName}`}>{children}</div>
    </div>
  );
}
