import type { UpStreamServers } from './backend/server';

export interface UpstreamPresentation {
  statusKey: string;
  securityKey: string;
  hasMeasurements: boolean;
}

export function upstreamPresentation(server: UpStreamServers): UpstreamPresentation {
  const hasMeasurements = server.total_query_count > 0;
  const plainDns = ['udp', 'tcp', 'mdns'].includes(server.server_type.toLowerCase());

  return {
    statusKey: hasMeasurements ? server.status : 'No upstream queries',
    securityKey: plainDns ? 'No TLS' : !hasMeasurements && server.security === 'Unknown' ? 'Not measured' : server.security,
    hasMeasurements,
  };
}
