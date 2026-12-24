"use client";

import * as React from 'react';
import Grid from '@mui/material/Grid';
import Box from '@mui/material/Box';

import { config } from '@/config';
import { TopClientsCard } from '@/components/dashboard/overview/top-clients';
import { TopDomainsCard } from '@/components/dashboard/overview/top-domain';
import { HourlyQueryCountCard } from '@/components/dashboard/overview/hourly-query-count';
import { useTranslation } from 'react-i18next';
import { DailyQueryCountCard } from '@/components/dashboard/overview/daily-query-count';
import { MetricsCards } from '@/components/dashboard/overview/metrics-cards';
import { type SnackbarOrigin, SnackbarProvider } from 'notistack';

export default function Page(): React.JSX.Element {

  const { t } = useTranslation();

  React.useEffect(() => {
    document.title = `${t('Overview')} | ${t('Dashboard')} | ${config.site.name}`;
  }, [t]);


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
      <Box className="dw-dashboard">
      <Grid container spacing={{ xs: 2, md: 3 }}>
        <Grid size={{ lg: 12, xs: 12 }}>
          <MetricsCards />
        </Grid>
        <Grid size={{ xs: 12 }}><div className="dw-section-heading"><span>01 / {t('Query Count')}</span></div></Grid>
        <Grid size={{ lg: 12, xs: 12 }}>
          <HourlyQueryCountCard />
        </Grid>
        <Grid size={{ xs: 12 }}><div className="dw-section-heading"><span>02 / {t('Dashboard')}</span></div></Grid>
        <Grid size={{ lg: 12, xs: 12 }}>
          <DailyQueryCountCard />
        </Grid>
        <Grid size={{ xs: 12 }}><div className="dw-section-heading"><span>03 / {t('Overview')}</span></div></Grid>
        <Grid size={{ lg: 6, md: 12, xs: 12 }}>
          <TopClientsCard sx={{ height: '100%', width: '100%' }} />
        </Grid>
        <Grid size={{ lg: 6, md: 12, xs: 12 }}>
          <TopDomainsCard sx={{ height: '100%', width: '100%' }} />
        </Grid>
      </Grid>
      </Box>
    </SnackbarProvider>
  );
}
