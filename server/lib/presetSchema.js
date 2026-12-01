// Allowed values for presets and the validation of user presets. The UI reads OPTIONS from the API,
// so the choices live in one place.

export const OPTIONS = {
  audioFormats: ['mp3', 'm4a', 'flac', 'wav', 'opus'],
  mp3Bitrates: [96, 128, 160, 192, 224, 256, 320],
  aacBitrates: [96, 128, 160, 192, 256, 320],
  opusBitrates: [96, 128, 160, 192, 256],
  vbrQualities: [0, 1, 2, 3, 4, 5, 6],
  sampleRates: [null, 44100, 48000],
  channels: [2, 1],
  coverSizes: [300, 500, null],
  templates: ['{artist} - {title}', '{title} - {artist}', '{title}'],
  videoHeights: [360, 480, 720, 1080, 1440, 2160, null],
  videoFps: [30, 60, null],
  videoQualities: [18, 21, 25],
};

// Formats that can carry an embedded cover.
export const COVER_FORMATS = new Set(['mp3', 'm4a', 'flac']);
export const AUDIO_EXT = { mp3: '.mp3', m4a: '.m4a', flac: '.flac', wav: '.wav', opus: '.opus' };

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
const text = (value, max, fallback) => {
  const s = typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : '';
  return s || fallback;
};

/** Lowest H.264 level that fits the resolution/fps, so old players accept the file. */
export function h264Level(maxHeight, maxFps) {
  const h = maxHeight || 2160;
  const fps = maxFps || 60;
  if (h <= 720) return '4.0';
  if (h <= 1080) return fps <= 30 ? '4.0' : '4.2';
  if (h <= 1440) return '5.1';
  return '5.2';
}

function normalizeAudio(input) {
  const a = input.audio || {};
  const format = pick(a.format, OPTIONS.audioFormats, 'mp3');
  const audio = { format, channels: pick(Number(a.channels), OPTIONS.channels, 2), normalize: bool(a.normalize, false) };

  if (format === 'mp3') {
    audio.mode = a.mode === 'vbr' ? 'vbr' : 'cbr';
    audio.bitrateKbps = pick(Number(a.bitrateKbps), OPTIONS.mp3Bitrates, 192);
    audio.vbrQuality = pick(Number(a.vbrQuality), OPTIONS.vbrQualities, 2);
    audio.id3Version = a.id3Version === 4 ? 4 : 3;
    audio.id3v1 = bool(a.id3v1, true);
  } else if (format === 'm4a') {
    audio.bitrateKbps = pick(Number(a.bitrateKbps), OPTIONS.aacBitrates, 192);
  } else if (format === 'opus') {
    audio.bitrateKbps = pick(Number(a.bitrateKbps), OPTIONS.opusBitrates, 160);
  }
  // Opus always runs at 48 kHz; everything else may force a rate or keep the original.
  audio.sampleRate = format === 'opus' ? null : pick(a.sampleRate === null ? null : Number(a.sampleRate), OPTIONS.sampleRates, 44100);

  const c = input.cover || {};
  const cover = COVER_FORMATS.has(format)
    ? { embed: bool(c.embed, false), size: pick(c.size === null ? null : Number(c.size), OPTIONS.coverSizes, 300) }
    : { embed: false, size: null, unsupported: true };
  return { audio, cover };
}

function normalizeVideo(input) {
  const v = input.video || {};
  const a = input.audio || {};
  const reencode = bool(v.reencode, true);
  const maxHeight = pick(v.maxHeight === null ? null : Number(v.maxHeight), OPTIONS.videoHeights, 720);
  const maxFps = pick(v.maxFps === null ? null : Number(v.maxFps), OPTIONS.videoFps, 30);

  if (!reencode) {
    return {
      video: { container: 'auto', codec: 'copy', reencode: false, maxHeight, maxFps },
      audio: { codec: 'copy' },
    };
  }
  const compatProfile = bool(v.compatProfile, true);
  return {
    video: {
      container: v.container === 'mkv' ? 'mkv' : 'mp4',
      codec: 'h264',
      reencode: true,
      compatProfile,
      profile: compatProfile ? 'high' : null,
      level: compatProfile ? h264Level(maxHeight, maxFps) : null,
      pixFmt: 'yuv420p',
      maxHeight,
      maxFps,
      crf: pick(Number(v.crf), OPTIONS.videoQualities, 21),
      x264Preset: 'veryfast',
    },
    audio: {
      codec: 'aac',
      bitrateKbps: pick(Number(a.bitrateKbps), OPTIONS.aacBitrates, 128),
      sampleRate: pick(a.sampleRate === null ? null : Number(a.sampleRate), OPTIONS.sampleRates, 44100),
      channels: 2,
    },
  };
}

/** Builds a clean user preset from untrusted input. Unknown or invalid values fall back to safe defaults. */
export function normalizeUserPreset(input, { id, order = 100 } = {}) {
  const kind = input?.kind === 'video' ? 'video' : 'audio';
  const f = input.filename || {};
  const base = {
    id,
    kind,
    name: text(input.name, 40, 'Meu preset'),
    description: text(input.description, 200, ''),
    factory: false,
    isDefault: false,
    order,
    filename: {
      template: pick(f.template, OPTIONS.templates, '{artist} - {title}'),
      keepAccents: bool(f.keepAccents, false),
      maxLength: 80,
    },
  };
  return kind === 'audio' ? { ...base, ...normalizeAudio(input) } : { ...base, ...normalizeVideo(input) };
}
