import * as React from 'react';

// Adapted from the shadcn/ui Card registry component (MIT).
export function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card" className={className} {...props} />;
}

export function CardHeader(props: React.ComponentProps<'div'>) {
  return <div data-slot="card-header" {...props} />;
}

export function CardContent(props: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" {...props} />;
}
