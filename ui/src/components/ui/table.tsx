import * as React from 'react';

// Adapted from the shadcn/ui Table component (MIT).
export function Table({ children, ...props }: React.ComponentProps<'table'>) {
  return <div data-slot="table-container" className="dw-engine-table-scroll dw-data-table">
    <table data-slot="table" {...props}>{children}</table>
  </div>;
}
