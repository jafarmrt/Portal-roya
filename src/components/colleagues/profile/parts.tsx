import React from 'react';

/** One card of the profile page. `className` places it (the order on a phone). */
export const Card: React.FC<{ title?: string; icon?: React.ReactNode; action?: React.ReactNode; className?: string; children?: React.ReactNode }> = ({ title, icon, action, className = '', children }) => (
  <section aria-label={title} className={`bg-white rounded-3xl border border-line/70 shadow-card p-5 min-w-0 ${className}`}>
    {(title || action) && (
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-black text-ink flex items-center gap-2 [&>svg]:w-4 [&>svg]:h-4 [&>svg]:text-red-700">
          {icon}
          {title}
        </h2>
        {action}
      </div>
    )}
    {children}
  </section>
);

/** A small label with its value under it, beside an icon. */
export const Fact: React.FC<{ icon: React.ReactNode; label: string; children: React.ReactNode }> = ({ icon, label, children }) => (
  <div className="flex items-start gap-2.5 min-w-0 [&>svg]:w-4 [&>svg]:h-4 [&>svg]:mt-1 [&>svg]:shrink-0 [&>svg]:text-faint">
    {icon}
    <div className="min-w-0">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="text-sm font-bold text-ink break-words">{children}</dd>
    </div>
  </div>
);

export const addButtonClass = 'text-xs font-bold text-brand hover:underline underline-offset-4 flex items-center gap-1 py-1';
export const iconButtonClass = 'p-1.5 rounded-lg text-faint hover:bg-surface transition-colors';
