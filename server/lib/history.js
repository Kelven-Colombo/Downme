// Download history: every finished download (ok or "atenção"), saved on disk so it survives restarts.
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { readJson, writeJson } from './jsonStore.js';

const MAX_ENTRIES = 5000;

export class History extends EventEmitter {
  constructor(dataDir) {
    super();
    this.file = path.join(dataDir, 'history.json');
    const data = readJson(this.file, []);
    this.entries = Array.isArray(data) ? data.filter((e) => e && e.id && e.url) : [];
    this.saveTimer = null;
  }

  /** Writes at most once per second, so a 200-track playlist doesn't rewrite the file 200 times. */
  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, 1000);
  }

  flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      writeJson(this.file, this.entries);
    } catch {
      // History must never break a download.
    }
  }

  changed() {
    this.scheduleSave();
    this.emit('changed');
  }

  /** job: a finished queue job (public fields) plus its preset snapshot. */
  add(job, preset) {
    const entry = {
      id: job.id,
      finishedAt: job.finishedAt || new Date().toISOString(),
      title: job.title,
      url: job.url,
      videoId: job.videoId,
      mode: job.mode,
      presetId: job.presetId,
      presetName: job.presetName,
      preset,
      output: job.output,
      status: job.status,
      issues: job.issues || [],
      groupId: job.groupId,
      groupTitle: job.groupTitle,
      groupSize: job.groupSize,
      trackNumber: job.trackNumber,
    };
    // A retried job replaces its previous entry.
    this.entries = this.entries.filter((e) => e.id !== entry.id);
    this.entries.unshift(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.length = MAX_ENTRIES;
    this.changed();
    return entry;
  }

  /** Newest first, without the preset snapshot, plus whether the file is still on disk. */
  list() {
    return this.entries.map(({ preset, ...e }) => ({ ...e, exists: !!e.output && fs.existsSync(e.output) }));
  }

  get(id) {
    return this.entries.find((e) => e.id === id) || null;
  }

  remove(ids) {
    const set = new Set(ids);
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => !set.has(e.id));
    if (this.entries.length !== before) this.changed();
    return before - this.entries.length;
  }

  clear() {
    const n = this.entries.length;
    this.entries = [];
    this.changed();
    return n;
  }
}
