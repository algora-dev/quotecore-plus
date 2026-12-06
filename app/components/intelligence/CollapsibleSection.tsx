'use client';
import { useState, type ReactNode } from 'react';

interface CollapsibleSectionProps {
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'neutral' | 'success' | 'warning' | 'accent';
  defaultOpen?: boolean;
  id?: string;
  children: ReactNode;
}

/**
 * Clean expandable/collapsible panel for secondary or technical Intelligence
 * details so the primary estimating workflow stays uncluttered.
 */
export function CollapsibleSection({
  title,
  subtitle,
  badge,
  badgeTone = 'neutral',
  defaultOpen = false,
  id,
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="qc-intel-collapse" id={id} data-open={open}>
      <button
        type="button"
        className="qc-intel-collapse-trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="qc-intel-collapse-heading">
          <span className="qc-intel-collapse-title">{title}</span>
          {subtitle && <span className="qc-intel-collapse-sub">{subtitle}</span>}
        </div>
        <div className="qc-intel-collapse-meta">
          {badge && (
            <span className="qc-intel-pill" data-tone={badgeTone}>
              {badge}
            </span>
          )}
          <span className="qc-intel-chevron" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
        </div>
      </button>
      {open && <div className="qc-intel-collapse-body">{children}</div>}
    </section>
  );
}
