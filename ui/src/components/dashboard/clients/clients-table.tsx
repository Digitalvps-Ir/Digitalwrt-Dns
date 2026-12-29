"use client"

import * as React from 'react';
import { useMemo, useState } from 'react';
import {
  MaterialReactTable,
  useMaterialReactTable,
  type MRT_ColumnFilterFnsState as MRTColumnFilterFnsState,
  type MRT_ColumnDef as MRTColumnDef,
  type MRT_ColumnFiltersState as MRTColumnFiltersState,
  type MRT_PaginationState as MRTPaginationState,
  type MRT_SortingState as MRTSortingState,
  MRT_ActionMenuItem as MRTActionMenuItem,
  type MRT_Row as MRTRow,
  type MRT_Cell as MRTCell,
  type MRT_TableInstance as MRTTableInstance,
} from 'material-react-table';
import { Card, IconButton, Tooltip } from '@mui/material';
import useMediaQuery from '@mui/material/useMediaQuery';
import { createTheme, useColorScheme } from '@mui/material/styles';
import RefreshIcon from '@mui/icons-material/Refresh';
import {
  QueryClient,
  QueryClientProvider,
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { type ClientList, type QueryClientsParams, smartdnsServer } from '@/lib/backend/server';
import { useUser } from '@/hooks/use-user';
import { useTranslation } from 'react-i18next';
import { latinDigitLocale } from '@/lib/latin-digit-locale';
import { MRT_Localization_EN } from 'material-react-table/locales/en';
import { MRT_Localization_FA } from 'material-react-table/locales/fa';
import { MRT_Localization_ZH_HANS } from 'material-react-table/locales/zh-Hans';
import { Delete, Domain } from '@mui/icons-material';
import { type SnackbarOrigin, SnackbarProvider, useSnackbar } from 'notistack';
import { MobilePager } from '@/components/dashboard/layout/mobile-pager';


interface UserApiResponse {
  data: ClientList[];
  meta: {
    totalRowCount: number;
  };
};

interface PageCursor {
  pageNumber: number;
  firstID: number;
  lastID: number;
}

function TableClients(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const isMobile = useMediaQuery('(max-width:900px)');
  const [showFullTable, setShowFullTable] = useState(false);
  const mobileIpRef = React.useRef<HTMLInputElement>(null);

  const COLUMN_VISIBILITY_KEY = 'clients-table-column-visibility';
  const COLUMN_SIZING_KEY = 'clients-table-column-sizing';
  const PAGINATION_KEY = 'clients-table-pagination';

  const savedColumnVisibility = localStorage.getItem(COLUMN_VISIBILITY_KEY);
  const savedColumnSizing = localStorage.getItem(COLUMN_SIZING_KEY);
  const savedPagination = localStorage.getItem(PAGINATION_KEY);

  let jsonParsedColumnVisibility: Record<string, boolean> = {};
  let jsonParsedColumnSizing: Record<string, number> = {};
  let jsonParsedPagination: MRTPaginationState = { pageIndex: 0, pageSize: 10 };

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

  try {
    if (savedPagination) {
      jsonParsedPagination = JSON.parse(savedPagination) as MRTPaginationState;
    }
  } catch {
    localStorage.removeItem(PAGINATION_KEY);
    jsonParsedPagination = { pageIndex: 0, pageSize: 10 };
  }

  const initialColumnVisibility = jsonParsedColumnVisibility || {};
  const [columnVisibility, setColumnVisibility] = React.useState(initialColumnVisibility);
  const [columnSizing, setColumnSizing] = React.useState(jsonParsedColumnSizing);

  const columns = useMemo<MRTColumnDef<ClientList>[]>(
    () => [
      {
        accessorKey: 'id',
        header: t('ID'),
        size: 110,
        enableColumnActions: false,
        columnFilterModeOptions: ['equals'],
      },
      {
        accessorKey: 'client_ip',
        header: t('Client IP'),
        size: 360,
        enableColumnActions: false,
        columnFilterModeOptions: ['contains', 'equals'],
      },
      {
        accessorKey: 'mac',
        header: t('Mac Address'),
        size: 240,
        enableColumnActions: false,
        columnFilterModeOptions: ['equals'],
      },
      {
        accessorKey: 'hostname',
        header: t('Host Name'),
        size: 250,
        enableColumnActions: false,
        columnFilterModeOptions: ['equals'],
      },
      {
        accessorKey: 'last_query_timestamp',
        header: t('Last Query Time'),
        Cell: ({ cell }) => {
          const timestamp = cell.getValue<string>();
          const localTime = new Date(timestamp).toLocaleString(latinDigitLocale(i18n.language));
          return <span>{localTime}</span>;
        },
        columnFilterModeOptions: ['equals'],
        enableColumnActions: false,
        size: 120,
      },
    ],
    [t, i18n.language],
  );

  const { checkSessionError } = useUser();
  const [columnFilters, setColumnFilters] = useState<MRTColumnFiltersState>(
    [],
  );
  React.useEffect(() => {
    if (mobileIpRef.current) {
      const ip = columnFilters.find(filter => filter.id === 'client_ip')?.value;
      mobileIpRef.current.value = typeof ip === 'string' ? ip : '';
    }
  }, [columnFilters]);
  const [columnFilterFns, setColumnFilterFns] =
    useState<MRTColumnFilterFnsState>(
      () => Object.fromEntries(
        columns.map(({ accessorKey }) => {
          return [accessorKey, 'equals'];
        })
      ) as MRTColumnFilterFnsState
    );
  const [shouldFetchData, setShouldFetchData] = useState(false);
  const [globalFilter, setGlobalFilter] = useState('');
  const [errorMsg, setErrorMsg] = useState("Error loading data");
  const [sorting, setSorting] = useState<MRTSortingState>([]);
  const lastPage = React.useRef(0);
  const pageCursor = React.useRef<PageCursor | null>(null);
  const [pagination, setPagination] = useState<MRTPaginationState>(jsonParsedPagination);
  const [totalRowCount, setTotalRowCount] = useState(0);
  const totalCountFromParams = React.useRef(false);
  const tableLocales = i18n.language === 'fa-IR' ? MRT_Localization_FA : i18n.language === 'zh-CN' ? MRT_Localization_ZH_HANS : MRT_Localization_EN;
  const { enqueueSnackbar } = useSnackbar();
  const [isActionAlignRight] = React.useState<boolean>(() => typeof window !== 'undefined' && window.innerWidth >= 1200);

  React.useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const filters: MRTColumnFiltersState = [];

    for (const [key, value] of searchParams.entries()) {
      if (!columns.some((column) => column.accessorKey === key)) {
        continue;
      }

      filters.push({ id: key, value });
    }

    setColumnFilters(filters);
    if (!shouldFetchData) {
      setShouldFetchData(true);
    }
  }, [shouldFetchData, columns, pagination]);

  const {
    data: { data = [], meta } = {},
    isError,
    isRefetching,
    isLoading,
    refetch,
  } = useQuery<UserApiResponse>({
    enabled: shouldFetchData,
    queryKey: [
      'table-data',
      columnFilterFns,
      columnFilters,
      globalFilter,
      pagination.pageIndex,
      pagination.pageSize,
      sorting,
    ],
    queryFn: async () => {
      const currentPageNumber = pagination.pageIndex + 1;
      const queryParam: QueryClientsParams = {
        'page_num': currentPageNumber,
        'page_size': pagination.pageSize,
      };

      if (totalCountFromParams.current) {
        totalCountFromParams.current = false;
        queryParam['total_count'] = totalRowCount;
      }

      if (pageCursor.current !== null && pageCursor.current !== undefined) {
        if (currentPageNumber > lastPage.current && currentPageNumber === lastPage.current + 1) {
          if (pageCursor.current.lastID >= 0) {
            queryParam['cursor'] = pageCursor.current.lastID;
            queryParam['total_count'] = totalRowCount;
            queryParam['cursor_direction'] = 'next';
          }
        } else if (currentPageNumber < lastPage.current && currentPageNumber === lastPage.current - 1) {
          if (pageCursor.current.firstID >= 0) {
            queryParam['cursor'] = pageCursor.current.firstID;
            queryParam['total_count'] = totalRowCount;
            queryParam['cursor_direction'] = 'prev';
          }
        }
      }

      lastPage.current = currentPageNumber;

      for (const filter of columnFilters) {
        if (filter.id === null || filter.id === undefined || filter.value === null || filter.value === undefined) {
          continue;
        }

        if (filter.id === 'last_query_timestamp') {
          const timerange = filter.value as string[];
          if (timerange.length === 2) {
            if (timerange[0]) {
              queryParam['timestamp_after'] = new Date(timerange[0]).getTime();
            }

            if (timerange[1]) {
              queryParam['timestamp_before'] = new Date(timerange[1]).getTime();
            }
          }
        }

        const filterId = filter.id as keyof QueryClientsParams;
        queryParam[filterId] = filter.value as string;
      }

      const data = await smartdnsServer.GetClients(queryParam);
      if (data.error) {
        await checkSessionError?.(data.error);
        setErrorMsg(smartdnsServer.getErrorMessage(data.error));
        throw new Error(errorMsg);
      }

      if (data.data === null || data.data === undefined) {
        setErrorMsg('Error loading data');
        throw new Error(errorMsg);
      }

      const totalCount = data.data.total_count;
      if (data.data.client_list.length > 0) {
        const newPageCursor: PageCursor = {
          firstID: data.data.client_list[0].id,
          lastID: data.data.client_list.at(-1)!.id,
          pageNumber: currentPageNumber + 1,
        };

        pageCursor.current = newPageCursor;
      } else {
        pageCursor.current = null;
      }

      setTotalRowCount(totalCount);
      const resp: UserApiResponse = {
        data: data.data.client_list,
        meta: {
          totalRowCount: totalCount,
        },
      };

      return resp;
    },
    placeholderData: keepPreviousData,
  });

  const handleRowClientMacVendor = React.useCallback(async (_row: MRTRow<ClientList>) => {
    const msg = t('Not implemented yet.');

    enqueueSnackbar(msg, { style: { whiteSpace: 'pre-line' } });
  }, [t, enqueueSnackbar]);

  const handleRowDelete = React.useCallback(async (row: MRTRow<ClientList>) => {
    const id = row.original.id;
    const clientIP = row.original.client_ip;
    const ret = await smartdnsServer.DeleteClientById(id);
    if (ret.error) {
      enqueueSnackbar(`${t('Error')}: ${t(smartdnsServer.getErrorMessage(ret.error))}, id: ${id}`, { variant: 'error' });
      return;
    }

    enqueueSnackbar(t('Delete client {{id}} {{client_ip}} successfully.', { id, client_ip: clientIP }), { variant: 'success' });
    pageCursor.current = null;
    await queryClient.invalidateQueries({ queryKey: ['table-data'] });
  }, [t, enqueueSnackbar, queryClient]);

  const renderRowMenuItem = (closeMenu: () => void, row: MRTRow<ClientList>, table: MRTTableInstance<ClientList>): React.ReactNode[] => (
    [
      <MRTActionMenuItem
        icon={<Domain />}
        key="mac_vendor"
        label={t('Mac Vendor')}
        onClick={async (e) => { e.preventDefault(); closeMenu(); await handleRowClientMacVendor(row); }}
        table={table}
      />,
      <MRTActionMenuItem
        icon={<Delete />}
        key="delete"
        label={t('Delete')}
        onClick={async (e) => { e.preventDefault(); closeMenu(); await handleRowDelete(row); }}
        table={table}
      />,
    ]
  );

  const renderCellMenuItem = (closeMenu: () => void, _cell: MRTCell<ClientList>, row: MRTRow<ClientList>, table: MRTTableInstance<ClientList>): React.ReactNode[] => (
    [
      renderRowMenuItem(closeMenu, row, table),
    ]
  );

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
    enableSorting: false,
    enableColumnOrdering: true,
    enableRowActions: true,
    enableCellActions: true,
    enableClickToCopy: window.isSecureContext,
    enableGlobalFilter: false,
    columnFilterDisplayMode: 'popover',
    enableColumnFilterModes: true,
    enableColumnPinning: true,
    enableColumnDragging: false,
    enableKeyboardShortcuts: false,
    manualFiltering: true,
    manualPagination: true,
    manualSorting: true,
    muiFilterDateTimePickerProps: {
      ampm: false,
    },
    muiPaginationProps: {
      disabled: isRefetching,
    },
    muiToolbarAlertBannerProps: isError
      ? {
        color: 'error',
        children: errorMsg,
      }
      : undefined,
    onColumnFilterFnsChange: setColumnFilterFns,
    onColumnFiltersChange: (filters) => {
      pageCursor.current = null;
      setColumnFilters(filters);
      setPagination(previous => ({ ...previous, pageIndex: 0 }));
    },
    onGlobalFilterChange: (filters: React.SetStateAction<string>) => {
      pageCursor.current = null;
      setGlobalFilter(filters);
      setPagination(previous => ({ ...previous, pageIndex: 0 }));
    },
    onPaginationChange: (updaterOrValue) => {
      const newPagination =
        typeof updaterOrValue === 'function'
          ? updaterOrValue(pagination)
          : updaterOrValue;
      setPagination(newPagination);
      localStorage.setItem(PAGINATION_KEY, JSON.stringify(newPagination));
    },
    onSortingChange: setSorting,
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
    renderTopToolbarCustomActions: () => (
      <Tooltip arrow title={t("Refresh Data")}>
        <span>
          <IconButton
            disabled={isRefetching}
            onClick={() => {
              refetch().catch((_error: unknown) => {
                // NOOP
              });
            }
            }>
            <RefreshIcon />
          </IconButton>
        </span>
      </Tooltip>
    ),
    renderRowActionMenuItems: ({ closeMenu, row, table }) => {
      return [
        renderRowMenuItem(closeMenu, row, table),
      ];
    },
    renderCellActionMenuItems: ({ closeMenu, cell, row, table, internalMenuItems }) => {
      return [
        renderCellMenuItem(closeMenu, cell, row, table),
        ...internalMenuItems,
      ];
    },
    muiLinearProgressProps: {
      color: 'primary',
      variant: 'determinate',
      value: isRefetching ? 50 : 100,
    },
    rowCount: meta?.totalRowCount ?? 0,
    initialState: {
      columnVisibility,
      columnSizing,
      columnPinning: {
        right: isActionAlignRight ? ['mrt-row-actions'] : [],
      },
    },
    state: {
      columnFilters,
      columnFilterFns,
      globalFilter,
      isLoading,
      pagination,
      columnVisibility,
      columnSizing,
      showAlertBanner: isError,
      showProgressBars: isRefetching,
      showSkeletons: isLoading,
      sorting,
    },
    mrtTheme: (_theme) => ({
      baseBackgroundColor,
    }),
  });

  const changeMobilePage = (pageIndex: number, pageSize: number): void => {
    const next = { pageIndex, pageSize };
    setPagination(next);
    localStorage.setItem(PAGINATION_KEY, JSON.stringify(next));
  };

  const applyMobileIp = (): void => {
    const ip = mobileIpRef.current?.value.trim() ?? '';
    pageCursor.current = null;
    setColumnFilters(previous => [
      ...previous.filter(filter => filter.id !== 'client_ip'),
      ...(ip ? [{ id: 'client_ip', value: ip }] : []),
    ]);
    changeMobilePage(0, pagination.pageSize);
  };

  if (!isMobile) return <MaterialReactTable table={table} />;

  return (
    <section className="dw-mobile-list dw-mobile-clients" aria-label={t('Clients')}>
      <div className="dw-mobile-filter-toolbar">
        <div className="dw-mobile-filter-search">
          <input ref={mobileIpRef} aria-label={t('Client IP')} placeholder={t('Client IP')} onKeyDown={(event) => { if (event.key === 'Enter') applyMobileIp(); }} />
          <button type="button" onClick={applyMobileIp}>{t('Search')}</button>
        </div>
        <div className="dw-mobile-filter-actions">
          <button type="button" disabled={isRefetching} onClick={() => { pageCursor.current = null; void refetch(); }}>{t('Refresh Data')}</button>
          <button type="button" onClick={() => setShowFullTable(previous => !previous)}>{t(showFullTable ? 'Card view' : 'Full table')}</button>
        </div>
      </div>
      {isError ? <div className="dw-mobile-empty" role="alert">{errorMsg}</div> : null}
      {isLoading ? <div className="dw-mobile-empty">{t('Loading')}</div> : null}
      {!isLoading && !isError && data.length === 0 ? <div className="dw-mobile-empty">{t('No data returned.')}</div> : null}
      {!showFullTable && data.map(client => (
        <article className="dw-mobile-data-card dw-mobile-client-card" key={client.id}>
          <div className="dw-mobile-data-heading"><h2 dir="ltr">{client.client_ip}</h2><span className="dw-mobile-status">#{client.id}</span></div>
          <div className="dw-mobile-data-grid">
            <div><small>{t('Host Name')}</small><strong>{client.hostname || '—'}</strong></div>
            <div className="dw-mobile-client-mac"><small>{t('Mac Address')}</small><strong dir="ltr">{client.mac || '—'}</strong></div>
            <div className="dw-mobile-client-time"><small>{t('Last Query Time')}</small>{client.last_query_timestamp > 0 ? <time dir="ltr" dateTime={new Date(client.last_query_timestamp).toISOString()}><strong>{new Date(client.last_query_timestamp).toLocaleDateString(latinDigitLocale(i18n.language))}</strong><span>{new Date(client.last_query_timestamp).toLocaleTimeString(latinDigitLocale(i18n.language), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span></time> : <strong>—</strong>}</div>
          </div>
        </article>
      ))}
      {showFullTable ? null : <MobilePager pageIndex={pagination.pageIndex} pageSize={pagination.pageSize} total={meta?.totalRowCount ?? 0} loading={isRefetching} onChange={changeMobilePage} />}
      {showFullTable ? <MaterialReactTable table={table} /> : null}
    </section>
  );
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      gcTime: 0,
      retry: false,
    },
  },
});


export function ClientsTable(): React.JSX.Element {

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
    <QueryClientProvider client={queryClient}>
      <SnackbarProvider
        anchorOrigin={state}
        maxSnack={5} autoHideDuration={6000}>
        <Card>
          <TableClients />
        </Card>
      </SnackbarProvider>
    </QueryClientProvider>
  );
}
