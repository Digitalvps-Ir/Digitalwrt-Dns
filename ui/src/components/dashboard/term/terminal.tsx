'use client';

import * as React from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { useTranslation } from 'react-i18next';

import '@xterm/xterm/css/xterm.css';

type SessionState = 'idle' | 'connecting' | 'connected' | 'closed';

export function WebTerminal({ execute }: { execute?: (command: string) => Promise<string> } = {}): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const isPersian = i18n.language.startsWith('fa');
  const hostRef = React.useRef<HTMLDivElement>(null);
  const terminalRef = React.useRef<Terminal | null>(null);
  const socketRef = React.useRef<WebSocket | null>(null);
  const commandCleanupRef = React.useRef<(() => void) | null>(null);
  const executeRef = React.useRef(execute);
  const [state, setState] = React.useState<SessionState>('idle');

  React.useEffect(() => { executeRef.current = execute; }, [execute]);

  const disconnect = React.useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
    commandCleanupRef.current?.();
    commandCleanupRef.current = null;
    terminalRef.current?.dispose();
    terminalRef.current = null;
    setState('closed');
  }, []);

  React.useEffect(() => () => {
    socketRef.current?.close();
    commandCleanupRef.current?.();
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

    if (execute) {
      fit.fit();
      const observer = new ResizeObserver(() => fit.fit());
      observer.observe(hostRef.current);
      const prompt = 'root@x28:~# ';
      let command = '';
      let running = false;
      let disposed = false;
      const history: string[] = [];
      let historyIndex = 0;
      terminal.writeln('DigitalWRT DNS  /  X28');
      terminal.writeln('Short commands only. 15s timeout. 16 KiB output limit.');
      terminal.write(`\r\n${prompt}`);
      const replaceCommand = (next: string): void => {
        terminal.write('\r\u001B[2K' + prompt + next);
        command = next;
      };
      const run = async (value: string): Promise<void> => {
        running = true;
        try {
          const output = await executeRef.current?.(value) || '';
          if (disposed) return;
          const normalized = output.replaceAll(/\r?\n/g, '\r\n');
          if (normalized) terminal.write(normalized);
          if (!normalized.endsWith('\r\n')) terminal.write('\r\n');
        } catch (error) {
          if (disposed) return;
          terminal.writeln(`ERROR: ${error instanceof Error ? error.message : 'Command failed'}`);
        } finally {
          running = false;
          if (!disposed) terminal.write(prompt);
        }
      };
      const input = terminal.onData(data => {
        if (running) return;
        if (data === '\u001B[A' || data === '\u001B[B') {
          historyIndex = Math.max(0, Math.min(history.length, historyIndex + (data === '\u001B[A' ? -1 : 1)));
          replaceCommand(history[historyIndex] || '');
          return;
        }
        for (const char of data) {
          if (char === '\r' || char === '\n') {
            terminal.write('\r\n');
            const value = command.trim();
            command = '';
            if (value) { history.push(value); historyIndex = history.length; void run(value); }
            else terminal.write(prompt);
          } else if (char === '\u007F') {
            if (command.length > 0) replaceCommand(command.slice(0, -1));
          } else if (char >= ' ' && command.length < 2048) {
            command += char;
            terminal.write(char);
          }
        }
      });
      commandCleanupRef.current = () => { disposed = true; observer.disconnect(); input.dispose(); };
      setState('connected');
      terminal.focus();
      return;
    }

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
  }, [execute]);

  return (
    <section className="dw-terminal-page" aria-label={t('Terminal')}>
      <header className="dw-terminal-header">
        <div>
          <p>DigitalWRT DNS / SECURE SHELL</p>
          <h1>{t('Terminal')}</h1>
          <span>{execute ? (isPersian ? 'فرمان‌های کوتاه با نشست LuCI اجرا می‌شوند' : 'Short commands run through the LuCI session') : (isPersian ? 'ورود حساب سیستم برای اجرای فرمان لازم است' : 'System login is required before running commands')}</span>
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
