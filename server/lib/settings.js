import os from 'node:os';
import path from 'node:path';
import { readJson, writeJson } from './jsonStore.js';

export const BROWSERS = ['', 'firefox', 'chrome', 'edge', 'brave', 'opera', 'vivaldi'];

export function defaultSettings() {
  return {
    outputDir: path.join(os.homedir(), 'Downloads', 'Downme'),
    defaultMode: 'audio',
    defaultAudioPreset: 'audio-compat',
    defaultVideoPreset: 'video-compat',
    cookiesBrowser: '',
    concurrency: 1,
    pauseMinSec: 3,
    pauseMaxSec: 8,
    autoUpdateYtdlp: true,
    trackNumberPrefix: false,
    folderPerPlaylist: false,
    mixLimit: 25,
  };
}

const clampInt = (v, min, max, def) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

export class Settings {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'settings.json');
    this.data = { ...defaultSettings(), ...readJson(this.file, {}) };
  }

  get() {
    return { ...this.data };
  }

  /** Accepts only known keys with valid values; ignores the rest. */
  update(patch = {}) {
    const d = { ...this.data };
    if (typeof patch.outputDir === 'string' && path.isAbsolute(patch.outputDir.trim())) d.outputDir = patch.outputDir.trim();
    if (['audio', 'video'].includes(patch.defaultMode)) d.defaultMode = patch.defaultMode;
    if (typeof patch.defaultAudioPreset === 'string') d.defaultAudioPreset = patch.defaultAudioPreset;
    if (typeof patch.defaultVideoPreset === 'string') d.defaultVideoPreset = patch.defaultVideoPreset;
    if (BROWSERS.includes(patch.cookiesBrowser)) d.cookiesBrowser = patch.cookiesBrowser;
    if ('concurrency' in patch) d.concurrency = clampInt(patch.concurrency, 1, 3, d.concurrency);
    if ('pauseMinSec' in patch) d.pauseMinSec = clampInt(patch.pauseMinSec, 0, 120, d.pauseMinSec);
    if ('pauseMaxSec' in patch) d.pauseMaxSec = clampInt(patch.pauseMaxSec, 0, 300, d.pauseMaxSec);
    if (d.pauseMaxSec < d.pauseMinSec) d.pauseMaxSec = d.pauseMinSec;
    if (typeof patch.autoUpdateYtdlp === 'boolean') d.autoUpdateYtdlp = patch.autoUpdateYtdlp;
    if (typeof patch.trackNumberPrefix === 'boolean') d.trackNumberPrefix = patch.trackNumberPrefix;
    if (typeof patch.folderPerPlaylist === 'boolean') d.folderPerPlaylist = patch.folderPerPlaylist;
    if ('mixLimit' in patch) d.mixLimit = clampInt(patch.mixLimit, 1, 200, d.mixLimit);
    this.data = d;
    writeJson(this.file, d);
    return this.get();
  }
}
