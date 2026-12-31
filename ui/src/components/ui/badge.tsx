import * as React from 'react';

// CSS variants for the shadcn/ui Badge pattern.
export function Badge({ className = '', tone = 'neutral', ...props }: React.ComponentProps<'span'> & {
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  return <span data-slot="badge" data-tone={tone} className={`dwd-badge ${className}`} {...props} />;
}
