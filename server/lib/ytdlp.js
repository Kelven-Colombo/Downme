import fs from 'node:fs/promises';
import path from 'node:path';
import { run, ProcessError } from './proc.js';
import { childEnv } from './bins.js';
import { formatSelector } from './ffmpegArgs.js';

const UNAVAILABLE_TITLES = new Set(['[Private video]', '[Deleted video]', '[Unavailable video]']);

export class YtDlp {
  constructor({ bins, getSettings }) {
    this.bins = bins;
    this.getSettings = getSettings;
    this.updating = null; // Promise while self-update runs; downloads wait for it.
    this.status = { version: null, lastCheck: null, lastResult: null, error: null };
  }

  baseArgs() {
    const s = this.getSettings();
    const args = ['--ignore-config', '--no-color'];
    if (this.bins.ffmpegDir) args.push('--ffmpeg-location', this.bins.ffmpegDir);
    if (this.bins.deno) args.push('--js-runtimes', `deno:${this.bins.deno}`);
    if (s.cookiesBrowser) args.push('--cookies-from-browser', s.cookiesBrowser);
    return args;
  }

  exec(args, opts = {}) {
    return run(this.bins.ytdlp, [...this.baseArgs(), ...args], { env: childEnv(this.bins), ...opts });
  }

  async version() {
    const { stdout } = await run(this.bins.ytdlp, ['--version'], { timeoutMs: 30_000, env: childEnv(this.bins) });
    this.status.version = stdout.trim();
    return this.status.version;
  }

  /** Self-update (works for the standalone yt-dlp.exe). */
  update() {
    if (this.updating) return this.updating;
    this.updating = (async () => {
      try {
        const { stdout, stderr } = await run(this.bins.ytdlp, ['-U'], { timeoutMs: 180_000, env: childEnv(this.bins) });
        const text = `${stdout}\n${stderr}`;
        this.status.lastResult = /up to date/i.test(text) ? 'up-to-date' : /updated yt-dlp|updating to/i.test(text) ? 'updated' : 'unknown';
        this.status.error = null;
      } catch (err) {
        this.status.lastResult = 'error';
        this.status.error = (err.stderr || err.message || '').slice(-500);
      } finally {
        this.status.lastCheck = new Date().toISOString();
        this.updating = null;
      }
      await this.version().catch(() => {});
      return this.status;
    })();
    return this.updating;
  }

  async waitForUpdate() {
    if (this.updating) await this.updating.catch(() => {});
  }

  /**
   * Reads title/thumbnail/items without downloading. Mixes are endless, so they are capped.
   * kind: 'video' | 'playlist' | 'mix'
   */
  async inspect(url, { kind, mixLimit = 25, signal, timeoutMs } = {}) {
    await this.waitForUpdate();
    const args = ['-J', '--flat-playlist', '--no-warnings'];
    if (kind === 'video') args.push('--no-playlist');
    if (kind === 'mix') args.push('--playlist-items', `1:${mixLimit}`);
    args.push('--', url);

    const { stdout } = await this.exec(args, { signal, timeoutMs: timeoutMs ?? (kind === 'video' ? 45_000 : 90_000) });
    let info;
    try {
      info = JSON.parse(stdout);
    } catch {
      throw new ProcessError('Resposta inesperada do yt-dlp', { stderr: stdout.slice(0, 2000) });
    }

    if (info._type === 'playlist') {
      const entries = (info.entries || []).filter(Boolean);
      const items = [];
      let skipped = 0;
      for (const e of entries) {
        if (!e.id || UNAVAILABLE_TITLES.has(e.title)) {
          skipped++;
          continue;
        }
        items.push({
          id: e.id,
          title: e.title || e.id,
          url: `https://www.youtube.com/watch?v=${e.id}`,
          duration: e.duration ?? null,
          uploader: e.uploader || e.channel || null,
        });
      }
      const thumbs = info.thumbnails || [];
      return {
        kind,
        title: info.title || 'Playlist',
        uploader: info.uploader || info.channel || null,
        thumbnail: thumbs.length ? thumbs[thumbs.length - 1].url : (entries[0]?.thumbnails?.at(-1)?.url ?? null),
        count: items.length,
        skipped,
        items,
      };
    }

    return {
      kind: 'video',
      title: info.title,
      uploader: info.uploader || info.channel || null,
      thumbnail: info.thumbnail || null,
      duration: info.duration ?? null,
      count: 1,
      skipped: 0,
      items: [{ id: info.id, title: info.title, url: `https://www.youtube.com/watch?v=${info.id}`, duration: info.duration ?? null }],
    };
  }

  /**
   * Downloads the source media (plus thumbnail for audio) into workDir.
   * Returns { file, cover, info }.
   */
  async download({ url, preset, workDir, signal, onProgress, onLog }) {
    await this.waitForUpdate();
    await fs.mkdir(workDir, { recursive: true });

    const expectedStreams = preset.kind === 'video' && formatSelector(preset).includes('+') ? 2 : 1;
    const args = [
      '-f', formatSelector(preset),
      '--no-playlist',
      '--newline',
      '--retries', '3',
      '--fragment-retries', '3',
      '--progress-template', 'download:DLP|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s',
      '--write-info-json',
      '-o', path.join(workDir, 'media.%(ext)s'),
      '-o', `infojson:${path.join(workDir, 'info')}`,
    ];
    if (preset.kind === 'audio' && preset.cover?.embed) {
      args.push('--write-thumbnail', '--convert-thumbnails', 'jpg', '-o', `thumbnail:${path.join(workDir, 'cover.%(ext)s')}`);
    }
    if (preset.kind === 'video') args.push('--merge-output-format', 'mkv');
    args.push('--', url);

    let stream = 0;
    let lastBytes = 0;
    await this.exec(args, {
      signal,
      onStdoutLine: (line) => {
        if (!line.startsWith('DLP|')) {
          onLog?.(`[yt-dlp] ${line}`);
          return;
        }
        const [, done, total, estimate] = line.split('|');
        const d = Number(done) || 0;
        const t = Number(total) || Number(estimate) || 0;
        if (d < lastBytes) stream = Math.min(stream + 1, expectedStreams - 1);
        lastBytes = d;
        if (t > 0) onProgress?.((stream + Math.min(1, d / t)) / expectedStreams);
      },
      onStderrLine: (line) => onLog?.(`[yt-dlp] ${line}`),
    });

    const files = await fs.readdir(workDir);
    const media = files.find((f) => f.startsWith('media.') && !f.endsWith('.part') && !f.endsWith('.ytdl'));
    if (!media) throw new ProcessError('O download terminou sem arquivo', { stderr: files.join(', ') });
    const coverName = files.find((f) => /^cover\.(jpe?g|png|webp)$/i.test(f));
    let info = {};
    try {
      info = JSON.parse(await fs.readFile(path.join(workDir, 'info.info.json'), 'utf8'));
    } catch {
      onLog?.('[downme] info.json não encontrado, usando dados básicos');
    }
    return { file: path.join(workDir, media), cover: coverName ? path.join(workDir, coverName) : null, info };
  }
}
