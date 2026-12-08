/**
 * Layout of the secondary tabs (Rapport, Parties, Profil): a centred column with a
 * display title, then sections. `Zone` is the lighter --panel surface used to set
 * a group apart by contrast (never a border).
 */
import type { ReactNode } from 'react';

export function Page({ eyebrow, title, subtitle, children }: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <main className="flex-1 px-8 pb-16 pt-4">
      <div className="mx-auto flex max-w-[1120px] flex-col gap-10">
        <header className="flex flex-col gap-1.5">
          {eyebrow && <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{eyebrow}</span>}
          <h1 className="font-display m-0 text-[40px] font-bold leading-[1.05]" style={{ letterSpacing: '-0.03em' }}>{title}</h1>
          {subtitle && <p className="m-0 text-[15px]" style={{ color: 'var(--text-2)' }}>{subtitle}</p>}
        </header>
        {children}
      </div>
    </main>
  );
}

/** A titled group of content; `action` sits at the right of the title. */
export function Section({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="section-label m-0">{label}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Lighter surface that sets a group apart (same role as the analysis panel). */
export function Zone({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-8 rounded-[28px] p-8 sm:p-10 ${className}`} style={{ background: 'var(--panel)' }}>
      {children}
    </div>
  );
}

/** Muted sentence shown when a list or a page has nothing yet. */
export function EmptyText({ children }: { children: ReactNode }) {
  return <p className="m-0 max-w-xl text-[15px] leading-relaxed" style={{ color: 'var(--muted)' }}>{children}</p>;
}
