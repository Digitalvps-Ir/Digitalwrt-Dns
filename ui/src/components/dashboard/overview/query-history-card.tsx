'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { latinDigitLocale } from '@/lib/latin-digit-locale';

import { smartdnsServer, type DailyQueryCountResponse, type HourlyQueryCountResponse } from '@/lib/backend/server';
import { useUser } from '@/hooks/use-user';
import { paths } from '@/paths';
import { CardLoading } from './card-loading';

type Period = 'hourly' | 'daily';
type HistoryData = HourlyQueryCountResponse | DailyQueryCountResponse;
type HistoryPoint = { date: string; count: number };

function normalize(data: HistoryData, period: Period): HistoryPoint[] {
  if (period === 'hourly') {
    return (data as HourlyQueryCountResponse).hourly_query_count.map(item => ({ date: item.hour, count: item.query_count })).toReversed();
  }
  return (data as DailyQueryCountResponse).daily_query_count.map(item => ({ date: item.day, count: item.query_count })).toReversed();
}

function timestamp(date: string, period: Period): number {
  return new Date(period === 'daily' ? `${date} 00:00:00` : date).getTime();
}

function label(date: string, period: Period, locale: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  const digitLocale = latinDigitLocale(locale);
  return period === 'hourly'
    ? parsed.toLocaleTimeString(digitLocale, { hour: '2-digit', minute: '2-digit' })
    : parsed.toLocaleDateString(digitLocale, { month: 'short', day: 'numeric' });
}

export function QueryHistoryCard({ period }: { period: Period }): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { checkSessionError } = useUser();
  const router = useRouter();
  const [data, setData] = React.useState<HistoryData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [selection, setSelection] = React.useState<number[]>([]);

  React.useEffect(() => {
    let active = true;
    let inFlight = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const fetchData = async (): Promise<void> => {
      if (!active || document.visibilityState === 'hidden' || inFlight) return;
      inFlight = true;
      try {
        const result = period === 'hourly'
          ? await smartdnsServer.GetHourlyQueryCount()
          : await smartdnsServer.GetDailyQueryCount();
        if (!active) return;
        if (result.error) {
          await checkSessionError?.(result.error);
          setError(smartdnsServer.getErrorMessage(result.error));
          if (!retry) retry = setTimeout(() => { retry = null; void fetchData(); }, 10000);
        } else if (result.data) {
          setData(result.data);
          setError(null);
        }
      } catch {
        if (active) setError(t('Failed to load data'));
      } finally {
        inFlight = false;
      }
    };
    void fetchData();
    const timer = setInterval(() => { void fetchData(); }, 60000);
    const onVisibilityChange = (): void => { if (document.visibilityState === 'visible') void fetchData(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      clearInterval(timer);
      if (retry) clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [period, checkSessionError, t]);

  const points = data ? normalize(data, period) : [];
  const maximum = Math.max(1, ...points.map(point => point.count));
  const total = points.reduce((sum, point) => sum + point.count, 0);
  const title = period === 'hourly' ? t('Hourly Query Count') : t('Daily Query Count');

  const openLogs = (): void => {
    if (!data || points.length === 0) return;
    const startIndex = selection.length > 0 ? Math.min(...selection) : 0;
    const endIndex = selection.length > 0 ? Math.max(...selection) : points.length - 1;
    const start = timestamp(points[startIndex].date, period);
    const end = Math.min(timestamp(points[endIndex].date, period) + (period === 'hourly' ? 3600000 : 86400000), data.query_timestamp);
    const count = points.slice(startIndex, endIndex + 1).reduce((sum, point) => sum + point.count, 0);
    if (Number.isNaN(start) || Number.isNaN(end)) return;
    router.push(`${paths.dashboard.queryLog}?timestamp_before=${end}&timestamp_after=${start}&total_count=${count}`);
  };

  return (
    <CardLoading title={title} isLoading={!data && !error} errorMsg={error}>
      <div className="dw-history">
        <div className="dw-history-summary"><span>{t('Query Count')}</span><strong>{total.toLocaleString()}</strong><button type="button" onClick={openLogs} disabled={points.length === 0}>{t('Query Log')} ↗</button></div>
        <div className="dw-history-bars" role="group" aria-label={title}>
          {points.map((point, index) => {
            const selected = selection.length > 0 && index >= Math.min(...selection) && index <= Math.max(...selection);
            return <button
              key={`${point.date}-${index}`}
              type="button"
              className={`dw-history-bar${selected ? ' is-selected' : ''}`}
              aria-pressed={selected}
              aria-label={`${label(point.date, period, i18n.language)}: ${point.count.toLocaleString(latinDigitLocale(i18n.language))} ${t('Query Count')}`}
              title={`${label(point.date, period, i18n.language)} · ${point.count.toLocaleString(latinDigitLocale(i18n.language))}`}
              onClick={() => setSelection(previous => previous.length >= 2 ? [index] : [...previous, index])}
            ><i style={{ height: `${Math.max(3, (point.count / maximum) * 100)}%` }} /></button>;
          })}
        </div>
        <div className="dw-history-axis"><span>{points.length > 0 ? label(points[0].date, period, i18n.language) : ''}</span><span>{points.length > 0 ? label(points.at(-1)!.date, period, i18n.language) : ''}</span></div>
        {selection.length > 0 ? <button className="dw-history-clear" type="button" onClick={() => setSelection([])}>{t('Reset')}</button> : null}
      </div>
    </CardLoading>
  );
}
