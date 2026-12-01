// Finds yt-dlp, ffmpeg, ffprobe and deno. yt-dlp is copied to the user data folder so it can
// update itself even when the app is installed somewhere read-only.
import fs from 'node:fs';
import path from 'node:path';

const EXE = process.platform === 'win32' ? '.exe' : '';

function firstExisting(...candidates) {
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

export function resolveBins({ binDir, dataDir }) {
  const userBin = path.join(dataDir, 'bin');
  fs.mkdirSync(userBin, { recursive: true });

  const bundled = (name) => (binDir ? path.join(binDir, name + EXE) : null);

  const userYtdlp = path.join(userBin, 'yt-dlp' + EXE);
  const bundledYtdlp = bundled('yt-dlp');
  if (!fs.existsSync(userYtdlp) && bundledYtdlp && fs.existsSync(bundledYtdlp)) {
    fs.copyFileSync(bundledYtdlp, userYtdlp);
  }

  const ffmpeg = firstExisting(bundled('ffmpeg'));
  const ffprobe = firstExisting(bundled('ffprobe'));
  const deno = firstExisting(bundled('deno'));

  return {
    // Fall back to whatever is on PATH (handy in development).
    ytdlp: fs.existsSync(userYtdlp) ? userYtdlp : 'yt-dlp',
    ffmpeg: ffmpeg || 'ffmpeg',
    ffprobe: ffprobe || 'ffprobe',
    deno,
    ffmpegDir: ffmpeg ? path.dirname(ffmpeg) : null,
    binDir,
    found: {
      ytdlp: fs.existsSync(userYtdlp),
      ffmpeg: !!ffmpeg,
      ffprobe: !!ffprobe,
      deno: !!deno,
    },
  };
}

/** Environment for child processes: bundled bin folder first on PATH. */
export function childEnv(bins) {
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  if (bins.binDir) env[key] = `${bins.binDir}${path.delimiter}${env[key] || ''}`;
  return env;
}
