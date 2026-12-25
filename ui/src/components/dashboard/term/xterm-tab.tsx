"use client";

import { Box } from "@mui/material";
import * as React from 'react';
import { TerminalTable } from "./xterm";


export function TerminalTab(): React.JSX.Element {
    return <Box sx={{ width: '100%', minWidth: 0 }}><TerminalTable /></Box>;
}
