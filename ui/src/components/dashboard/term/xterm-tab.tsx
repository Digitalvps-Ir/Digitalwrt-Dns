"use client";

import { Box, Stack } from "@mui/material";
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { TerminalTable } from "./xterm";


export function TerminalTab(): React.JSX.Element {
    const { i18n } = useTranslation();
    const rtl = i18n.dir() === 'rtl';
    return (
        <Stack spacing={1}>
            <Box
                sx={{
                    position: 'absolute',
                    top: 'var(--MainNav-height)',
                    left: { lg: rtl ? 0 : 'var(--SideNav-width)', xs: 0 },
                    right: { lg: rtl ? 'var(--SideNav-width)' : 0, xs: 0 },
                    height: 'calc(100dvh - var(--MainNav-height))',
                    width: {
                        lg: 'calc(100% - var(--SideNav-width))',
                        xs: '100%',
                    },
                }}
            >
                <TerminalTable />
            </Box>
        </Stack>
    )
}
