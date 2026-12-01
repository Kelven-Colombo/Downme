// Converts a generated sample with each audio preset and checks the result with ffprobe.
// Skipped when ffmpeg/ffprobe are not in bin/ (run `npm run fetch-bins` first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../server/lib/proc.js';
import { buildAudioArgs } from '../server/lib/ffmpegArgs.js';
import { probe } from '../server/lib/ffmpeg.js';
import { verifyAudio, readMp3Header } from '../server/lib/verify.js';
import { loadFactoryPresets } from '../server/lib/presets.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = process.platform === 'win32' ? '.exe' : '';
const bins = { ffmpeg: path.join(root, 'bin', `ffmpeg${exe}`), ffprobe: path.join(root, 'bin', `ffprobe${exe}`), binDir: path.join(root, 'bin') };
const available = fs.existsSync(bins.ffmpeg) && fs.existsSync(bins.ffprobe);

const presets = loadFactoryPresets().filter((p) => p.kind === 'audio');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'downme-test-'));
const source = path.join(tmp, 'source.webm');
const cover = path.join(tmp, 'cover.jpg');

test('audio presets end-to-end', { skip: !available && 'ffmpeg não encontrado em bin/' }, async (t) => {
  // YouTube-like source: Opus 48 kHz stereo, plus a 16:9 thumbnail.
  await run(bins.ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6:sample_rate=48000', '-ac', '2', '-c:a', 'libopus', '-b:a', '128k', source]);
  await run(bins.ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:duration=1', '-frames:v', '1', cover]);

  for (const preset of presets) {
    for (const embed of [false, true]) {
      await t.test(`${preset.id} capa=${embed}`, async () => {
        const p = structuredClone(preset);
        p.cover.embed = embed;
        const out = path.join(tmp, `${p.id}-${embed}.mp3`);
        await run(bins.ffmpeg, buildAudioArgs({ input: source, cover, output: out, preset: p, tags: { artist: 'Artista', title: 'Canção' } }));

        const info = await probe(bins, out);
        const issues = await verifyAudio(out, info, p);
        assert.deepEqual(issues, []);

        const audio = info.streams.find((s) => s.codec_type === 'audio');
        assert.equal(audio.codec_name, 'mp3');
        assert.equal(Number(audio.bit_rate), p.audio.bitrateKbps * 1000);
        if (p.audio.sampleRate) assert.equal(Number(audio.sample_rate), p.audio.sampleRate);
        assert.equal(audio.channels, 2);

        const pic = info.streams.find((s) => s.codec_type === 'video');
        assert.equal(!!pic, embed, 'capa presente só quando ligada');
        if (pic && p.cover.size) assert.equal(pic.width, p.cover.size);

        const head = readMp3Header(fs.readFileSync(out));
        assert.equal(head.id3Version, p.audio.id3Version);
        assert.equal(head.vbrTag, 'Info', 'CBR');
        assert.equal(info.format.tags?.title, 'Canção');
        assert.equal(info.format.tags?.artist, 'Artista');
      });
    }
  }
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
