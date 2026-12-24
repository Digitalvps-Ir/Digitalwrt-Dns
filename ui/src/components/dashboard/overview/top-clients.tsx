"use client";

import * as React from 'react';
import type { SxProps } from '@mui/material/styles';
import Link from 'next/link';
import { smartdnsServer } from '@/lib/backend/server';
import type { TopClients } from '@/lib/backend/server';
import { useUser } from '@/hooks/use-user';
import { CardLoading } from './card-loading';
import { paths } from '@/paths';
import { useTranslation } from 'react-i18next';

export interface TopClientsProps {
  clients: TopClients[];
  sx?: SxProps;
}

function TopClientsTable({ clients}: TopClientsProps): React.JSX.Element {
  return (
    <ol className="dw-top-list">
          {clients.map((client, index) => {
            const encodedClient = encodeURIComponent(client.client_ip);
            let url = `${paths.dashboard.queryLog}?client=${encodedClient}&total_count=${client.query_count}`;
            
            if (client.timestamp_start !== undefined && client.timestamp_start !== null) {
              url += `&timestamp_after=${client.timestamp_start}`;
            }

            if (client.timestamp_end !== undefined && client.timestamp_end !== null) {
              url += `&timestamp_before=${client.timestamp_end}`;
            }
            return (
              <li key={client.client_ip}>
                <span className="dw-top-rank">{String(index + 1).padStart(2, '0')}</span>
                <Link href={url}>{client.client_ip}</Link>
                <strong>{client.query_count.toLocaleString()}</strong>
              </li>
            );
          })}
    </ol>
  );
}

export function TopClientsCard(sx: SxProps): React.JSX.Element {
  const { checkSessionError } = useUser();
  const [clients, setClients] = React.useState<TopClients[]>([]);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const { t } = useTranslation();

  React.useEffect(() => {
    const fetchData = async (): Promise<void> => {
      const data = await smartdnsServer.GetTopClients();
      if (data.error) {
        await checkSessionError?.(data.error);
        setErrorMsg(smartdnsServer.getErrorMessage(data.error));
        return;
      }

      if (data.data === null || data.data === undefined) {
        return;
      }

      setClients(data.data);
      setLoading(false);
    };

    void fetchData();
  }, [checkSessionError]);

  return (
    <CardLoading title={t("Top Clients")} isLoading={loading} errorMsg={errorMsg}>
      <TopClientsTable clients={clients} sx={sx} />
    </CardLoading>
  );
}
