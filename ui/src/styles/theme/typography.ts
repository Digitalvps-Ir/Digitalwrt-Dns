import type { TypographyVariantsOptions } from '@mui/material/styles/createTypography';

export const typography = {
  fontFamily:
    '"DigitalWRT Vazirmatn", Tahoma, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  body1: { fontSize: '0.875rem', fontWeight: 400, lineHeight: 1.65 },
  body2: { fontSize: '0.8125rem', fontWeight: 400, lineHeight: 1.7 },
  button: { fontSize: '0.8125rem', fontWeight: 600, lineHeight: 1.6, letterSpacing: 0 },
  caption: { fontSize: '0.75rem', fontWeight: 400, lineHeight: 1.7 },
  subtitle1: { fontSize: '0.9375rem', fontWeight: 500, lineHeight: 1.6 },
  subtitle2: { fontSize: '0.8125rem', fontWeight: 500, lineHeight: 1.65 },
  overline: {
    fontSize: '0.75rem',
    fontWeight: 500,
    letterSpacing: '0.5px',
    lineHeight: 2.5,
    textTransform: 'uppercase',
  },
  h1: { fontSize: '2.25rem', fontWeight: 600, lineHeight: 1.25 },
  h2: { fontSize: '1.875rem', fontWeight: 600, lineHeight: 1.3 },
  h3: { fontSize: '1.625rem', fontWeight: 600, lineHeight: 1.3 },
  h4: { fontSize: '1.5rem', fontWeight: 600, lineHeight: 1.35 },
  h5: { fontSize: '1.25rem', fontWeight: 600, lineHeight: 1.4 },
  h6: { fontSize: '1rem', fontWeight: 600, lineHeight: 1.4 },
} satisfies TypographyVariantsOptions;
