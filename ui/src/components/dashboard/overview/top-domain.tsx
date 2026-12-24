"use client";

import * as React from 'react';
import Box from '@mui/material/Box';
import type { SxProps } from '@mui/material/styles';
import Link from 'next/link';
import { smartdnsServer } from '@/lib/backend/server';
import type { ServerError, TopDomains } from '@/lib/backend/server';
import { useUser } from '@/hooks/use-user';
import { CardLoading } from './card-loading';
import { paths } from '@/paths';
import { useTranslation } from 'react-i18next';

export interface TopDomainsProps {
  domains: TopDomains[];
  sx?: SxProps;
}

function TopDomainsTable({ domains }: TopDomainsProps): React.JSX.Element {
  return (
    <ol className="dw-top-list">
          {domains.map((domain, index) => {
            const encodedDomain = encodeURIComponent(domain.domain);
            let url = `${paths.dashboard.queryLog}?domain=${encodedDomain}&total_count=${domain.query_count}`;
            
            if (domain.timestamp_start !== undefined && domain.timestamp_start !== null) {
              url += `&timestamp_after=${domain.timestamp_start}`;
            }

            if (domain.timestamp_end !== undefined && domain.timestamp_end !== null) {
              url += `&timestamp_before=${domain.timestamp_end}`;
            }

            return (
              <li key={domain.domain}>
                <span className="dw-top-rank">{String(index + 1).padStart(2, '0')}</span>
                <Link href={url}>{domain.domain}</Link>
                <strong>{domain.query_count.toLocaleString()}</strong>
              </li>
            );
          })}
    </ol>
  );
}

export function TopDomainsCard(sx: SxProps): React.JSX.Element {
  const { checkSessionError } = useUser();
  const [domains, setDomains] = React.useState<TopDomains[]>([]);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const { t } = useTranslation();

  React.useEffect(() => {
    const fetchData = async (): Promise<void> => {
      const data = await smartdnsServer.GetTopDomains();
      if (data.error) {
        await checkSessionError?.(data.error);
        setErrorMsg(smartdnsServer.getErrorMessage(data.error));
        return;
      }

      if (data.data === null) {
        return;
      }

      setDomains(data.data || []);
      setLoading(false);
    };

    fetchData().catch(async (error: unknown) => {
      await checkSessionError?.(error as ServerError);
    });
  }, [checkSessionError]);

  return (
    <Box>
      <CardLoading title={t("Top Domains")} isLoading={loading} errorMsg={errorMsg}>
        <TopDomainsTable domains={domains} sx={sx} />
      </CardLoading>
    </Box>
  )
}
