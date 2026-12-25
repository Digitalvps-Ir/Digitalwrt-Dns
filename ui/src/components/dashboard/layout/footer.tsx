import { smartdnsServer } from '@/lib/backend/server';
import { Typography, Link, Box, Stack } from '@mui/material';
import * as React from 'react';
import { useTranslation } from 'react-i18next';

function CopyRight(): React.JSX.Element {
  return (
    <Typography variant="body2" color="textSecondary" align="center">
      © {new Date().getFullYear()} DigitalWRT DNS
    </Typography>
  );
}

function Version(): React.JSX.Element {
  const [serverVersion, setServerVersion] = React.useState<string | null>(null);
  const { t } = useTranslation();

  React.useEffect(() => {
    smartdnsServer.GetVersion().then((version) => {
      if (version.error) {
        return;
      }

      setServerVersion(version.data?.smartdns ?? null);

    }).catch((_error: unknown) => {
      // NOOP
    }
    );
  }, []);


  return (
    <Typography
      variant="body2"
      color="textSecondary"
      align="center"
      sx={{
        fontSize: '0.70rem', 
        '@media (min-width: 600px)': {
          textAlign: 'right',
        },
      }}
    >
      DigitalWRT DNS 1.0.0<br />
      {t('DNS engine version')}: {serverVersion ?? '—'}
    </Typography>
  );
}

function Navs(): React.JSX.Element {
  const { t } = useTranslation();

  return (
    <Stack direction="row" spacing={4}>
      <Link href="https://github.com/Digitalvps-Ir/Digitalwrt-Dns" color="inherit">
        {t('Project')}
      </Link>
      <Link href="https://github.com/Digitalvps-Ir/Digitalwrt-Dns/releases" color="inherit">
        {t('Releases')}
      </Link>
      <Link href="https://github.com/Digitalvps-Ir/Digitalwrt-Dns/issues" color="inherit">
        {t('Issues')}
      </Link>
    </Stack>
  );
}

export default function Footer(): React.JSX.Element {
  return (
    <Box
      component="header"
      sx={{
        borderBottom: '1px solid var(--mui-palette-divider)',
        position: 'sticky',
        top: 0,
        zIndex: 'var(--mui-zIndex-appBar)',
        mt: 'auto',
      }}
    >
      <Stack
        direction="column"
        spacing={2}
        sx={{
          alignItems: 'center', justifyContent: 'space-between', minHeight: '20px', px: 4, '@media (min-width: 600px)': {
            flexDirection: 'row', pb: 0,
          },
        }}
      >
        <Stack>
          <CopyRight />
        </Stack>
        <Stack>
          <Navs />
        </Stack>
      </Stack>
      <Stack sx={{ px: 4 }}>
        <Version />
      </Stack>
    </Box>
  );
}
