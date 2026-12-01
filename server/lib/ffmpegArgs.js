// Builds ffmpeg argument arrays from a preset. Pure functions, unit tested.
import { COVER_FORMATS } from './presetSchema.js';

export const COMMON_ARGS = ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', '-loglevel', 'error'];

function metadataArgs(tags) {
  const out = [];
  if (tags?.title) out.push('-metadata', `title=${tags.title}`);
  if (tags?.artist) out.push('-metadata', `artist=${tags.artist}`);
  if (tags?.album) out.push('-metadata', `album=${tags.album}`);
  if (tags?.track) out.push('-metadata', `track=${tags.track}`);
  return out;
}

// Loudness normalization tuned for music players (similar to streaming services).
export const LOUDNORM = 'loudnorm=I=-14:TP=-1:LRA=11';

/** True when an Opus preset can keep YouTube's Opus stream untouched. */
export function canCopyOpus(preset, source = {}) {
  return preset.audio.format === 'opus' && source.codec === 'opus' && !preset.audio.normalize;
}

/**
 * Audio conversion. MP3 CBR uses libmp3lame with -b:a (constant bitrate); VBR uses -q:a.
 * cover: path to a JPEG/PNG or null. Only embedded when preset.cover.embed is on and the format supports it.
 * source: { codec, sampleRate } from ffprobe of the downloaded file (optional).
 */
export function buildAudioArgs({ input, cover, output, preset, tags, source = {} }) {
  const a = preset.audio;
  const format = a.format || 'mp3';
  const withCover = !!(COVER_FORMATS.has(format) && preset.cover?.embed && cover);
  const copy = canCopyOpus(preset, source);
  const args = [...COMMON_ARGS, '-i', input];
  if (withCover) args.push('-i', cover);

  args.push('-map', '0:a:0');
  if (withCover) args.push('-map', '1:v:0');

  // Drop whatever tags came from YouTube; we write our own clean set.
  args.push('-map_metadata', '-1', '-map_chapters', '-1');

  if (copy) {
    args.push('-c:a', 'copy');
  } else {
    if (a.normalize) args.push('-af', LOUDNORM);
    if (format === 'mp3') {
      args.push('-c:a', 'libmp3lame');
      if (a.mode === 'vbr') args.push('-q:a', String(a.vbrQuality ?? 2));
      else args.push('-b:a', `${a.bitrateKbps}k`);
    } else if (format === 'm4a') {
      args.push('-c:a', 'aac', '-b:a', `${a.bitrateKbps || 192}k`);
    } else if (format === 'flac') {
      args.push('-c:a', 'flac', '-sample_fmt', 's16');
    } else if (format === 'wav') {
      args.push('-c:a', 'pcm_s16le');
    } else if (format === 'opus') {
      args.push('-c:a', 'libopus', '-b:a', `${a.bitrateKbps || 160}k`);
    }
    // loudnorm upsamples internally, so always pin a rate when normalizing.
    let rate = a.sampleRate || (a.normalize ? source.sampleRate || 48000 : null);
    if (format === 'opus') rate = 48000;
    if (rate) args.push('-ar', String(rate));
    if (a.channels) args.push('-ac', String(a.channels));
  }

  if (withCover) {
    const size = preset.cover.size;
    // Square crop from the center so 16:9 YouTube thumbnails don't get squashed.
    const filters = ['crop=min(iw\\,ih):min(iw\\,ih)'];
    if (size) filters.push(`scale=${size}:${size}`);
    args.push('-filter:v', filters.join(','), '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p');
    args.push('-disposition:v:0', 'attached_pic');
    args.push('-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)');
  } else {
    args.push('-vn');
  }

  if (format === 'mp3') {
    args.push('-id3v2_version', String(a.id3Version || 3));
    if (a.id3v1) args.push('-write_id3v1', '1');
  }
  args.push(...metadataArgs(tags));
  const muxer = { mp3: ['-f', 'mp3'], m4a: ['-movflags', '+faststart', '-f', 'mp4'], flac: ['-f', 'flac'], wav: ['-f', 'wav'], opus: ['-f', 'opus'] };
  args.push(...muxer[format], output);
  return args;
}

const H264_PROFILES_OK = new Set(['baseline', 'constrained baseline', 'main', 'high']);

function parseFps(rate) {
  if (!rate || rate === '0/0') return null;
  const [n, d] = String(rate).split('/').map(Number);
  if (!d) return n || null;
  return n / d;
}

export function pickStreams(probe) {
  const streams = probe?.streams || [];
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic) || null;
  const audio = streams.find((s) => s.codec_type === 'audio') || null;
  return { video, audio };
}

/**
 * Decides what to copy and what to re-encode for a video preset, based on ffprobe of the
 * downloaded file. Copying (remux) is faster and lossless, so it wins when the stream already fits.
 */
export function planVideo(probe, preset) {
  const v = preset.video;
  const a = preset.audio;
  const { video, audio } = pickStreams(probe);
  const fps = video ? parseFps(video.avg_frame_rate) || parseFps(video.r_frame_rate) : null;
  const height = video?.height || null;

  if (!v.reencode) {
    const mp4Video = ['h264', 'hevc', 'av1'].includes(video?.codec_name);
    const mp4Audio = !audio || ['aac', 'mp3'].includes(audio.codec_name);
    return {
      copyVideo: true,
      copyAudio: true,
      container: v.container === 'auto' ? (mp4Video && mp4Audio ? 'mp4' : 'mkv') : v.container,
      scaleHeight: null,
      fps: null,
      hasAudio: !!audio,
    };
  }

  const reasons = [];
  if (video?.codec_name !== 'h264') reasons.push('codec');
  if (v.pixFmt && video?.pix_fmt !== v.pixFmt) reasons.push('pix_fmt');
  if (v.maxHeight && height > v.maxHeight) reasons.push('height');
  if (v.maxFps && fps && fps > v.maxFps + 0.5) reasons.push('fps');
  if (v.profile && !H264_PROFILES_OK.has(String(video?.profile || '').toLowerCase())) reasons.push('profile');
  if (v.level && Number(video?.level) > Number(v.level) * 10) reasons.push('level');

  const audioOk =
    !!audio &&
    audio.codec_name === 'aac' &&
    (!a.sampleRate || Number(audio.sample_rate) === a.sampleRate) &&
    (!a.channels || audio.channels <= a.channels) &&
    // A copy may be at most ~10% above the preset bitrate (YouTube's AAC is ~128 kbps).
    (!a.bitrateKbps || !Number(audio.bit_rate) || Number(audio.bit_rate) <= a.bitrateKbps * 1100);

  return {
    copyVideo: reasons.length === 0,
    copyAudio: audioOk,
    container: v.container,
    scaleHeight: v.maxHeight && height > v.maxHeight ? v.maxHeight : null,
    fps: v.maxFps && fps && fps > v.maxFps + 0.5 ? v.maxFps : null,
    hasAudio: !!audio,
    reasons,
  };
}

export function buildVideoArgs({ input, output, preset, plan, tags }) {
  const v = preset.video;
  const a = preset.audio;
  const args = [...COMMON_ARGS, '-i', input, '-map', '0:v:0'];
  if (plan.hasAudio) args.push('-map', '0:a:0');
  args.push('-map_metadata', '-1', '-map_chapters', '-1');

  if (plan.copyVideo) {
    args.push('-c:v', 'copy');
  } else {
    const filters = [];
    if (plan.scaleHeight) filters.push(`scale=-2:${plan.scaleHeight}`);
    if (plan.fps) filters.push(`fps=${plan.fps}`);
    if (filters.length) args.push('-vf', filters.join(','));
    args.push('-c:v', 'libx264', '-preset', v.x264Preset || 'veryfast', '-crf', String(v.crf ?? 21));
    if (v.profile) args.push('-profile:v', v.profile);
    if (v.level) args.push('-level:v', v.level);
    args.push('-pix_fmt', v.pixFmt || 'yuv420p');
  }

  if (plan.hasAudio) {
    if (plan.copyAudio) {
      args.push('-c:a', 'copy');
    } else {
      args.push('-c:a', 'aac', '-b:a', `${a.bitrateKbps || 128}k`);
      if (a.sampleRate) args.push('-ar', String(a.sampleRate));
      if (a.channels) args.push('-ac', String(a.channels));
    }
  }

  args.push(...metadataArgs(tags));
  if (plan.container === 'mp4') args.push('-movflags', '+faststart', '-f', 'mp4');
  else args.push('-f', 'matroska');
  args.push(output);
  return args;
}

/** yt-dlp format selector for a preset. */
export function formatSelector(preset) {
  if (preset.kind === 'audio') return preset.audio.format === 'opus' ? 'ba[acodec=opus]/ba/b' : 'ba/b';
  const v = preset.video;
  const fps = v.maxFps ? `[fps<=${v.maxFps}]` : '';
  if (!v.maxHeight) return fps ? `bv*${fps}+ba/bv*+ba/b` : 'bv*+ba/b';
  const h = v.maxHeight;
  // Keeping the original: best stream within the limits, any codec.
  if (!v.reencode) return [`bv*[height<=${h}]${fps}+ba`, `bv*[height<=${h}]+ba`, `b[height<=${h}]`, 'bv*+ba/b'].join('/');
  // Prefer H.264 + AAC so we can just remux; fall back to anything within the limits.
  return [
    `bv*[vcodec^=avc1][height<=${h}]${fps}+ba[acodec^=mp4a]`,
    `bv*[height<=${h}]${fps}+ba`,
    `bv*[height<=${h}]+ba`,
    `b[height<=${h}]`,
    'bv*+ba/b',
  ].join('/');
}
