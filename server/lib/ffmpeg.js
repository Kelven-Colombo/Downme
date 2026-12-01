import { run } from './proc.js';
import { childEnv } from './bins.js';

export async function probe(bins, file, { signal } = {}) {
  const { stdout } = await run(
    bins.ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { signal, timeoutMs: 60_000, env: childEnv(bins) },
  );
  return JSON.parse(stdout);
}

/** Runs ffmpeg with "-progress pipe:1" args and reports 0..1 progress. */
export async function runFfmpeg(bins, args, { signal, durationSec, onProgress, onLog } = {}) {
  return run(bins.ffmpeg, args, {
    signal,
    env: childEnv(bins),
    maxBuffer: 1024 * 1024,
    onStdoutLine: (line) => {
      const m = line.match(/^out_time_(?:us|ms)=(\d+)/);
      if (m && durationSec > 0 && onProgress) {
        onProgress(Math.min(1, Number(m[1]) / 1e6 / durationSec));
      }
    },
    onStderrLine: (line) => onLog?.(`[ffmpeg] ${line}`),
  });
}
