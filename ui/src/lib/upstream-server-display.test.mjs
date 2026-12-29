import assert from 'node:assert/strict';
import { test } from 'node:test';
import { upstreamPresentation } from './upstream-server-display.ts';

const server = {
  server_type: 'udp',
  total_query_count: 0,
  status: 'Unknown',
  security: 'Unknown',
};

test('plain DNS before its first query is not reported as broken or insecure', () => {
  assert.deepEqual(upstreamPresentation(server), {
    statusKey: 'No upstream queries',
    securityKey: 'No TLS',
    hasMeasurements: false,
  });
});

test('encrypted DNS without observations keeps security undecided', () => {
  assert.deepEqual(upstreamPresentation({ ...server, server_type: 'https' }), {
    statusKey: 'No upstream queries',
    securityKey: 'Not measured',
    hasMeasurements: false,
  });
});

test('measured status and TLS security are preserved', () => {
  assert.deepEqual(upstreamPresentation({
    ...server,
    server_type: 'tls',
    total_query_count: 12,
    status: 'Normal',
    security: 'Secure',
  }), {
    statusKey: 'Normal',
    securityKey: 'Secure',
    hasMeasurements: true,
  });
});
