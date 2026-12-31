import * as React from 'react';

// Adapted from the shadcn/ui Button component (MIT).
export function Button({ variant = 'outline', className = '', ...props }: React.ComponentProps<'button'> & {
  variant?: 'default' | 'outline' | 'destructive';
}) {
  return <button data-slot="button" data-variant={variant} type="button" className={`dw-shad-button ${className}`} {...props} />;
}
