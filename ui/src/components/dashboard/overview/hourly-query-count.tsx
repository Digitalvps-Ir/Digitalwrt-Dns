import * as React from 'react';
import { QueryHistoryCard } from './query-history-card';

export function HourlyQueryCountCard(): React.JSX.Element {
  return <QueryHistoryCard period="hourly" />;
}
