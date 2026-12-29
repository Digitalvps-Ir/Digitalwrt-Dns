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
import { Card, IconButton, Tooltip, Chip } from '@mui/material';
import useMediaQuery from '@mui/material/useMediaQuery';
import { createTheme, useColorScheme } from '@mui/material/styles';
import RefreshIcon from '@mui/icons-material/Refresh';
import dayjs from 'dayjs';
import {
  QueryClient,
  QueryClientProvider,
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { type DomainList, type QueryLogsParams, smartdnsServer } from '@/lib/backend/server';
import { useUser } from '@/hooks/use-user';
import { useTranslation } from 'react-i18next';
import { latinDigitLocale } from '@/lib/latin-digit-locale';
import { MRT_Localization_EN } from 'material-react-table/locales/en';
import { MRT_Localization_FA } from 'material-react-table/locales/fa';
import { MRT_Localization_ZH_HANS } from 'material-react-table/locales/zh-Hans';
import { Delete, Domain } from '@mui/icons-material';
import { type SnackbarOrigin, SnackbarProvider, useSnackbar } from 'notistack';
import { getDomainTypeName, getDomainTypeId } from './domain-type';
import { MobilePager } from '@/components/dashboard/layout/mobile-pager';


interface UserApiResponse {
  data: DomainList[];
  meta: {
    totalRowCount: number;
  };
};

interface PageCursor {
  pageNumber: number;
  firstID: number;
  lastID: number;
}


function TableQueryLogs(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const isMobile = useMediaQuery('(max-width:900px)');
  const [showFullTable, setShowFullTable] = useState(false);
  const mobileDomainRef = React.useRef<HTMLInputElement>(null);
  const desktopDomainRef = React.useRef<HTMLInputElement>(null);

  const columns = useMemo<MRTColumnDef<DomainList>[]>(
    () => [
      {
        accessorKey: 'id',
        header: t('ID'),
        size: 110,
        enableColumnActions: false,
        columnFilterModeOptions: ['equals'],
      },
      {
        accessorKey: 'domain',
        header: t('Domain'),
        size: 300,
        enableColumnActions: false,
        columnFilterModeOptions: ['contains', 'equals'],
        muiTableBodyCellProps: {
          sx: {
            maxWidth: '300px',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            textAlign: 'start',
          },
        },
        Cell: ({ cell, renderedCellValue }) => (
          <Tooltip title={cell.getValue<string>()} arrow placement="top">
            <span dir="ltr">{renderedCellValue}</span>
          </Tooltip>
        ),
      },
      {
        accessorKey: 'domain_type',
        header: t('Type'),
        size: 90,
        enableColumnActions: false,
        columnFilterModeOptions: ['equals', 'notEquals'],
        Cell: ({ cell }) => {
          const type = cell.getValue<number>();
          return (
            <Tooltip title={type} arrow placement="top">
              <span>{getDomainTypeName(type)}</span>
            </Tooltip>
          );
        },
      },
      {
        accessorKey: 'client',
        header: t('Client'),
        size: 150,
        enableColumnActions: false,
        columnFilterModeOptions: ['equals'],
        muiTableBodyCellProps: {
          sx: {
            maxWidth: '150px',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          },
        },
        Cell: ({ cell, renderedCellValue }) => (
          <Tooltip title={cell.getValue<string>()} arrow placement="top">
            <span>{renderedCellValue}</span>
          </Tooltip>
        ),
      },
      {
        accessorKey: 'timestamp',
        header: t('Time'),
        Cell: ({ cell }) => {
          const timestamp = cell.getValue<number>();
          const date = new Date(timestamp);
          if (Number.isNaN(date.getTime())) return <span>—</span>;
          const localTime = new Intl.DateTimeFormat(latinDigitLocale(i18n.language), {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
          }).format(date);
          return <time dateTime={date.toISOString()} dir="ltr" className="dw-query-timestamp">{localTime}</time>;
        },
        filterVariant: 'datetime-range',
        columnFilterModeOptions: ['equals'],
        enableColumnActions: false,
        size: 185,
      },
      {
        accessorKey: 'ping_time',
        header: t('Ping'),
        size: 100,
        enableColumnActions: false,
        Cell: ({ cell }) => {
          const pingTime = cell.getValue<number>();
          if (pingTime < 0) {
            return <span>N/A</span>;
          }
          return <span className="dw-query-number" dir="ltr">{pingTime} ms</span>;
        },
        columnFilterModeOptions: ['equals'],
      },
      {
        accessorKey: 'domain_group',
        header: t('Group'),
        columnFilterModeOptions: ['equals', 'notEquals'],
        enableColumnActions: false,
        Cell: ({ cell }) => {
          const group = cell.getValue<string>();
          if (!group || group === 'default') {
            return <span>{t('Default')}</span>;
          }
          return <span>{group}</span>;
        },
      },
      {
        accessorKey: 'is_blocked',
        header: t('Is Blocked'),
        size: 150,
        filterVariant: 'select',
        enableColumnFilterModes: false,
        filterSelectOptions: [
          { value: '', label: t('All') },
          { value: 'true', label: t('Blocked') },
          { value: 'false', label: t('Allowed') },
        ],
        filterFn: (row, _id, value) => {
          if (value === '') return true;
          return row.original.is_blocked === (value === 'true');
        },
        Cell: ({ cell }) =>
          cell.getValue<boolean>()
            ? <Chip label={t('Blocked')} color="error" size="small" />
            : <Chip label={t('Allowed')} color="success" size="small" variant="outlined" />,
        muiFilterTextFieldProps: {
          sx: {
            '& .MuiInputAdornment-positionEnd': {
              display: 'none',
            },
          },
        },
        enableColumnActions: false,
      },
      {
        accessorKey: 'query_time',
        header: t('Query Time'),
        Cell: ({ cell }) => {
          const queryTime = cell.getValue<number>();
          return <span>{queryTime} ms</span>;
        },
        columnFilterModeOptions: ['equals'],
        enableColumnActions: false,
      },
      {
        accessorKey: 'reply_code',
        header: t('Reply Code'),
        columnFilterModeOptions: ['equals'],
        enableColumnActions: false,
      },
    ],
    [t, i18n.language],
  );

  const { checkSessionError } = useUser();
  const queryClient = useQueryClient();
  const [columnFilters, setColumnFilters] = useState<MRTColumnFiltersState>(
    [],
  );
  React.useEffect(() => {
    if (mobileDomainRef.current) {
      const domain = columnFilters.find(filter => filter.id === 'domain')?.value;
      mobileDomainRef.current.value = typeof domain === 'string' ? domain : '';
    }
    if (desktopDomainRef.current) {
      const domain = columnFilters.find(filter => filter.id === 'domain')?.value;
      desktopDomainRef.current.value = typeof domain === 'string' ? domain : '';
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

  // Load saved pagination settings
  const PAGINATION_KEY = 'querylog-table-pagination';
  const savedPagination = localStorage.getItem(PAGINATION_KEY);
  let jsonParsedPagination: MRTPaginationState = { pageIndex: 0, pageSize: 10 };

  try {
    if (savedPagination) {
      jsonParsedPagination = JSON.parse(savedPagination) as MRTPaginationState;
    }
  } catch {
    localStorage.removeItem(PAGINATION_KEY);
    jsonParsedPagination = { pageIndex: 0, pageSize: 10 };
  }

  const [pagination, setPagination] = useState<MRTPaginationState>({
    pageIndex: 0,
    pageSize: jsonParsedPagination.pageSize,
  });
  const [totalRowCount, setTotalRowCount] = useState(0);
  const totalCountFromParams = React.useRef(false);

  const tableLocales = i18n.language === 'fa-IR' ? MRT_Localization_FA : i18n.language === 'zh-CN' ? MRT_Localization_ZH_HANS : MRT_Localization_EN;
  const { enqueueSnackbar } = useSnackbar();
  let isActionAlignRight = false;

  if (window.innerWidth >= 1200) {
    isActionAlignRight = true;
  }

  React.useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const filters: MRTColumnFiltersState = [];

    const timestamp: (dayjs.Dayjs | undefined)[] = [undefined, undefined];
    let existTimestamp = false;
    for (const [key, value] of searchParams.entries()) {
      if (key === 'timestamp_after') {
        const v = dayjs(Number(value));
        if (v.isValid()) {
          timestamp[0] = v;
          existTimestamp = true;
        }

        continue;
      }

      if (key === 'timestamp_before') {
        const v = dayjs(Number(value));
        if (v.isValid()) {
          timestamp[1] = v;
          existTimestamp = true;
        }

        continue;
      }

      if (key === 'total_count') {
        totalCountFromParams.current = true;
        setTotalRowCount(Number(value));
        continue;
      }

      if (!columns.some((column) => column.accessorKey === key)) {
        continue;
      }

      filters.push({ id: key, value });
    }

    if (existTimestamp) {
      filters.push({ id: 'timestamp', value: timestamp });
    }

    setColumnFilters(filters);
    if (!shouldFetchData) {
      setShouldFetchData(true);
    }
  }, [shouldFetchData, columns]);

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
      const queryParam: QueryLogsParams = {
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

        const filterMode = columnFilterFns[filter.id];
        if (filter.id === 'domain' && filterMode === 'contains') {
          queryParam['domain_filter_mode'] = filterMode as string;
        }

        if (filter.id === 'domain_type' || filter.id === 'domain_group') {
          const supportedModes = ['equals', 'notEquals'];
          if (supportedModes.includes(filterMode)) {
            queryParam[`${filter.id}_filter_mode`] = filterMode as string;
          }
        }

        if (filter.id === 'timestamp') {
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
        const filterId = filter.id as keyof QueryLogsParams;
        if (filter.id === 'domain_type') {
          const raw = filter.value as string;
          const resolved = /^\d+$/.test(raw)
            ? Number(raw)
            : getDomainTypeId(raw.toUpperCase());
          if (resolved !== undefined) {
            queryParam[filterId] = String(resolved);
          }
        } else {
          queryParam[filterId] = filter.value as string;
        }
      }

      const data = await smartdnsServer.GetQueryLogs(queryParam);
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
      if (data.data.domain_list.length > 0) {
        const newPageCursor: PageCursor = {
          firstID: data.data.domain_list[0].id,
          lastID: data.data.domain_list.at(-1)!.id,
          pageNumber: currentPageNumber + 1,
        };

        pageCursor.current = newPageCursor;
      } else {
        pageCursor.current = null;
      }

      setTotalRowCount(totalCount)
      const resp: UserApiResponse = {
        data: data.data.domain_list,
        meta: {
          totalRowCount: totalCount,
        },
      };

      return resp;
    },
    placeholderData: keepPreviousData,
  });

  const handleRowWhois = React.useCallback(async (row: MRTRow<DomainList>) => {
    const domain = row.original.domain;

    const ret = await smartdnsServer.GetWhois(domain);
    if (ret.error) {
      enqueueSnackbar(`Error: ${t(smartdnsServer.getErrorMessage(ret.error))}`);
      return;
    }

    if (ret.data === null || ret.data === undefined) {
      enqueueSnackbar(`Error: ${t('No data returned.')}`);
      return;
    }

    const whoisData = ret.data;
    let msg = "";
    let domainMsg = "";
    if (whoisData.domain.length > 0) {
      domainMsg += `${t('Domain')}: ${whoisData.domain}\n`;
    }

    if (whoisData.organization.length > 0) {
      msg += `${t('Organization')}: ${whoisData.organization}\n`;
    }

    if (whoisData.registrar.length > 0) {
      msg += `${t('Registrar')}: ${whoisData.registrar}\n`;
    }

    if (whoisData.country.length > 0) {
      msg += `${t('Country')}: ${whoisData.country}\n`;
    }

    if (msg.length === 0) {
      msg = t('Whois data not available');
    }

    enqueueSnackbar(domainMsg + msg, { style: { whiteSpace: 'pre-line' } });
  }, [t, enqueueSnackbar]);

  const handleRowDelete = React.useCallback(async (row: MRTRow<DomainList>) => {
    const id = row.original.id;
    const domain = row.original.domain;
    const ret = await smartdnsServer.DeleteQueryLogById(id);
    if (ret.error) {
      enqueueSnackbar(`${t('Error')}: ${t(smartdnsServer.getErrorMessage(ret.error))}, id: ${id}`, { variant: 'error' });
      return;
    }

    enqueueSnackbar(t('Delete query log {{id}} {{domain}} successfully.', { id, domain }), { variant: 'success' });
    pageCursor.current = null;
    await queryClient.invalidateQueries({ queryKey: ['table-data'] });
  }, [t, enqueueSnackbar, queryClient]);

  const renderRowMenuItem = (closeMenu: () => void, row: MRTRow<DomainList>, table: MRTTableInstance<DomainList>): React.ReactNode[] => (
    [
      <MRTActionMenuItem
        icon={<Domain />}
        key="whois"
        label={t('whois')}
        onClick={async (e) => { e.preventDefault(); closeMenu(); await handleRowWhois(row); }}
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

  const renderCellMenuItem = (closeMenu: () => void, _cell: MRTCell<DomainList>, row: MRTRow<DomainList>, table: MRTTableInstance<DomainList>): React.ReactNode[] => (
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

  const COLUMN_VISIBILITY_KEY = 'querylog-table-column-visibility-v2';
  const COLUMN_SIZING_KEY = 'querylog-table-column-sizing-v2';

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

  const defaultColumnVisibility = {
    "id": false,
    "is_blocked": true,
    "domain_group": false,
    "query_time": false,
    "reply_code": false,
  };
  const initialColumnVisibility: Record<string, boolean> = {
    ...defaultColumnVisibility,
    ...jsonParsedColumnVisibility,
    ...(window.innerWidth < 600 ? {
      id: false,
      domain_type: false,
      client: false,
      ping_time: false,
      timestamp: false,
      domain_group: false,
      is_blocked: false,
      query_time: false,
      reply_code: false,
    } : {}),
  };
  const [columnVisibility, setColumnVisibility] = React.useState<Record<string, boolean>>(initialColumnVisibility);
  const [columnSizing, setColumnSizing] = React.useState(window.innerWidth < 600 ? {} : jsonParsedColumnSizing);

  const table = useMaterialReactTable({
    columns,
    data,
    localization: tableLocales,
    enableColumnResizing: true,
    enableSorting: false,
    enableColumnOrdering: true,
    enableRowActions: true,
    displayColumnDefOptions: {
      'mrt-row-actions': { size: 56 },
    },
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
      <div className="dw-query-toolbar">
        <form className="dw-query-search" onSubmit={(event) => { event.preventDefault(); applyDomainFilter(desktopDomainRef.current?.value ?? ''); }}>
          <input ref={desktopDomainRef} aria-label={t('Domain')} placeholder={t('Domain')} />
          <button type="submit">{t('Search')}</button>
        </form>
        <Tooltip arrow title={t('Refresh Data')}>
          <span>
            <IconButton aria-label={t('Refresh Data')} disabled={isRefetching} onClick={() => { pageCursor.current = null; void refetch(); }}>
              <RefreshIcon />
            </IconButton>
          </span>
        </Tooltip>
      </div>
    ),
    renderRowActionMenuItems: ({ closeMenu, row, table }) => {
      return [
        renderRowMenuItem(closeMenu, row, table),
      ]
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
      pagination: {
        pageIndex: 0,
        pageSize: jsonParsedPagination.pageSize,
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

  const applyDomainFilter = (value: string): void => {
    const domain = value.trim();
    pageCursor.current = null;
    setColumnFilterFns(previous => ({ ...previous, domain: 'contains' }));
    setColumnFilters(previous => [
      ...previous.filter(filter => filter.id !== 'domain'),
      ...(domain ? [{ id: 'domain', value: domain }] : []),
    ]);
    changeMobilePage(0, pagination.pageSize);
  };

  const applyMobileDomain = (): void => applyDomainFilter(mobileDomainRef.current?.value ?? '');

  if (!isMobile) return <MaterialReactTable table={table} />;

  return (
    <section className="dw-mobile-list dw-mobile-query-log" aria-label={t('Query Log')}>
      <div className="dw-mobile-filter-toolbar">
        <div className="dw-mobile-filter-search">
          <input ref={mobileDomainRef} aria-label={t('Domain')} placeholder={t('Domain')} onKeyDown={(event) => { if (event.key === 'Enter') applyMobileDomain(); }} />
          <button type="button" onClick={applyMobileDomain}>{t('Search')}</button>
        </div>
        <div className="dw-mobile-filter-actions">
          <button type="button" disabled={isRefetching} onClick={() => { pageCursor.current = null; void refetch(); }}>{t('Refresh Data')}</button>
          <button type="button" onClick={() => setShowFullTable(previous => !previous)}>{t(showFullTable ? 'Card view' : 'Full table')}</button>
        </div>
      </div>
      {isError ? <div className="dw-mobile-empty" role="alert">{errorMsg}</div> : null}
      {isLoading ? <div className="dw-mobile-empty">{t('Loading')}</div> : null}
      {!isLoading && !isError && data.length === 0 ? <div className="dw-mobile-empty">{t('No data returned.')}</div> : null}
      {!showFullTable && data.map(row => (
        <article className="dw-mobile-data-card" key={row.id}>
          <div className="dw-mobile-data-heading">
            <h2 dir="ltr">{row.domain}</h2>
            <span className={`dw-mobile-status ${row.is_blocked ? 'is-negative' : 'is-positive'}`}>{t(row.is_blocked ? 'Blocked' : 'Allowed')}</span>
          </div>
          <div className="dw-mobile-data-grid">
            <div><small>{t('Type')}</small><strong dir="ltr">{getDomainTypeName(row.domain_type)}</strong></div>
            <div><small>{t('Client')}</small><strong dir="ltr">{row.client}</strong></div>
            <div className="dw-mobile-query-time"><small>{t('Time')}</small><time dir="ltr" dateTime={new Date(row.timestamp).toISOString()}><strong>{new Date(row.timestamp).toLocaleDateString(latinDigitLocale(i18n.language))}</strong><span>{new Date(row.timestamp).toLocaleTimeString(latinDigitLocale(i18n.language), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span></time></div>
            <div><small>{t('Ping')}</small><strong dir="ltr">{Number(row.ping_time) < 0 ? 'N/A' : `${row.ping_time} ms`}</strong></div>
            <div><small>{t('Query Time')}</small><strong dir="ltr">{row.query_time} ms</strong></div>
            <div><small>{t('Group')}</small><strong>{row.domain_group || t('Default')}</strong></div>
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


export function QueryLogTable(): React.JSX.Element {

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
        <Card className="dw-query-log-table">
          <TableQueryLogs />
        </Card>
      </SnackbarProvider>
    </QueryClientProvider>
  );
}
