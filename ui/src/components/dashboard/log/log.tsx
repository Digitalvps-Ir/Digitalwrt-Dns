"use client";

import { Alert, Box, MenuItem, Select, type SelectChangeEvent, useTheme, useMediaQuery } from '@mui/material';
import * as React from 'react';
import { LazyLog } from "@melloware/react-logviewer";
import { authClient } from '@/lib/auth/client';
import { useRouter } from 'next/navigation';
import { useUser } from '@/hooks/use-user';
import { smartdnsServer } from '@/lib/backend/server';
import { useTranslation } from 'react-i18next';
import { removeColorCodes } from '@/lib/utils';

export interface LogLevelProps {
  onLogLevelChange?: (level: string) => void;
  disabled?: boolean;
}

export function LogLevel({ onLogLevelChange, disabled = false }: LogLevelProps): React.JSX.Element {

  const { t } = useTranslation();

  const [logLevel, setLogLevel] = React.useState('');
  const { checkSessionError } = useUser();
  const [errorMsg, setErrorMsg] = React.useState('');

  const setServerLogLevel = React.useCallback(
    async (level: string): Promise<void> => {
      onLogLevelChange?.(level);
      setLogLevel(level);
    },
    [onLogLevelChange]
  );

  const getServerLogLevel = React.useCallback(
    async (): Promise<void> => {
      const data = await smartdnsServer.GetLogLevel();
      if (data.error) {
        await checkSessionError?.(data.error);
        setErrorMsg(smartdnsServer.getErrorMessage(data.error));
        return;
      }

      if (data.data === null || data.data === undefined) {
        return;
      }

      setLogLevel(data.data.log_level);
    },
    [checkSessionError]
  );

  const handleSelect = (event: SelectChangeEvent): void => {
    setServerLogLevel(event.target.value).catch((_error: unknown) => {
      //NOOP
    });
  }

  React.useEffect(() => {
    void getServerLogLevel();
  }, [getServerLogLevel]);

  if (errorMsg.length > 0) {
    return (
      <Alert severity="error">
        {errorMsg}
      </Alert>
    );
  }

  return (
    <Select inputProps={{ 'aria-label': t('Log level') }} disabled={disabled} onChange={handleSelect} size="small" value={logLevel}>
      <MenuItem value="debug">{t('Debug')}</MenuItem>
      <MenuItem value="info">{t('Info')}</MenuItem>
      <MenuItem value="notice">{t('Notice')}</MenuItem>
      <MenuItem value="warn">{t('Warn')}</MenuItem>
      <MenuItem value="error">{t('Error')}</MenuItem>
      <MenuItem value="fatal">{t('Fatal')}</MenuItem>
    </Select>
  );
}

export function Log(): React.JSX.Element {
  const logRef = React.useRef<LazyLog>(null);
  const controlLogRef = React.useRef<((event: number, data: string) => void) | null>(null);
  const [logType, setLogType] = React.useState('runlog');
  const [isPaused, setIsPaused] = React.useState(false);
  const [hasLines, setHasLines] = React.useState(false);
  const maxLines = 2000;
  const [autoFollow, setAutoFollow] = React.useState(true);
  const [streamState, setStreamState] = React.useState<'connecting' | 'live' | 'paused' | 'offline'>('connecting');
  const [streamError, setStreamError] = React.useState('');
  const [reconnectId, setReconnectId] = React.useState(0);
  const { checkSessionError } = useUser();
  const router = useRouter();
  const socketRef = React.useRef<WebSocket | null>(null);
  const { t } = useTranslation();
  const theme = useTheme();
  const isLargeScreen = useMediaQuery(theme.breakpoints.up('md'));

  React.useEffect(() => {
    let disposed = false;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    let api_url = `${protocol}://${window.location.host}/api/log/stream`;
    if (logType === "auditlog") {
      api_url = `${protocol}://${window.location.host}/api/log/audit/stream`;
    }

    const socket = new WebSocket(api_url);
    socketRef.current = socket;

    const appendLog = (color: string, log: string): void => {
      const colorMap: Record<string, string> = {
            red: '\u001B[31m',
            green: '\u001B[32m',
            yellow: '\u001B[33m',
            blue: '\u001B[34m',
            magenta: '\u001B[35m',
            cyan: '\u001B[36m',
            white: '\u001B[37m',
        };

        log = log.replaceAll("\n", "");
        if (colorMap[color]) {
            log = `${colorMap[color]}${log}\u001B[0m`;
        }

      if (logRef.current) {
        const lines = [log];
        const count = lines.length;
        logRef.current.appendLines(lines);
        logRef.current.state.lines = logRef.current.state.lines.slice(-maxLines);
        if (count > 0) setHasLines(true);
      }
    }

    const processMessage = (data: ArrayBuffer): void => {
      const dataview = new DataView(data);
      let messageOffset = 1;
      let color = "default";
      if (dataview.byteLength < 2) {
        return;
      }
      const type = dataview.getUint8(0);
      if (logType === "runlog") {
        const _logLevel = dataview.getUint8(1);
        messageOffset = 2;

        const logLevelMap: Record<number, string> = {
          0: 'blue',
          1: 'default',
          2: 'default',
          3: 'yellow',
          4: 'red',
          5: 'magenta',
        };

        if (logLevelMap[_logLevel]) {
          color = logLevelMap[_logLevel];
        }
      }
      switch (type) {
        case 0: {
          const msgStr = new TextDecoder().decode(data.slice(messageOffset));
          for (const line of msgStr.split('\n')) {
            if (line.length <= 0) {
              continue;
            }

            appendLog(color, `${line}\n`);
          }
          break;
        }
      }
    }

    const controlLog = (event: number, data: string): void => {
      if (socket.readyState !== WebSocket.OPEN) return;
      switch (event) {
        case 1: {
          /* pause */
          socket.send(new Uint8Array([1, 1]).buffer);
          break;
        }
        case 2: {
          /* resume */
          socket.send(new Uint8Array([1, 2]).buffer);
          break;
        }
        case 3: {
          /* log level */
          const level = new TextEncoder().encode(data);
          const buffer = new ArrayBuffer(2 + level.length);
          const dataview = new DataView(buffer);
          dataview.setUint8(0, 1);
          dataview.setUint8(1, 3);
          for (const [i, element] of level.entries()) {
            dataview.setUint8(2 + i, element);
          }
          socket.send(buffer);
          break;
        }
      }
    }
    controlLogRef.current = controlLog;

    socket.onmessage = (event: MessageEvent) => {
      let data: ArrayBuffer;
      if (event.data instanceof ArrayBuffer) {
        data = event.data;
        processMessage(data);
      } else if (event.data instanceof Blob) {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result;
          if (result instanceof ArrayBuffer) {
            processMessage(result);
          } else {
            appendLog("red", "Invalid data type received.\r\n");
            if (socket) {
              socket.close();
            }
          }
        };
        reader.readAsArrayBuffer(event.data);
      } else {
        appendLog("red", "Invalid data type received.\r\n");
        socket.close();
      }
    };

    socket.onopen = () => {
      setStreamState('live');
    };

    socket.onerror = () => {
      authClient.checkLogin().then((data) => {
        if (data.error && checkSessionError) {
          checkSessionError(data.error).catch((_error: unknown) => {
            //NOOP
          });
          router.refresh();
        }
      }).catch((_error: unknown) => {
        //NOOP
      });
    }

    socket.onclose = (event) => {
      if (disposed) return;
      setStreamState('offline');
      const reason = event.reason.includes('Audit log is not enabled')
        ? t('Audit log is disabled. Enable audit-enable in DNS engine settings.')
        : t(event.reason);
      setStreamError(event.code >= 4001 && event.code <= 4999
        ? reason
        : t('Log stream disconnected. Reconnect to continue.'));
    }

    return () => {
      disposed = true;
      controlLogRef.current = null;
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
    }
  }, [t, logType, checkSessionError, router, reconnectId]);

  const handleClearLog = (): void => {
    if (logRef.current) {
      logRef.current.clear();
      setHasLines(false);
    }
  };

  const handleCopyLog = async (): Promise<void> => {
    if (logRef.current === null) {
      return;
    }
    
    const lines = logRef.current.state.lines?.toArray() ?? [];
    const decoder = new TextDecoder();
    const logText = lines.map(arr => decoder.decode(arr)).join('\n');
    
    try {
      if (logText) {
        await navigator.clipboard.writeText(removeColorCodes(logText));
      }
    } catch {
      const textArea = document.createElement('textarea');
      textArea.value = removeColorCodes(logText);
      document.body.append(textArea);
      textArea.select();
      document.execCommand('copy');
      textArea.remove();
    }
  };

  const handleButtonClick = (): void => {
    if (controlLogRef.current) {
      if (socketRef.current?.readyState !== WebSocket.OPEN) return;
      setIsPaused(!isPaused);
      setStreamState(isPaused ? 'live' : 'paused');
      if (isPaused) {
        controlLogRef.current(2, '');
      } else {
        controlLogRef.current(1, '');
      }
    }
  };

  const changeStream = (event: SelectChangeEvent): void => {
    logRef.current?.clear();
    setHasLines(false);
    setIsPaused(false);
    setAutoFollow(true);
    setStreamError('');
    setStreamState('connecting');
    setLogType(event.target.value);
  };

  return (
    <section className="dw-console-shell dw-log-shell" aria-label={t('Log')}>
      <header className="dw-console-header">
        <div>
          <p className="dw-console-eyebrow">DigitalWRT DNS / LIVE</p>
          <h1>{t('Log')}</h1>
        </div>
        <span className={`dw-console-status is-${streamState}`} role="status">
          <i aria-hidden="true" />{t(streamState === 'live' ? 'Live' : streamState === 'paused' ? 'Paused' : streamState === 'connecting' ? 'Connecting' : 'Disconnected')}
        </span>
      </header>
      <div className="dw-console-controls">
        <div className="dw-console-selects">
          <Select inputProps={{ 'aria-label': t('Log stream') }} value={logType} size="small" onChange={changeStream}>
            <MenuItem value="runlog">{t('Run Log')}</MenuItem>
            <MenuItem value="auditlog">{t('Audit Log')}</MenuItem>
          </Select>
          {logType === 'runlog' && <LogLevel disabled={streamState !== 'live'} onLogLevelChange={(level) => controlLogRef.current?.(3, level)} />}
        </div>
        <div className="dw-console-actions">
          <button type="button" onClick={handleButtonClick} disabled={streamState === 'offline' || streamState === 'connecting'}>{isPaused ? t('Resume') : t('Pause')}</button>
          <button type="button" onClick={handleClearLog} disabled={!hasLines}>{t('Clear')}</button>
          <button type="button" onClick={() => { void handleCopyLog(); }} disabled={!hasLines}>{t('Copy')}</button>
          {streamState === 'offline' && <button type="button" onClick={() => { setStreamState('connecting'); setStreamError(''); setReconnectId(id => id + 1); }}>{t('Reconnect')}</button>}
        </div>
      </div>
      {streamError && <p className="dw-console-error" role="alert">{streamError}</p>}
      <Box className="dw-log-output" dir="ltr">
        {!hasLines && streamState === 'live' && <p className="dw-log-empty">{t('Waiting for new log events')}</p>}
        <LazyLog
          ref={logRef}
          enableSearch={isLargeScreen && hasLines}
          // text={logText}
          follow={autoFollow}
          selectableLines
          external
          enableLineNumbers={isLargeScreen}
          onScroll={(scrollInfo) => {
            const { scrollTop, scrollHeight, clientHeight } = scrollInfo;
            setAutoFollow(scrollHeight - scrollTop - clientHeight < 50);
          }}
          style={{
            height: '100%',
            width: '100%',
            background: '#101722',
            color: '#e8eef8',
            fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
            fontSize: '13px',
          }}
        />
      </Box>
    </section>
  );
}
