// Spawns external tools with argument arrays (never a shell string) and kills them cleanly.
import { spawn } from 'node:child_process';

export function killTree(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  if (process.platform === 'win32') {
    // yt-dlp starts ffmpeg as a child; /T takes the whole tree down.
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } else {
    child.kill('SIGKILL');
  }
}

export class ProcessError extends Error {
  constructor(message, { code, stderr, canceled, timedOut } = {}) {
    super(message);
    this.code = code;
    this.stderr = stderr || '';
    this.canceled = !!canceled;
    this.timedOut = !!timedOut;
  }
}

/**
 * Runs a command and resolves with { code, stdout, stderr }. Rejects with ProcessError on a
 * non-zero exit, timeout or cancel. onStdoutLine / onStderrLine get each line as it arrives.
 */
export function run(cmd, args, { signal, timeoutMs, env, cwd, onStdoutLine, onStderrLine, maxBuffer = 64 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ProcessError('Cancelado', { canceled: true }));

    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, env, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      return reject(new ProcessError(`${err.code || 'ERR'} ${cmd}: ${err.message}`, { stderr: err.message }));
    }

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let canceled = false;
    const bufs = { out: '', err: '' };

    const feed = (key, chunk, cb) => {
      if (!cb) return;
      bufs[key] += chunk;
      const lines = bufs[key].split(/\r?\n|\r/);
      bufs[key] = lines.pop();
      for (const line of lines) if (line) cb(line);
    };

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      if (stdout.length < maxBuffer) stdout += d;
      feed('out', d, onStdoutLine);
    });
    child.stderr.on('data', (d) => {
      stderr += d;
      if (stderr.length > 256 * 1024) stderr = stderr.slice(-128 * 1024);
      feed('err', d, onStderrLine);
    });

    const onAbort = () => {
      canceled = true;
      killTree(child);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          killTree(child);
        }, timeoutMs)
      : null;

    child.on('error', (err) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new ProcessError(`${err.code || 'ERR'} ${cmd}: ${err.message}`, { stderr: `${err.code} ${cmd}` }));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (bufs.out && onStdoutLine) onStdoutLine(bufs.out);
      if (bufs.err && onStderrLine) onStderrLine(bufs.err);
      if (canceled) return reject(new ProcessError('Cancelado', { canceled: true, stderr }));
      if (timedOut) return reject(new ProcessError('Tempo esgotado', { timedOut: true, stderr }));
      if (code !== 0) return reject(new ProcessError(`${cmd} saiu com código ${code}`, { code, stderr }));
      resolve({ code, stdout, stderr });
    });
  });
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ProcessError('Cancelado', { canceled: true }));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new ProcessError('Cancelado', { canceled: true }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
