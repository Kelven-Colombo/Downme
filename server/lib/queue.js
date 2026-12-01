import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildAudioArgs, buildVideoArgs, planVideo, canCopyOpus, pickStreams } from './ffmpegArgs.js';
import { AUDIO_EXT } from './presetSchema.js';
import { probe, runFfmpeg } from './ffmpeg.js';
import { verifyAudio, verifyVideo } from './verify.js';
import { buildBaseName, sanitizeFilename, uniquePath } from './sanitize.js';
import { extractTags } from './meta.js';
import { translateError, isRateLimit } from './errors.js';
import { sleep } from './proc.js';
import { Limiter } from './limiter.js';
import { JobLog, rotateLogs } from './logs.js';

const FINISHED = new Set(['done', 'warning', 'error', 'canceled']);
const RATE_LIMIT_WAITS = [30, 60, 120];

// Progress split: download 0-70%, conversion 70-95%, check + move 95-100%.
const DL_SHARE = 0.7;
const CONVERT_SHARE = 0.25;

async function moveFile(from, to) {
  try {
    await fs.rename(from, to);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.copyFile(from, to);
    await fs.rm(from, { force: true });
  }
}

/**
 * Two stages per item:
 *  1. Download (talks to YouTube): limited by "downloads ao mesmo tempo" and spaced by the safety pause.
 *  2. Convert + check (local only): runs in parallel with the next download, so it costs no extra time
 *     and adds no extra requests to YouTube.
 */
export class DownloadQueue extends EventEmitter {
  constructor({ ytdlp, bins, settings, presets, dataDir }) {
    super();
    this.ytdlp = ytdlp;
    this.bins = bins;
    this.settings = settings;
    this.presets = presets;
    this.tmpDir = path.join(dataDir, 'tmp');
    this.logDir = path.join(dataDir, 'logs');
    this.jobs = new Map();
    this.downloading = 0;
    this.reserved = new Set();
    this.lastDownloadEnd = new Map(); // groupId -> timestamp
    this.cooldownUntil = 0; // after HTTP 429, every download waits
    this.converter = new Limiter(Math.max(1, Math.min(2, os.cpus().length - 1)));
    rotateLogs(this.logDir);
    fs.rm(this.tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  publicJob(job) {
    const { _ctl, _log, _lastEmit, _preset, ...pub } = job;
    return pub;
  }

  list() {
    return [...this.jobs.values()].map((j) => this.publicJob(j));
  }

  get(id) {
    return this.jobs.get(id) || null;
  }

  emitJob(job, { throttle = false } = {}) {
    const now = Date.now();
    if (throttle && job._lastEmit && now - job._lastEmit < 200) return;
    job._lastEmit = now;
    this.emit('job', this.publicJob(job));
  }

  /**
   * items: [{ url, videoId, title, trackNumber }]. group: { id, title, size } for playlists/mixes.
   * The preset is copied into the job, so editing or deleting it later doesn't affect queued items.
   */
  add(items, { mode, preset, group = null }) {
    const created = items.map((item, i) => {
      const job = {
        id: randomUUID(),
        url: item.url,
        videoId: item.videoId || item.id || null,
        title: item.title || item.url,
        mode,
        presetId: preset.id,
        presetName: preset.name,
        _preset: structuredClone(preset),
        groupId: group?.id || null,
        groupTitle: group?.title || null,
        groupSize: group?.size || null,
        trackNumber: group ? item.trackNumber ?? i + 1 : null,
        status: 'queued',
        phase: 'Na fila',
        progress: 0,
        error: null,
        issues: [],
        output: null,
        createdAt: new Date().toISOString(),
        finishedAt: null,
      };
      this.jobs.set(job.id, job);
      this.emitJob(job);
      return job;
    });
    this.schedule();
    return created.map((j) => this.publicJob(j));
  }

  cancel(id) {
    const job = this.jobs.get(id);
    if (!job || FINISHED.has(job.status)) return false;
    if (job._ctl) job._ctl.abort();
    else {
      job.status = 'canceled';
      job.phase = 'Cancelado';
      job.finishedAt = new Date().toISOString();
      this.emitJob(job);
    }
    return true;
  }

  cancelAll() {
    for (const job of this.jobs.values()) this.cancel(job.id);
  }

  retry(id) {
    const job = this.jobs.get(id);
    if (!job || !['error', 'canceled', 'warning'].includes(job.status)) return false;
    // Use the preset as it is now, if it still exists.
    const current = this.presets.get(job.presetId);
    if (current) {
      job._preset = current;
      job.presetName = current.name;
    }
    Object.assign(job, { status: 'queued', phase: 'Na fila', progress: 0, error: null, issues: [], output: null, finishedAt: null });
    this.emitJob(job);
    this.schedule();
    return true;
  }

  clearFinished() {
    const removed = [];
    for (const [id, job] of this.jobs) {
      if (FINISHED.has(job.status)) {
        this.jobs.delete(id);
        removed.push(id);
      }
    }
    if (removed.length) this.emit('removed', removed);
    return removed;
  }

  schedule() {
    const limit = this.settings.get().concurrency || 1;
    for (const job of this.jobs.values()) {
      if (this.downloading >= limit) break;
      if (job.status !== 'queued') continue;
      this.downloading++;
      job.status = 'running';
      let released = false;
      const releaseSlot = () => {
        if (released) return;
        released = true;
        this.downloading--;
        this.schedule();
      };
      this.runJob(job, releaseSlot).finally(releaseSlot);
    }
  }

  setPhase(job, phase, progress) {
    job.phase = phase;
    if (typeof progress === 'number') job.progress = progress;
    this.emitJob(job);
  }

  /** Safety pause: random time between two downloads of the same playlist, plus any 429 cooldown. */
  async waitBeforeDownload(job, signal) {
    const s = this.settings.get();
    const last = job.groupId ? this.lastDownloadEnd.get(job.groupId) : null;
    let wait = 0;
    if (last) {
      const min = s.pauseMinSec;
      const max = Math.max(s.pauseMaxSec, min);
      const target = (min + Math.random() * (max - min)) * 1000;
      wait = target - (Date.now() - last);
    }
    wait = Math.max(wait, this.cooldownUntil - Date.now());
    if (wait > 0) {
      this.setPhase(job, this.cooldownUntil > Date.now() ? 'Aguardando o YouTube liberar' : 'Pausa de segurança entre faixas');
      await sleep(Math.round(wait), signal);
    }
  }

  async runJob(job, releaseSlot) {
    const ctl = new AbortController();
    const { signal } = ctl;
    job._ctl = ctl;
    const log = new JobLog(this.logDir, job.id);
    job._log = log;
    const workDir = path.join(this.tmpDir, job.id);
    const preset = job._preset;
    log.add(`[downme] ${job.mode} ${job.url} preset=${job.presetId}`);

    try {
      log.add(`[downme] preset ${JSON.stringify(preset)}`);

      // ---- Stage 1: download (network) ----
      let dl;
      for (let attempt = 0; ; attempt++) {
        await this.waitBeforeDownload(job, signal);
        try {
          this.setPhase(job, 'Baixando', 0);
          dl = await this.ytdlp.download({
            url: job.url,
            preset,
            workDir,
            signal,
            onLog: (l) => log.add(l),
            onProgress: (p) => {
              job.progress = p * DL_SHARE;
              this.emitJob(job, { throttle: true });
            },
          });
          break;
        } catch (err) {
          if (!err.canceled && isRateLimit(err.stderr) && attempt < RATE_LIMIT_WAITS.length) {
            const secs = RATE_LIMIT_WAITS[attempt];
            log.add(`[downme] HTTP 429, nova tentativa em ${secs}s`);
            this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + secs * 1000);
            continue;
          }
          throw err;
        } finally {
          if (job.groupId) this.lastDownloadEnd.set(job.groupId, Date.now());
        }
      }
      // The next item can start downloading while this one converts.
      releaseSlot();

      // ---- Stage 2: convert + check (local) ----
      this.setPhase(job, 'Aguardando conversão', DL_SHARE);
      const releaseConverter = await this.converter.acquire(signal);
      try {
        await this.convert(job, dl, preset, workDir, signal, log);
      } finally {
        releaseConverter();
      }
    } catch (err) {
      if (err.canceled || signal.aborted) {
        job.status = 'canceled';
        job.phase = 'Cancelado';
        log.add('[downme] cancelado');
      } else {
        const detail = `${err.stderr || ''}\n${err.message || ''}`;
        job.error = translateError(detail);
        job.status = 'error';
        job.phase = 'Erro';
        log.add(`[downme] erro: ${err.message}\n${err.stderr || ''}`);
      }
    } finally {
      job._ctl = null;
      job.finishedAt = new Date().toISOString();
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
      log.save();
      this.emitJob(job);
      if (job.status === 'done' || job.status === 'warning') this.emit('finished', this.publicJob(job), structuredClone(preset));
    }
  }

  async convert(job, dl, preset, workDir, signal, log) {
    const s = this.settings.get();
    const info = dl.info || {};
    const tags = extractTags({ ...info, title: info.title || job.title, id: info.id || job.videoId });
    if (job.groupTitle) {
      tags.album = job.groupTitle;
      tags.track = job.trackNumber ? String(job.trackNumber) : undefined;
    }
    job.title = tags.artist ? `${tags.artist} - ${tags.title}` : tags.title;
    log.add(`[downme] tags ${JSON.stringify(tags)}`);

    let outDir = s.outputDir;
    if (job.groupTitle && s.folderPerPlaylist) {
      outDir = path.join(outDir, sanitizeFilename(job.groupTitle, { keepAccents: !!preset.filename.keepAccents, fallback: 'Playlist' }));
    }
    await fs.mkdir(outDir, { recursive: true });

    const base = buildBaseName(
      {
        artist: tags.artist,
        title: tags.title,
        trackNumber: s.trackNumberPrefix ? job.trackNumber : null,
        trackPad: Math.max(2, String(job.groupSize || 0).length),
      },
      preset.filename,
      `${preset.kind}-${job.videoId || job.id.slice(0, 8)}`,
    );

    const onFfProgress = (p) => {
      job.progress = DL_SHARE + p * CONVERT_SHARE;
      this.emitJob(job, { throttle: true });
    };
    const ffLog = (l) => log.add(l);
    let tmpOut;
    let issues;

    if (preset.kind === 'audio') {
      const srcProbe = await probe(this.bins, dl.file, { signal });
      const srcAudio = pickStreams(srcProbe).audio || {};
      const source = { codec: srcAudio.codec_name, sampleRate: Number(srcAudio.sample_rate) || null };
      const duration = info.duration || Number(srcProbe.format?.duration) || 0;
      const format = preset.audio.format || 'mp3';
      tmpOut = path.join(workDir, `out${AUDIO_EXT[format]}`);
      if (preset.cover?.embed && !dl.cover) log.add('[downme] capa não disponível, salvando sem capa');
      const args = buildAudioArgs({ input: dl.file, cover: dl.cover, output: tmpOut, preset, tags, source });
      log.add(`[ffmpeg] args ${JSON.stringify(args)}`);
      this.setPhase(job, canCopyOpus(preset, source) ? 'Finalizando' : 'Convertendo', DL_SHARE);
      await runFfmpeg(this.bins, args, { signal, durationSec: duration, onProgress: onFfProgress, onLog: ffLog });

      this.setPhase(job, 'Conferindo o arquivo', DL_SHARE + CONVERT_SHARE);
      const outProbe = await probe(this.bins, tmpOut, { signal });
      issues = await verifyAudio(tmpOut, outProbe, preset);
    } else {
      const srcProbe = await probe(this.bins, dl.file, { signal });
      const plan = planVideo(srcProbe, preset);
      log.add(`[downme] plano de vídeo ${JSON.stringify(plan)}`);
      tmpOut = path.join(workDir, plan.container === 'mp4' ? 'out.mp4' : 'out.mkv');
      const args = buildVideoArgs({ input: dl.file, output: tmpOut, preset, plan, tags });
      log.add(`[ffmpeg] args ${JSON.stringify(args)}`);
      this.setPhase(job, plan.copyVideo && plan.copyAudio ? 'Finalizando' : 'Convertendo', DL_SHARE);
      const duration = info.duration || Number(srcProbe.format?.duration) || 0;
      await runFfmpeg(this.bins, args, { signal, durationSec: duration, onProgress: onFfProgress, onLog: ffLog });

      this.setPhase(job, 'Conferindo o arquivo', DL_SHARE + CONVERT_SHARE);
      const outProbe = await probe(this.bins, tmpOut, { signal });
      issues = verifyVideo(outProbe, preset, plan);
    }

    const output = uniquePath(outDir, base, path.extname(tmpOut), this.reserved);
    try {
      await moveFile(tmpOut, output);
    } finally {
      this.reserved.delete(output.toLowerCase());
    }

    job.output = output;
    job.issues = issues;
    job.status = issues.length ? 'warning' : 'done';
    job.phase = issues.length ? 'Atenção' : 'Pronto';
    job.progress = 1;
    log.add(`[downme] salvo em ${output}${issues.length ? ` | atenção: ${issues.join(' ')}` : ''}`);
  }

  logText(id) {
    const job = this.jobs.get(id);
    return job?._log ? job._log.text() : null;
  }
}
