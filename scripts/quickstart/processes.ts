/** Starting the servers with labelled output, and stopping each with every process it started, on any system. */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';

const COLORS: Record<string, string> = { api: '36', web: '35', setup: '33', docker: '34' };

export function prefixFor(label: string, color = !!process.stdout.isTTY): string {
  const tag = `[${label}]`.padEnd(8);
  const code = COLORS[label];
  return color && code ? `\x1b[${code}m${tag}\x1b[0m` : tag;
}

function forward(stream: NodeJS.ReadableStream | null, label: string, out: NodeJS.WriteStream) {
  if (!stream) return;
  const prefix = prefixFor(label);
  createInterface({ input: stream }).on('line', (line) => out.write(`${prefix} ${line}\n`));
}

export type Child = { label: string; proc: ChildProcess; exited: Promise<number | null> };

/**
 * Runs Bun itself (`process.execPath`) unless `command` names another program, with no shell in between. On macOS and Linux the child leads
 * its own process group, so stopping it reaches the processes it starts (Next.js runs several). Windows has no
 * process groups to signal; `stop` uses `taskkill /T` there instead. Not `detached` on Windows: that would open a
 * console window per server.
 */
export function start(label: string, args: string[], cwd: string, env: Record<string, string>, command = process.execPath): Child {
  const proc = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env, FORCE_COLOR: process.stdout.isTTY ? '1' : '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
  });
  forward(proc.stdout, label, process.stdout);
  forward(proc.stderr, label, process.stderr);
  const exited = new Promise<number | null>((resolve) => {
    proc.on('exit', (code) => resolve(code));
    proc.on('error', (e) => {
      process.stderr.write(`${prefixFor(label)} could not start: ${e.message}\n`);
      resolve(1);
    });
  });
  return { label, proc, exited };
}

function running(child: Child): boolean {
  return child.proc.exitCode === null && child.proc.signalCode === null;
}

function signalTree(child: Child, signal: NodeJS.Signals) {
  const pid = child.proc.pid;
  if (!pid) return;
  if (process.platform === 'win32') {
    // /T takes the whole tree, /F because Windows console programs can't be asked to stop from outside.
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, signal); // the whole group
  } catch {
    try {
      child.proc.kill(signal);
    } catch {
      // already gone
    }
  }
}

/** Asks politely (SIGTERM), then forces (SIGKILL) whatever is left of the group after `graceMs`. */
export async function stop(child: Child, graceMs = 8000): Promise<void> {
  const pid = child.proc.pid;
  if (running(child)) {
    signalTree(child, 'SIGTERM');
    const timedOut = await Promise.race([
      child.exited.then(() => false),
      new Promise<boolean>((r) => setTimeout(() => r(true), graceMs)),
    ]);
    if (timedOut) signalTree(child, 'SIGKILL');
  }
  // The group leader may exit before its workers do; make sure none of them is left behind.
  if (pid && process.platform !== 'win32') {
    try {
      process.kill(-pid, 0);
      process.kill(-pid, 'SIGKILL');
    } catch {
      // no process left in the group
    }
  }
}

/** Polls `url` until it answers 200, the child exits, or `timeoutMs` passes. */
export async function waitForOk(url: string, child: Child, timeoutMs: number): Promise<'ok' | 'exited' | 'timeout'> {
  const deadline = Date.now() + timeoutMs;
  let exited = false;
  child.exited.then(() => {
    exited = true;
  });
  while (Date.now() < deadline) {
    if (exited) return 'exited';
    try {
      // The website's first page is compiled on the first request, which can take a while.
      const res = await fetch(url, { signal: AbortSignal.timeout(Math.max(1000, Math.min(120_000, deadline - Date.now()))) });
      await res.body?.cancel();
      if (res.status === 200) return 'ok';
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return 'timeout';
}
