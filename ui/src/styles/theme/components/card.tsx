import { paperClasses } from '@mui/material/Paper';
import type { Components } from '@mui/material/styles';

import type { Theme } from '../types';

export const MuiCard = {
  styleOverrides: {
    root: ({ theme }) => {
      return {
        borderRadius: '16px',
        border: '1px solid var(--mui-palette-divider)',
        [`&.${paperClasses.elevation1}`]: {
          boxShadow:
            theme.palette.mode === 'dark'
              ? '0 8px 26px rgba(0, 0, 0, 0.12)'
              : '0 8px 26px rgba(25, 38, 57, 0.04)',
        },
      };
    },
  },
} satisfies Components<Theme>['MuiCard'];
