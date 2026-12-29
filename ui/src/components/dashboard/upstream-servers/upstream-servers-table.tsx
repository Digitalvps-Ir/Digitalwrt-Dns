"use client"

import * as React from 'react';
import { useMemo, useState } from 'react';
import {
  MaterialReactTable,
  useMaterialReactTable,
  type MRT_ColumnDef as MRTColumnDef,
} from 'material-react-table';
import { Card, IconButton, Tooltip } from '@mui/material';
import useMediaQuery from '@mui/material/useMediaQuery';
import RefreshIcon from '@mui/icons-material/Refresh';
import { createTheme, useColorScheme } from '@mui/material/styles';
import { type UpStreamServers, smartdnsServer } from '@/lib/backend/server';
import { upstreamPresentation } from '@/lib/upstream-server-display';
import { useUser } from '@/hooks/use-user';
import { useTranslation } from 'react-i18next';
import { latinDigitLocale } from '@/lib/latin-digit-locale';
import { MRT_Localization_EN } from 'material-react-table/locales/en';
import { MRT_Localization_FA } from 'material-react-table/locales/fa';
import { MRT_Localization_ZH_HANS } from 'material-react-table/locales/zh-Hans';
import { type SnackbarOrigin, SnackbarProvider } from 'notistack';

function TableUpstreamServers(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const isMobile = useMediaQuery('(max-width:900px)');
  const [showFullTable, setShowFullTable] = useState(false);
  const [mobileSearch, setMobileSearch] = useState('');
  const [data, setData] = useState<UpStreamServers[]>([]);
  const [isError, setIsError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const COLUMN_VISIBILITY_KEY = 'upstream-servers-table-column-visibility';
  const COLUMN_SIZING_KEY = 'upstream-servers-table-column-sizing';

  const savedColumnVisibility = localStorage.getItem(COLUMN_VISIBILITY_KEY);
  const savedColumnSizing = localStorage.getItem(COLUMN_SIZING_KEY);

  let jsonParsedColumnVisibility: Record<string, boolean> = {};
  let jsonParsedColumnSizing: Record<string, number> = {};

  try {
    if (savedColumnVisibility) {
      jsonParsedColumnVisibility = JSON.parse(savedColumnVisibility) as Record<string, boolean>;
    }
  } catch {
    localStorage.removeItem(COLUMN_VISIBILITY_KEY);
    jsonParsedColumnVisibility = {};
  }

  try {
    if (savedColumnSizing) {
      jsonParsedColumnSizing = JSON.parse(savedColumnSizing) as Record<string, number>;
    }
  } catch {
    localStorage.removeItem(COLUMN_SIZING_KEY);
    jsonParsedColumnSizing = {};
  }

  const initialColumnVisibility = jsonParsedColumnVisibility || {};
  const [columnVisibility, setColumnVisibility] = React.useState(initialColumnVisibility);
  const [columnSizing, setColumnSizing] = React.useState(jsonParsedColumnSizing);

  const columns = useMemo<MRTColumnDef<UpStreamServers>[]>(
    () => [
      {
        accessorKey: 'host',
        header: t('Host'),
        size: 250,
        enableSorting: false,
      },
      {
        accessorKey: 'ip',
        header: t('IP'),
        enableSorting: false,
        size: 330,
      },
      {
        accessorKey: 'port',
        header: t('Port'),
        size: 80,
        enableSorting: false,
      },
      {
        accessorKey: 'server_type',
        header: t('Type'),
        size: 100,
      },
      {
        accessorKey: 'security',
        header: t('Security'),
        size: 148,
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        size: 110,
        Cell: ({ row }) => <span title={row.original.total_query_count === 0 ? t('No upstream queries have been recorded yet.') : undefined}>{row.original.status}</span>,
      },
      {
        accessorKey: 'query_success_rate',
        header: t('Success Rate'),
        enableSorting: true,
        size: 160,
        Cell: ({ cell }) => {
          if (cell.row.original.total_query_count === 0) return <span aria-label={t('Not measured')}>—</span>;
          const rate = cell.getValue<number>();
          return <span>{rate} %</span>;
        },
      },
      {
        accessorKey: 'avg_time',
        header: t('Avg Time'),
        enableSorting: true,
        size: 140,
        Cell: ({ cell }) => {
          if (cell.row.original.total_query_count === 0) return <span aria-label={t('Not measured')}>—</span>;
          const avgTime = cell.getValue<number>();
          if (avgTime < 0) {
            return <span>N/A</span>;
          }
          return <span>{avgTime} ms</span>;
        },
      },
      {
        accessorKey: 'total_query_count',
        header: t('Total Query Count'),
        enableSorting: true,
        size: 200,
      },
      {
        accessorKey: 'total_query_success',
        header: t('Total Success Number'),
        enableSorting: true,
        size: 220,
      },
    ],
    [t],
  );

  const { checkSessionError } = useUser();
  const [errorMsg, setErrorMsg] = useState("");
  const tableLocales = i18n.language === 'fa-IR' ? MRT_Localization_FA : i18n.language === 'zh-CN' ? MRT_Localization_ZH_HANS : MRT_Localization_EN;

  const fetchData = React.useCallback(async (): Promise<void> => {
    setIsLoading(true);
    const ret = await smartdnsServer.GetUpstreamServers();
    if (ret.error) {
      await checkSessionError?.(ret.error);
      setErrorMsg(smartdnsServer.getErrorMessage(ret.error));
      setIsError(true);
      setIsLoading(false);
      return;
    }

    if (ret.data === null || ret.data === undefined) {
      setIsError(true);
      setErrorMsg(t('No data returned.'));
      setIsLoading(false);
      return;
    }

    const translatedData = ret.data.map((item: UpStreamServers) => {
      const presentation = upstreamPresentation(item);
      return {
        ...item,
        security: t(presentation.securityKey),
        status: t(presentation.statusKey),
      };
    });

    setData(translatedData);
    setIsError(false);
    setIsLoading(false);
  }, [checkSessionError, t]);

  React.useEffect(() => {
    fetchData().catch((_error: unknown) => {
      // NOOP
    });
  }, [fetchData]);


  const { colorScheme } = useColorScheme();
  const tableTheme = React.useMemo(
    () => createTheme({ palette: { mode: colorScheme === 'dark' ? 'dark' : 'light' } }),
    [colorScheme],
  );
  const baseBackgroundColor = tableTheme.palette.background.paper;

  const table = useMaterialReactTable({
    columns,
    data,
    localization: tableLocales,
    enableColumnResizing: true,
    enableColumnOrdering: false,
    enableColumnActions: false,
    enableColumnFilters: false,
    enableSorting: true,
    enableClickToCopy: window.isSecureContext,
    enableGlobalFilter: true,
    enableColumnFilterModes: false,
    enableColumnPinning: true,
    enableColumnDragging: false,
    enableKeyboardShortcuts: false,
    enablePagination: false,
    enableGlobalFilterRankedResults: false,
    muiToolbarAlertBannerProps: errorMsg.length > 0
      ? {
        color: 'error',
        children: errorMsg,
      }
      : undefined,
    renderTopToolbarCustomActions: () => (
      <Tooltip arrow title={t("Refresh Data")}>
        <IconButton onClick={async () => fetchData()}>
          <RefreshIcon />
        </IconButton>
      </Tooltip>
    ),
    onColumnVisibilityChange: (updaterOrValue) => {
        setColumnVisibility((prev) => {
          const newVisibility =
              typeof updaterOrValue === 'function'
                  ? updaterOrValue(prev)
                  : updaterOrValue;
          localStorage.setItem(COLUMN_VISIBILITY_KEY, JSON.stringify(newVisibility));
          return newVisibility;
        });
    },
    onColumnSizingChange: (updaterOrValue) => {
      setColumnSizing((prev) => {
          const newSizing =
            typeof updaterOrValue === 'function'
              ? updaterOrValue(prev)
              : updaterOrValue;
          localStorage.setItem(COLUMN_SIZING_KEY, JSON.stringify(newSizing));
          return newSizing;
        });
    },
    initialState: {
      showGlobalFilter: true,
      columnVisibility,
      columnSizing,
    },
    state: {
      showAlertBanner: isError,
      showProgressBars: isLoading,
      showSkeletons: isLoading,
      columnVisibility,
      columnSizing,
    },
    mrtTheme: (_theme) => ({
      baseBackgroundColor,
    }),
  });

  if (!isMobile) return <MaterialReactTable table={table} />;

  const visibleServers = data.filter(server => `${server.host} ${server.ip}`.toLowerCase().includes(mobileSearch.toLowerCase()));
  return (
    <section className="dw-mobile-list" aria-label={t('Upstream Servers')}>
      <div className="dw-mobile-list-toolbar">
        <input aria-label={t('Search')} placeholder={t('Search')} value={mobileSearch} onChange={(event) => setMobileSearch(event.target.value)} />
        <button type="button" disabled={isLoading} onClick={() => { void fetchData(); }}>{t('Refresh Data')}</button>
        <button type="button" onClick={() => setShowFullTable(previous => !previous)}>{t(showFullTable ? 'Card view' : 'Full table')}</button>
      </div>
      {isError ? <div className="dw-mobile-empty" role="alert">{errorMsg}</div> : null}
      {isLoading ? <div className="dw-mobile-empty">{t('Loading')}</div> : null}
      {!isLoading && !isError && visibleServers.some(server => server.total_query_count === 0) ? <p className="dw-mobile-upstream-hint">{t('No upstream queries have been recorded yet.')}</p> : null}
      {!isLoading && !isError && visibleServers.length === 0 ? <div className="dw-mobile-empty">{t('No data returned.')}</div> : null}
      {!showFullTable && visibleServers.map((server, index) => (
        <article className="dw-mobile-data-card" key={`${server.ip}-${server.port}-${index}`}>
          <div className="dw-mobile-data-heading"><h2 dir="ltr">{server.host || server.ip}</h2><span className="dw-mobile-status">{server.status}</span></div>
          <div className="dw-mobile-data-grid">
            <div><small>{t('IP')}</small><strong dir="ltr">{server.ip}:{server.port}</strong></div>
            <div><small>{t('Type')}</small><strong dir="ltr">{server.server_type}</strong></div>
            <div><small>{t('Security')}</small><strong>{server.security}</strong></div>
            <div><small>{t('Success Rate')}</small><strong dir="ltr">{server.total_query_count === 0 ? '—' : `${server.query_success_rate}%`}</strong></div>
            <div><small>{t('Avg Time')}</small><strong dir="ltr">{server.total_query_count === 0 ? '—' : server.avg_time < 0 ? 'N/A' : `${server.avg_time} ms`}</strong></div>
            <div><small>{t('Total Query Count')}</small><strong>{server.total_query_count.toLocaleString(latinDigitLocale(i18n.language))}</strong></div>
          </div>
        </article>
      ))}
      {showFullTable ? <MaterialReactTable table={table} /> : null}
    </section>
  );
};

export function UpstreamServersTable(): React.JSX.Element {

  const [state, setState] = React.useState<SnackbarOrigin>({
    vertical: 'top',
    horizontal: 'left',
  });

  React.useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 600px)');
    const handleMediaQueryChange = (event: MediaQueryListEvent): void => {
      if (event.matches) {
        setState({ vertical: 'top', horizontal: 'left' });
      } else {
        setState({ vertical: 'bottom', horizontal: 'left' });
      }
    };

    if (mediaQuery.matches) {
      setState({ vertical: 'top', horizontal: 'left' });
    } else {
      setState({ vertical: 'bottom', horizontal: 'left' });
    }

    mediaQuery.addEventListener('change', handleMediaQueryChange);

    return () => {
      mediaQuery.removeEventListener('change', handleMediaQueryChange);
    };
  }, [setState]);

  return (
    <SnackbarProvider
      anchorOrigin={state}
      maxSnack={5} autoHideDuration={6000}>
      <Card>
        <TableUpstreamServers />
      </Card>
    </SnackbarProvider>
  );
}
