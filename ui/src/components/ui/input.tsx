import * as React from 'react';

// CSS-styled shadcn/ui Input pattern.
export function Input({ className = '', ...props }: React.ComponentProps<'input'>) {
  return <input data-slot="input" className={`dwd-input ${className}`} {...props} />;
}
