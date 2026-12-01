// Checks a finished file against its preset. Problems become "atenção" items in the queue.
import fs from 'node:fs/promises';
import { pickStreams } from './ffmpegArgs.js';

const EXPECTED_CODEC = { mp3: 'mp3', m4a: 'aac', flac: 'flac', wav: 'pcm_s16le', opus: 'opus' };
const FORMAT_LABEL = { mp3: 'MP3', m4a: 'AAC', flac: 'FLAC', wav: 'WAV', opus: 'Opus' };

/** Reads the ID3 version and the LAME/Xing header to tell CBR ("Info") from VBR ("Xing"). */
export function readMp3Header(buf) {
  let offset = 0;
  let id3Version = null;
  if (buf.length >= 10 && buf.toString('latin1', 0, 3) === 'ID3') {
    id3Version = buf[3];
    const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    const footer = (buf[5] & 0x10) ? 10 : 0;
    offset = 10 + size + footer;
  }
  // Find the first MPEG frame sync.
  let frame = -1;
  for (let i = offset; i < buf.length - 1; i++) {
    if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) {
      frame = i;
      break;
    }
  }
  let vbrTag = null;
  if (frame >= 0) {
    const area = buf.toString('latin1', frame, Math.min(frame + 200, buf.length));
    if (area.includes('Xing')) vbrTag = 'Xing';
    else if (area.includes('Info')) vbrTag = 'Info';
    else if (area.includes('VBRI')) vbrTag = 'VBRI';
  }
  return { id3Version, frameOffset: frame, vbrTag };
}

async function readHead(file, bytes) {
  const fh = await fs.open(file, 'r');
  try {
    const stat = await fh.stat();
    // The cover sits inside the ID3 tag, so read past it.
    const len = Math.min(stat.size, bytes);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, 0);
    return buf;
  } finally {
    await fh.close();
  }
}

export async function verifyAudio(file, probe, preset) {
  const a = preset.audio;
  const format = a.format || 'mp3';
  const issues = [];
  const { audio } = pickStreams(probe);
  const cover = (probe.streams || []).find((s) => s.codec_type === 'video');

  if (!audio) return ['O arquivo não tem áudio.'];
  if (audio.codec_name !== EXPECTED_CODEC[format]) issues.push(`Codec ${audio.codec_name}, esperado ${FORMAT_LABEL[format]}.`);

  if (format === 'mp3' && a.mode !== 'vbr') {
    const br = Number(audio.bit_rate);
    if (br && Math.abs(br - a.bitrateKbps * 1000) > 2000) {
      issues.push(`Bitrate ${Math.round(br / 1000)} kbps, esperado ${a.bitrateKbps} kbps.`);
    }
  }
  if (a.sampleRate && Number(audio.sample_rate) !== a.sampleRate) {
    issues.push(`Sample rate ${audio.sample_rate} Hz, esperado ${a.sampleRate} Hz.`);
  }
  if (a.channels && audio.channels !== a.channels) issues.push(`${audio.channels} canais, esperado ${a.channels}.`);

  if (!preset.cover?.embed && cover) issues.push('O arquivo tem capa, mas o preset pede sem capa.');

  if (format === 'mp3') {
    const head = await readHead(file, 4 * 1024 * 1024);
    const h = readMp3Header(head);
    if (h.id3Version !== (a.id3Version || 3)) {
      issues.push(`Tag ID3v2.${h.id3Version ?? '?'}, esperado ID3v2.${a.id3Version || 3}.`);
    }
    if (a.mode !== 'vbr' && h.vbrTag && h.vbrTag !== 'Info') issues.push('O arquivo saiu com bitrate variável (VBR).');
  }
  return issues;
}

export function verifyVideo(probe, preset, plan) {
  const v = preset.video;
  const a = preset.audio;
  const issues = [];
  const { video, audio } = pickStreams(probe);
  if (!video) return ['O arquivo não tem vídeo.'];
  if (!plan?.hasAudio) issues.push('O vídeo veio sem áudio.');
  if (!v.reencode) return issues;

  if (video.codec_name !== 'h264') issues.push(`Vídeo ${video.codec_name}, esperado H.264.`);
  if (v.pixFmt && video.pix_fmt !== v.pixFmt) issues.push(`Formato de cor ${video.pix_fmt}, esperado ${v.pixFmt}.`);
  if (v.maxHeight && video.height > v.maxHeight) issues.push(`Resolução ${video.height}p acima de ${v.maxHeight}p.`);
  if (audio && audio.codec_name !== 'aac') issues.push(`Áudio ${audio.codec_name}, esperado AAC.`);
  if (audio && a.sampleRate && Number(audio.sample_rate) !== a.sampleRate) {
    issues.push(`Áudio em ${audio.sample_rate} Hz, esperado ${a.sampleRate} Hz.`);
  }
  return issues;
}
