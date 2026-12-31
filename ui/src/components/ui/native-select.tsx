import * as React from 'react';

// Adapted from the shadcn/ui Native Select registry component (MIT).
export function NativeSelect({ children, className, ...props }: React.ComponentProps<'select'>) {
  return <div data-slot="native-select-wrapper" className="dw-native-select">
    <select data-slot="native-select" className={className} {...props}>{children}</select>
    <span aria-hidden="true" />
  </div>;
}
