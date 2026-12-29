'use client';

import * as React from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import { useTranslation } from 'react-i18next';
import { useSnackbar } from 'notistack';

import { smartdnsServer, type Mertrics } from '@/lib/backend/server';
import { size2str } from '@/lib/utils';
import { paths } from '@/paths';

const CachedDomainsDialog = dynamic(() => import('./cached-domains-dialog').then(module => module.CachedDomainsDialog), { ssr: false });

const MAX_SAMPLES = 48;

function Sparkline({ values }: { values: number[] }): React.JSX.Element {
  const maximum = Math.max(1, ...values);
  const points = values.map((value, index) => {
    const x = (index / (MAX_SAMPLES - 1)) * 100;
    const y = 31 - (value / maximum) * 28;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');

  return (
    <svg className="dw-live-chart" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 32 H100" className="dw-live-chart-baseline" />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.7" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MetricsCards(): React.JSX.Element {
  const { t } = useTranslation();
  const { enqueueSnackbar } = useSnackbar();
  const [metrics, setMetrics] = React.useState<Mertrics | null>(null);
  const [samples, setSamples] = React.useState<number[]>(() => Array(MAX_SAMPLES).fill(0) as number[]);
  const [connected, setConnected] = React.useState(false);
  const [cacheDialogOpen, setCacheDialogOpen] = React.useState(false);
  const [clearingCache, setClearingCache] = React.useState(false);
  const closeCacheDialog = React.useCallback(() => setCacheDialogOpen(false), []);

  React.useEffect(() => {
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let active = true;

    const disconnect = (): void => {
      if (retry) clearTimeout(retry);
      retry = null;
      if (socket) {
        socket.onclose = null;
        socket.close();
        socket = null;
      }
      setConnected(false);
    };

    const connect = (): void => {
      if (!active || document.visibilityState === 'hidden' || socket) return;
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${protocol}://${window.location.host}/api/stats/metrics`);
      socket.onopen = () => setConnected(true);
      socket.onmessage = (event: MessageEvent) => {
        try {
          const next = JSON.parse(event.data as string) as Mertrics;
          setMetrics(next);
          setSamples(previous => [...previous.slice(1), Number(next.qps) || 0]);
        } catch { /* Ignore malformed telemetry and keep the last valid sample. */ }
      };
      socket.onclose = () => {
        socket = null;
        setConnected(false);
        if (active && document.visibilityState === 'visible') retry = setTimeout(connect, 3000);
      };
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') disconnect();
      else connect();
    };
    connect();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      disconnect();
    };
  }, []);

  const clearCache = async (): Promise<void> => {
    setClearingCache(true);
    try {
      const result = await smartdnsServer.FlushCache();
      enqueueSnackbar(t(result.error ? 'Clear Cache Failed' : 'Clear Cache Success'));
    } catch {
      enqueueSnackbar(t('Clear Cache Failed'));
    } finally {
      setClearingCache(false);
    }
  };

  const total = metrics?.total_query_count ?? 0;
  const blocked = metrics?.block_query_count ?? 0;
  const blockRate = total > 0 ? Math.min(100, (blocked / total) * 100) : 0;

  return (
    <section className="dw-operations" aria-label={t('Overview')}>
      <div className="dw-operations-main">
        <div className="dw-operations-heading">
          <div>
            <p className="dw-eyebrow">DIGITALWRT / DNS</p>
            <h1>{t('Overview')}</h1>
            <p className="dw-operations-subtitle">{t('Total Query Count')} · {t('Query Per Second')} · {t('Cache Hit Rate')}</p>
          </div>
          <span className={`dw-live-badge${connected ? ' is-connected' : ''}`} role="status">
            <span className="dw-live-dot" />{connected ? t('Live') : t('Connecting')}
          </span>
        </div>
        {metrics?.is_metrics_suspended ? <Alert severity="error" sx={{ mb: 2 }}>{t('Server request processing has been suspended, please check whether there is enough disk space.')}</Alert> : null}
        <div className="dw-operations-primary">
          <div className="dw-primary-stat">
            <span className="dw-stat-label">{t('Total Query Count')}</span>
            <strong>{metrics ? total.toLocaleString() : <CircularProgress size={26} color="inherit" />}</strong>
            <span className="dw-stat-caption">{t('Query Count')}</span>
          </div>
          <div className="dw-primary-stat dw-qps-stat">
            <span className="dw-stat-label">{t('Query Per Second')}</span>
            <strong>{Number(metrics?.qps ?? 0).toLocaleString()}</strong>
            <Sparkline values={samples} />
          </div>
        </div>
      </div>
      <div className="dw-operations-details">
        <Link className="dw-detail dw-detail-link" href={`${paths.dashboard.queryLog}?is_blocked=true`}>
          <span>{t('Blocked Query Count')} <span aria-hidden="true">↗</span></span>
          <strong>{blocked.toLocaleString()}</strong>
          <span className="dw-meter"><i style={{ width: `${blockRate}%` }} /></span>
          <small>{blockRate.toFixed(1)}%</small>
        </Link>
        <div className="dw-detail">
          <span>{t('Cache Hit Rate')}</span>
          <strong>{Number(metrics?.cache_hit_rate ?? 0).toFixed(1)}%</strong>
          <span className="dw-meter dw-meter-success"><i style={{ width: `${Math.min(100, Number(metrics?.cache_hit_rate ?? 0))}%` }} /></span>
          <small>{t('Cache Number')}: {Number(metrics?.cache_number ?? 0).toLocaleString()}</small>
        </div>
        <div className="dw-detail dw-detail-last">
          <span>{t('Average Query Time')}</span>
          <strong dir="ltr">{Number(metrics?.avg_query_time ?? 0).toLocaleString()} <em>ms</em></strong>
          <small>{t('Cache Memory Size')}: {size2str(metrics?.cache_memory_size ?? 0)}</small>
          <div className="dw-detail-actions">
            <button type="button" onClick={() => setCacheDialogOpen(true)}>{t('Cached Domains')}</button>
            <button type="button" disabled={clearingCache} onClick={() => { void clearCache(); }}>{t('Clear Cache')}</button>
          </div>
        </div>
      </div>
      {cacheDialogOpen ? <CachedDomainsDialog open={cacheDialogOpen} onClose={closeCacheDialog} /> : null}
    </section>
  );
}
