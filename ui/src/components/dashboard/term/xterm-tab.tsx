"use client";

import { Box, Stack } from "@mui/material";
import * as React from 'react';
import { TerminalTable } from "./xterm";


export function TerminalTab(): React.JSX.Element {
    return (
        <Stack spacing={1}>
            <Box
                sx={{
                    position: 'absolute',
                    top: 'var(--MainNav-height)',
                    insetInlineStart: { lg: 'var(--SideNav-width)', xs: 0 },
                    insetInlineEnd: 0,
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
