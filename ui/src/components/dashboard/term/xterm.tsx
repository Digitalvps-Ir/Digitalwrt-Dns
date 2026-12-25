"use client";

import * as React from 'react';

import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SerializeAddon } from "@xterm/addon-serialize";
import { Alert, Box } from '@mui/material';

import "@xterm/xterm/css/xterm.css";
import KeyboardOptionKeyIcon from '@mui/icons-material/KeyboardOptionKey';
import TransitEnterexitIcon from '@mui/icons-material/TransitEnterexit';

// Move getCtrlChar to outer scope for unicorn/consistent-function-scoping
const getCtrlChar = (char: string): string => {
  const code = char.toUpperCase().codePointAt(0);
  return char.length === 1 && code !== undefined && code >= 64 && code <= 95
    ? String.fromCodePoint(code - 64)
    : char;
};

import {
  KeyboardControlKey as CtrlIcon,
  SelectAll,
  KeyboardTab as TabIcon,
} from '@mui/icons-material';
import { useUser } from '@/hooks/use-user';
import { authClient } from '@/lib/auth/client';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';

type RefreshWinSizeType = () => void;

export function TerminalTable(): React.JSX.Element {

  const router = useRouter();
  const terminalRef = React.useRef<HTMLDivElement>(null);
  const termRef = React.useRef<Terminal | null>(null);
  const sockRef = React.useRef<WebSocket | null>(null);
  const refreshWinSizeRef = React.useRef<RefreshWinSizeType | null>(null);
  const ctrl = React.useRef(false);
  const alt = React.useRef(false);
  const [isCtrlPressed, setIsCtrlPressed] = React.useState(false);
  const [isAltPressed, setIsAltPressed] = React.useState(false);
  const [connectionState, setConnectionState] = React.useState<'connecting' | 'live' | 'offline'>('connecting');
  const [retryKey, setRetryKey] = React.useState(0);
  const { checkSessionError, setXtermSocket, setXtermBuff } = useUser();
  const hasInitialized = React.useRef(false);
  const { t } = useTranslation();

  const { user } = useUser();
  const userRef = React.useRef(user);
  const userId = user?.id;
  const isDisplayError = React.useMemo(() => user === null, [user]);

  React.useEffect(() => { userRef.current = user; }, [user]);

  React.useEffect(() => {
    const handleResize = (): void => {
      refreshWinSizeRef.current?.();
    };

    window.visualViewport?.addEventListener('resize', handleResize);
    handleResize();

    return () => {
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, []);

  type ActionId = 'SELECT_ALL' | 'CTRL' | 'ALT' | 'TAB' | 'ESC';

  const actions = React.useMemo(() => [
    { icon: <SelectAll />, name: t('SELECT ALL'), id: 'SELECT_ALL' as const },
    { icon: isCtrlPressed ? <CtrlIcon style={{ color: 'red' }} /> : <CtrlIcon />, name: 'CTRL', id: 'CTRL' as const },
    { icon: isAltPressed ? <KeyboardOptionKeyIcon style={{ color: 'red' }} /> : <KeyboardOptionKeyIcon />, name: 'ALT', id: 'ALT' as const },
    { icon: <TabIcon />, name: 'TAB', id: 'TAB' as const },
    { icon: <TransitEnterexitIcon />, name: 'ESC', id: 'ESC' as const },
  ], [isAltPressed, isCtrlPressed, t]);

  const pauseTerm = (): void => {
    const buffer = new ArrayBuffer(1);
    const dataview = new DataView(buffer);
    if (!sockRef.current) {
      return;
    }

    if (sockRef.current.readyState !== WebSocket.OPEN) {
      return;
    }

    dataview.setUint8(0, 3);
    sockRef.current.send(buffer);
  }

  const resumeTerm = (): void => {
    const buffer = new ArrayBuffer(1);
    const dataview = new DataView(buffer);
    if (!sockRef.current) {
      return;
    }

    if (sockRef.current.readyState !== WebSocket.OPEN) {
      return;
    }

    dataview.setUint8(0, 4);
    sockRef.current.send(buffer);
  }

  const setWinSize = (cols: number, rows: number): void => {
    const buffer = new ArrayBuffer(5);
    const dataview = new DataView(buffer);
    if (!sockRef.current) {
      return;
    }

    if (sockRef.current.readyState !== WebSocket.OPEN) {
      return;
    }

    dataview.setUint8(0, 2);
    dataview.setUint16(1, cols);
    dataview.setUint16(3, rows);
    sockRef.current.send(buffer);
  }

  React.useEffect(() => {
    if (hasInitialized.current || !userRef.current) {
      return;
    }

    let disposed = false;
    hasInitialized.current = true;

    const term = new Terminal(
      {
        smoothScrollDuration: 200,
        scrollSensitivity: 3,
        scrollback: 1500,
        fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
        fontSize: 13,
        lineHeight: 1.35,
        cursorBlink: false,
        theme: {
          background: '#101722',
          foreground: '#e8eef8',
          cursor: '#ff826e',
          selectionBackground: '#465670',
        },
      }
    );
    termRef.current = term;

    const addonfit = new FitAddon();
    const addonserialize = new SerializeAddon();
    term.loadAddon(addonfit);
    term.loadAddon(new WebLinksAddon());
    term.loadAddon(addonserialize);

    if (terminalRef) {
      term.open(terminalRef.current!);
      addonfit.fit();
    }

    term.onData((data) => {
      if (!sockRef.current) {
        return;
      }

      if (sockRef.current.readyState !== WebSocket.OPEN) {
        return;
      }

      let sendData = data;

      if (ctrl.current) {
        sendData = getCtrlChar(sendData);
        ctrl.current = false;
        setIsCtrlPressed(false);
      }

      if (alt.current) {
        sockRef.current.send('\u001B');
        alt.current = false;
        setIsAltPressed(false);
      }

      sockRef.current.send(sendData);
    });

    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    let refreshWin = false;

    if (userRef.current?.xtermSocket) {
      const socket = userRef.current.xtermSocket as WebSocket;
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        sockRef.current = socket;
        refreshWin = true;
        resumeTerm();
      } else {
        socket.close();
        setXtermSocket?.(null);
      }
    }

    if (!sockRef.current) {
      const socket = new WebSocket(`${protocol}://${window.location.host}/api/tool/term`);
      sockRef.current = socket;
      setXtermSocket?.(sockRef.current);
    }

    sockRef.current.onmessage = (event: MessageEvent) => {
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
            term.write("Invalid data type received.\r\n");
            if (sockRef.current) {
              sockRef.current.close();
              sockRef.current = null;
            }
          }
        };
        reader.readAsArrayBuffer(event.data);
      } else {
        term.write("Invalid data type received.\r\n");
  sockRef.current?.close();
  sockRef.current = null;
      }
    };

    sockRef.current.onerror = () => {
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

    sockRef.current.onopen = () => {
      setConnectionState('live');
      term.clear();
      term.reset();
      if (window.matchMedia('(pointer: fine)').matches) term.focus();
      addonfit.fit();
      setWinSize(term.cols, term.rows);
    };

    sockRef.current.onclose = () => {
      if (disposed) return;
      setConnectionState('offline');
      sockRef.current = null;
    }

    const handleBeforeUnload = (): void => {
      sockRef.current?.close();
      sockRef.current = null;
    };

    const refreshWinSize = (): void => {
      if (!termRef.current) {
        return;
      }
      addonfit.fit();
      setWinSize(termRef.current.cols, termRef.current.rows);
    }
    refreshWinSizeRef.current = refreshWinSize;
    const resizeObserver = new ResizeObserver(refreshWinSize);
    if (terminalRef.current) resizeObserver.observe(terminalRef.current);
    window.addEventListener('beforeunload', handleBeforeUnload);

    const processMessage = (data: ArrayBuffer): void => {
      const dataview = new DataView(data);
      if (dataview.byteLength === 0) return;
      const type = dataview.getUint8(0);
      switch (type) {
        case 0: {
          const msgStr = new TextDecoder().decode(data.slice(1));
          term.write(msgStr);
          break;
        }
        case 1: {
          const errStr = new TextDecoder().decode(data.slice(1));
          term.write(errStr);
          break;
        }
        case 2: {
          if (dataview.byteLength < 5) break;
          const cols = dataview.getUint16(1);
          const rows = dataview.getUint16(3);
          term.resize(cols, rows);
          break;
        }
      }
    }

    if (refreshWin) {
      if (sockRef.current?.readyState === WebSocket.OPEN) setConnectionState('live');
      if (refreshWinSizeRef.current) {
        setWinSize(term.cols, term.rows + 10);
        addonfit.fit();
        refreshWinSizeRef.current();
      }

      if (userRef.current?.xtermBuff) {
        term.write(userRef.current.xtermBuff as Uint8Array);
      }
    }

    const socketSetBackgroupd = (): void => {
      if (!sockRef.current) {
        return;
      }

      if (sockRef.current.readyState !== WebSocket.OPEN && sockRef.current.readyState !== WebSocket.CONNECTING) {
        sockRef.current.close();
  setXtermSocket?.(null);
        return;
      }

      if (sockRef.current.readyState === WebSocket.OPEN) {
        pauseTerm();
      }

      sockRef.current.onopen = () => {
        // NOOP
      };
      sockRef.current.onmessage = () => {
        // NOOP
        if (userRef.current?.xtermBuff) {
          setXtermBuff?.(null);
        }
      };
      sockRef.current.onerror = () => {
        // NOOP
      };
      sockRef.current.onclose = () => {
  sockRef.current = null;
  setXtermSocket?.(null);
      };
    }

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      window.removeEventListener('beforeunload', handleBeforeUnload);
      refreshWinSizeRef.current = null;
      socketSetBackgroupd();
      const strXterm = addonserialize.serialize();
      if (strXterm) {
        setXtermBuff?.(strXterm);
      }
      sockRef.current = null;
      hasInitialized.current = false;
      term.dispose();
    }
  }, [t, checkSessionError, router, userId, retryKey, setXtermSocket, setXtermBuff]);

  const handleAction = (id: ActionId): void => {
    switch (id) {
      case 'SELECT_ALL': {
        if (termRef.current) {
          termRef.current.selectAll();
        }
        break;
      }
      case 'CTRL': {
        ctrl.current = !ctrl.current;
        setIsCtrlPressed(ctrl.current);
        break;
      }
      case 'ALT': {
        alt.current = !alt.current;
        setIsAltPressed(alt.current);
        break;
      }
      case 'TAB': {
        if (sockRef.current) {
          sockRef.current.send('\t');
        }
        break;
      }
      case 'ESC': {
        if (sockRef.current) {
          sockRef.current.send('\u001B');
        }
        break;
      }
    }

    if (termRef.current) {
      termRef.current.focus();
    }
  };

  if (isDisplayError) {
    return <Alert severity="info">{t('Refresh the page to restore the terminal session.')}</Alert>;
  }

  return (
    <section className="dw-console-shell dw-terminal-shell" aria-label={t('Terminal')}>
      <header className="dw-console-header">
        <div><p className="dw-console-eyebrow">DigitalWRT DNS / SHELL</p><h1>{t('Terminal')}</h1></div>
        <span className={`dw-console-status is-${connectionState}`} role="status"><i aria-hidden="true" />{t(connectionState === 'live' ? 'Connected' : connectionState === 'connecting' ? 'Connecting' : 'Disconnected')}</span>
      </header>
      {connectionState === 'offline' && <div className="dw-console-notice" role="alert"><span>{t('Terminal connection is unavailable. Check whether terminal access is enabled, then reconnect.')}</span><button type="button" onClick={() => { sockRef.current?.close(); setXtermSocket?.(null); setConnectionState('connecting'); setRetryKey(value => value + 1); }}>{t('Reconnect')}</button></div>}
      <Box className="dw-terminal-output" ref={terminalRef} dir="ltr" />
      <div className="dw-terminal-keys" role="toolbar" aria-label={t('Terminal keys')}>
        {actions.map((action) => (
          <button key={action.id} type="button" title={action.name} aria-label={action.name}
            aria-pressed={action.id === 'CTRL' ? isCtrlPressed : action.id === 'ALT' ? isAltPressed : undefined}
            className={(action.id === 'CTRL' && isCtrlPressed) || (action.id === 'ALT' && isAltPressed) ? 'is-active' : undefined}
            disabled={connectionState !== 'live'}
            onClick={() => handleAction(action.id)}>
            {action.icon}<span>{action.id === 'SELECT_ALL' ? t('All') : action.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
