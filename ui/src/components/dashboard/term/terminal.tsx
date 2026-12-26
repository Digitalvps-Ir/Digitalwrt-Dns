'use client';

import * as React from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { useTranslation } from 'react-i18next';

import '@xterm/xterm/css/xterm.css';

type SessionState = 'idle' | 'connecting' | 'connected' | 'closed';

export function WebTerminal(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const isPersian = i18n.language.startsWith('fa');
  const hostRef = React.useRef<HTMLDivElement>(null);
  const terminalRef = React.useRef<Terminal | null>(null);
  const socketRef = React.useRef<WebSocket | null>(null);
  const [state, setState] = React.useState<SessionState>('idle');

  const disconnect = React.useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
    terminalRef.current?.dispose();
    terminalRef.current = null;
    setState('closed');
  }, []);

  React.useEffect(() => () => {
    socketRef.current?.close();
    terminalRef.current?.dispose();
  }, []);

  const connect = React.useCallback(() => {
    if (!hostRef.current || socketRef.current) return;
    terminalRef.current?.dispose();
    hostRef.current.replaceChildren();
    setState('connecting');
    const terminal = new Terminal({
      allowTransparency: false,
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
      fontSize: 13,
      scrollback: 1000,
      theme: { background: '#0d1523', foreground: '#e7eefb', cursor: '#f48f72' },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(hostRef.current);
    terminalRef.current = terminal;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/api/tool/term`);
    socket.binaryType = 'arraybuffer';
    socketRef.current = socket;
    const sendSize = (): void => {
      if (socket.readyState !== WebSocket.OPEN) return;
      fit.fit();
      const size = new ArrayBuffer(5);
      const view = new DataView(size);
      view.setUint8(0, 2);
      view.setUint16(1, terminal.cols);
      view.setUint16(3, terminal.rows);
      socket.send(size);
    };
    const observer = new ResizeObserver(sendSize);
    observer.observe(hostRef.current);
    const input = terminal.onData((data) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(data);
    });
    socket.onopen = () => {
      setState('connected');
      sendSize();
      terminal.focus();
    };
    socket.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
      if (typeof event.data === 'string') {
        terminal.writeln(event.data);
      } else {
        const data = new Uint8Array(event.data);
        if (data.length > 1 && data[0] === 0) terminal.write(data.slice(1));
      }
    };
    socket.onclose = () => {
      observer.disconnect();
      input.dispose();
      socketRef.current = null;
      setState('closed');
    };
    socket.onerror = () => {
      terminal.writeln('\r\nConnection failed. Check terminal access in the router settings.');
    };
  }, []);

  return (
    <section className="dw-terminal-page" aria-label={t('Terminal')}>
      <header className="dw-terminal-header">
        <div>
          <p>DigitalWRT DNS / SECURE SHELL</p>
          <h1>{t('Terminal')}</h1>
          <span>{isPersian ? 'ورود حساب سیستم برای اجرای فرمان لازم است' : 'System login is required before running commands'}</span>
        </div>
        <div className="dw-terminal-actions">
          <span className={`dw-terminal-state dw-terminal-state-${state}`} role="status">
            {isPersian ? { idle: 'آماده', connecting: 'در حال اتصال', connected: 'متصل', closed: 'قطع شده' }[state]
              : { idle: 'Ready', connecting: 'Connecting', connected: 'Connected', closed: 'Disconnected' }[state]}
          </span>
          {state === 'connected' || state === 'connecting' ? (
            <button type="button" onClick={disconnect}>{isPersian ? 'قطع اتصال' : 'Disconnect'}</button>
          ) : (
            <button type="button" onClick={connect}>{isPersian ? 'شروع نشست' : 'Start session'}</button>
          )}
        </div>
      </header>
      <div className="dw-terminal-screen" ref={hostRef} dir="ltr" />
    </section>
  );
}
