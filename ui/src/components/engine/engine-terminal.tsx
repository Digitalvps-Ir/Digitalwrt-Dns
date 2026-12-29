'use client';

import * as React from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

type State = 'ready' | 'running';

export function EngineTerminal({ execute }: { execute: (command: string) => Promise<string> }): React.JSX.Element {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const terminalRef = React.useRef<Terminal | null>(null);
  const executeRef = React.useRef(execute);
  const transcriptRef = React.useRef('');
  const [state, setState] = React.useState<State>('ready');

  React.useEffect(() => { executeRef.current = execute; }, [execute]);

  React.useEffect(() => {
    if (!hostRef.current) return;
    const term = new Terminal({
      allowTransparency: false,
      cursorBlink: true,
      convertEol: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
      fontSize: 13,
      scrollback: 1000,
      theme: { background: '#0d1523', foreground: '#e7eefb', cursor: '#f48f72' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current);
    terminalRef.current = term;
    fit.fit();
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(hostRef.current);
    const prompt = 'root@x28:~# ';
    let input = '';
    let running = false;
    const history: string[] = [];
    let historyIndex = 0;
    term.writeln('DigitalWRT DNS  /  X28');
    term.writeln('Short commands only. 15s timeout. 16 KiB output limit.');
    term.write(`\r\n${prompt}`);

    function replaceInput(next: string): void {
      term.write('\r\u001B[2K');
      term.write(prompt + next);
      input = next;
    }

    async function run(command: string): Promise<void> {
      running = true;
      setState('running');
      transcriptRef.current += `${prompt}${command}\n`;
      try {
        const output = await executeRef.current(command);
        const normalized = output.replaceAll(/\r?\n/g, '\r\n');
        if (normalized) term.write(normalized);
        if (!normalized.endsWith('\r\n')) term.write('\r\n');
        transcriptRef.current += `${output}\n`;
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'فرمان اجرا نشد';
        term.writeln(`ERROR: ${detail}`);
        transcriptRef.current += `ERROR: ${detail}\n`;
      } finally {
        running = false;
        setState('ready');
        term.write(prompt);
      }
    }

    const inputListener = term.onData(data => {
      if (running) return;
      if (data === '\u001B[A' || data === '\u001B[B') {
        historyIndex = Math.max(0, Math.min(history.length, historyIndex + (data === '\u001B[A' ? -1 : 1)));
        replaceInput(history[historyIndex] || '');
        return;
      }
      for (const char of data) {
        if (char === '\r' || char === '\n') {
          term.write('\r\n');
          const command = input.trim();
          input = '';
          if (command) {
            history.push(command);
            historyIndex = history.length;
            void run(command);
          } else term.write(prompt);
        } else if (char === '\u007F') {
          if (input.length > 0) replaceInput(input.slice(0, -1));
        } else if (char >= ' ' && input.length < 2048) {
          input += char;
          term.write(char);
        }
      }
    });
    return () => { inputListener.dispose(); observer.disconnect(); term.dispose(); terminalRef.current = null; };
  }, []);

  return <section className="dw-terminal-page" aria-label="ترمینال مودم">
    <header className="dw-terminal-header">
      <div><p>DigitalWRT DNS / SECURE SHELL</p><h1>ترمینال مودم</h1><span>کنسول فرمان محدود هستهٔ مستقل</span></div>
      <div className="dw-terminal-actions">
        <span className={`dw-terminal-state dw-terminal-state-${state === 'ready' ? 'connected' : 'connecting'}`} role="status">{state === 'ready' ? 'آماده' : 'در حال اجرا'}</span>
        <button type="button" onClick={() => { terminalRef.current?.clear(); terminalRef.current?.write('root@x28:~# '); transcriptRef.current = ''; }}>پاک کردن</button>
        <button type="button" onClick={() => { void navigator.clipboard.writeText(transcriptRef.current); }}>کپی</button>
      </div>
    </header>
    <div className="dw-terminal-screen" ref={hostRef} dir="ltr" />
  </section>;
}
