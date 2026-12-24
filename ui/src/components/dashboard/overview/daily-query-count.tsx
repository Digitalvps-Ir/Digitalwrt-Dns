import * as React from 'react';
import { QueryHistoryCard } from './query-history-card';

export function DailyQueryCountCard(): React.JSX.Element {
  return <QueryHistoryCard period="daily" />;
}
