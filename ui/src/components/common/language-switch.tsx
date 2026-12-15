"use client";

import { FormControl, MenuItem, Select, type SxProps, type SelectChangeEvent, NoSsr } from '@mui/material';
import * as React from 'react';
import i18n from '@/components/core/i18n';

export interface LanguageSwitchProps {
  sx?: SxProps;
  size?: 'medium' | 'small';
}

export function LanguageSwitch({ sx, size }: LanguageSwitchProps): React.JSX.Element | null {
  const [lang, setLang] = React.useState<string>(() => {
    const currentLang = i18n.language;
    return currentLang.startsWith('en') ? 'en' : currentLang;
  });

  const handleChangeLang = (event: SelectChangeEvent): void => {
    i18n.changeLanguage(event.target.value).then((_data) => {
      setLang(event.target.value);
    }).catch((_error: unknown) => {
      // NOOP
    });
  }

  return (
    <NoSsr>
      <FormControl size={size} sx={{ minWidth: 140 }}>
        <Select aria-label="Language" onChange={handleChangeLang} value={lang} sx={sx}>
          <MenuItem value="fa-IR">فارسی</MenuItem>
          <MenuItem value="en">English</MenuItem>
          <MenuItem value="zh-CN">中文</MenuItem>
          <MenuItem value="de-DE">Deutsch</MenuItem>
        </Select>
      </FormControl>
    </NoSsr>
  );
}

