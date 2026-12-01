// Converts a generated sample with the extra formats (user presets) and checks each with ffprobe.
// Skipped when ffmpeg/ffprobe are not in bin/ (run `npm run fetch-bins` first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../server/lib/proc.js';
import { buildAudioArgs } from '../server/lib/ffmpegArgs.js';
import { normalizeUserPreset, AUDIO_EXT } from '../server/lib/presetSchema.js';
import { probe } from '../server/lib/ffmpeg.js';
import { verifyAudio, readMp3Header } from '../server/lib/verify.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = process.platform === 'win32' ? '.exe' : '';
const bins = { ffmpeg: path.join(root, 'bin', `ffmpeg${exe}`), ffprobe: path.join(root, 'bin', `ffprobe${exe}`), binDir: path.join(root, 'bin') };
const available = fs.existsSync(bins.ffmpeg) && fs.existsSync(bins.ffprobe);

const CASES = [
  { name: 'MP3 VBR V0', audio: { format: 'mp3', mode: 'vbr', vbrQuality: 0 } },
  { name: 'MP3 normalizado, 48 kHz', audio: { format: 'mp3', bitrateKbps: 192, sampleRate: 48000, normalize: true } },
  { name: 'MP3 mono 128k', audio: { format: 'mp3', bitrateKbps: 128, channels: 1 } },
  { name: 'M4A 256k com capa', audio: { format: 'm4a', bitrateKbps: 256 }, cover: { embed: true, size: 300 } },
  { name: 'FLAC com capa original', audio: { format: 'flac', sampleRate: null }, cover: { embed: true, size: null } },
  { name: 'WAV 44.1k', audio: { format: 'wav' } },
  { name: 'Opus original sem reconverter', audio: { format: 'opus' } },
];

test('extra audio formats end-to-end', { skip: !available && 'ffmpeg não encontrado em bin/' }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'downme-fmt-'));
  try {
    const source = path.join(tmp, 'source.webm');
    const cover = path.join(tmp, 'cover.jpg');
    await run(bins.ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6:sample_rate=48000', '-ac', '2', '-c:a', 'libopus', '-b:a', '128k', source]);
    await run(bins.ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:duration=1', '-frames:v', '1', cover]);

    for (const c of CASES) {
      await t.test(c.name, async () => {
        const preset = normalizeUserPreset({ kind: 'audio', audio: c.audio, cover: c.cover || { embed: false } }, { id: 't' });
        const out = path.join(tmp, `${c.name.replace(/\W+/g, '_')}${AUDIO_EXT[preset.audio.format]}`);
        const args = buildAudioArgs({ input: source, cover, output: out, preset, tags: { artist: 'Artista', title: 'Canção' }, source: { codec: 'opus', sampleRate: 48000 } });
        await run(bins.ffmpeg, args);

        const info = await probe(bins, out);
        assert.deepEqual(await verifyAudio(out, info, preset), []);
        const pic = info.streams.find((s) => s.codec_type === 'video');
        assert.equal(!!pic, !!preset.cover.embed, 'capa só quando ligada');
        if (pic && preset.cover.size) assert.equal(pic.width, preset.cover.size);
        if (preset.audio.format === 'mp3' && preset.audio.mode === 'vbr') {
          assert.equal(readMp3Header(fs.readFileSync(out)).vbrTag, 'Xing');
        }
        const title = info.format.tags?.title ?? info.format.tags?.TITLE ?? info.streams[0].tags?.title ?? info.streams[0].tags?.TITLE;
        assert.equal(title, 'Canção');
      });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
