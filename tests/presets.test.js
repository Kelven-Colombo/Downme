import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeUserPreset, h264Level } from '../server/lib/presetSchema.js';
import { PresetStore } from '../server/lib/presets.js';
import { buildAudioArgs, formatSelector, LOUDNORM } from '../server/lib/ffmpegArgs.js';
import { Limiter } from '../server/lib/limiter.js';

const valueAfter = (args, flag) => args[args.indexOf(flag) + 1];
const tags = { artist: 'A', title: 'T' };

test('invalid values fall back to safe defaults', () => {
  const p = normalizeUserPreset({
    kind: 'audio',
    name: '  <b>x</b>\u0007 ',
    audio: { format: 'exe', bitrateKbps: 9999, sampleRate: 12345, channels: 7, mode: 'weird' },
    filename: { template: '{evil}' },
  }, { id: 'user-1' });
  assert.equal(p.audio.format, 'mp3');
  assert.equal(p.audio.bitrateKbps, 192);
  assert.equal(p.audio.sampleRate, 44100);
  assert.equal(p.audio.channels, 2);
  assert.equal(p.audio.mode, 'cbr');
  assert.equal(p.filename.template, '{artist} - {title}');
  assert.equal(p.factory, false);
  assert.equal(p.name, '<b>x</b>');
});

test('opus and wav cannot carry a cover; opus has no sample rate', () => {
  const opus = normalizeUserPreset({ kind: 'audio', audio: { format: 'opus', sampleRate: 44100 }, cover: { embed: true } }, { id: 'x' });
  assert.equal(opus.cover.embed, false);
  assert.equal(opus.cover.unsupported, true);
  assert.equal(opus.audio.sampleRate, null);
  const wav = normalizeUserPreset({ kind: 'audio', audio: { format: 'wav' }, cover: { embed: true } }, { id: 'y' });
  assert.equal(wav.cover.embed, false);
  const flac = normalizeUserPreset({ kind: 'audio', audio: { format: 'flac' }, cover: { embed: true, size: null } }, { id: 'z' });
  assert.deepEqual(flac.cover, { embed: true, size: null });
});

test('video: keeping the original forces auto container; compat profile picks a level that fits', () => {
  const copy = normalizeUserPreset({ kind: 'video', video: { reencode: false, container: 'mp4', maxHeight: 1080 } }, { id: 'v' });
  assert.equal(copy.video.container, 'auto');
  assert.equal(copy.audio.codec, 'copy');
  const h = normalizeUserPreset({ kind: 'video', video: { reencode: true, maxHeight: 1080, maxFps: 60, compatProfile: true } }, { id: 'w' });
  assert.equal(h.video.level, '4.2');
  assert.equal(h.video.profile, 'high');
  assert.equal(h264Level(720, 60), '4.0');
  assert.equal(h264Level(1080, 30), '4.0');
  assert.equal(h264Level(null, null), '5.2');
});

test('store: create, duplicate, edit, delete; factory stays read-only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downme-presets-'));
  try {
    const store = new PresetStore(dir);
    const copy = store.duplicate('audio-compat');
    assert.equal(copy.name, 'Compatibilidade (cópia)');
    assert.equal(copy.factory, false);
    assert.equal(copy.audio.bitrateKbps, 192);

    const edited = store.update(copy.id, { ...copy, kind: 'video', audio: { ...copy.audio, mode: 'vbr', vbrQuality: 0 } });
    assert.equal(edited.kind, 'audio', 'kind never changes');
    assert.equal(edited.audio.mode, 'vbr');

    assert.equal(store.update('audio-compat', { name: 'x' }), null, 'factory cannot be edited');
    assert.equal(store.remove('audio-compat'), false, 'factory cannot be deleted');

    // Survives a restart.
    const again = new PresetStore(dir);
    assert.equal(again.get(copy.id).audio.vbrQuality, 0);
    assert.equal(again.list().length, 7);

    assert.equal(again.remove(copy.id), true);
    assert.equal(new PresetStore(dir).list().length, 6);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const audio = (over, cover = { embed: false, size: 300 }) => normalizeUserPreset({ kind: 'audio', audio: over, cover }, { id: 't' });

test('mp3 VBR uses -q:a, never -b:a', () => {
  const args = buildAudioArgs({ input: 'i', output: 'o', preset: audio({ format: 'mp3', mode: 'vbr', vbrQuality: 0 }), tags });
  assert.equal(valueAfter(args, '-q:a'), '0');
  assert.ok(!args.includes('-b:a'));
});

test('m4a / flac / wav / opus pick the right encoder and muxer', () => {
  const m4a = buildAudioArgs({ input: 'i', cover: 'c.jpg', output: 'o', preset: audio({ format: 'm4a', bitrateKbps: 256 }, { embed: true, size: 300 }), tags });
  assert.equal(valueAfter(m4a, '-c:a'), 'aac');
  assert.equal(valueAfter(m4a, '-b:a'), '256k');
  assert.equal(valueAfter(m4a, '-f'), 'mp4');
  assert.ok(m4a.includes('c.jpg'));
  assert.ok(!m4a.includes('-id3v2_version'));

  const flac = buildAudioArgs({ input: 'i', output: 'o', preset: audio({ format: 'flac' }), tags });
  assert.equal(valueAfter(flac, '-c:a'), 'flac');
  assert.equal(valueAfter(flac, '-f'), 'flac');

  const wav = buildAudioArgs({ input: 'i', cover: 'c.jpg', output: 'o', preset: audio({ format: 'wav' }, { embed: true }), tags });
  assert.equal(valueAfter(wav, '-c:a'), 'pcm_s16le');
  assert.ok(!wav.includes('c.jpg'), 'wav never gets a cover');

  const opusCopy = buildAudioArgs({ input: 'i', output: 'o', preset: audio({ format: 'opus' }), tags, source: { codec: 'opus' } });
  assert.equal(valueAfter(opusCopy, '-c:a'), 'copy');
  assert.equal(valueAfter(opusCopy, '-f'), 'opus');
  const opusEncode = buildAudioArgs({ input: 'i', output: 'o', preset: audio({ format: 'opus' }), tags, source: { codec: 'aac' } });
  assert.equal(valueAfter(opusEncode, '-c:a'), 'libopus');
  assert.equal(valueAfter(opusEncode, '-ar'), '48000');
  assert.equal(formatSelector(audio({ format: 'opus' })), 'ba[acodec=opus]/ba/b');
});

test('normalize adds loudnorm and pins the sample rate', () => {
  const keepRate = buildAudioArgs({ input: 'i', output: 'o', preset: audio({ format: 'mp3', normalize: true, sampleRate: null }), tags, source: { sampleRate: 48000 } });
  assert.equal(valueAfter(keepRate, '-af'), LOUDNORM);
  assert.equal(valueAfter(keepRate, '-ar'), '48000');
  const opus = buildAudioArgs({ input: 'i', output: 'o', preset: audio({ format: 'opus', normalize: true }), tags, source: { codec: 'opus' } });
  assert.equal(valueAfter(opus, '-c:a'), 'libopus', 'normalizing means re-encoding');
});

test('limiter lets at most N run and honors cancel', async () => {
  const lim = new Limiter(2);
  const r1 = await lim.acquire();
  const r2 = await lim.acquire();
  let third = false;
  const p3 = lim.acquire().then((r) => {
    third = true;
    return r;
  });
  const ctl = new AbortController();
  const p4 = lim.acquire(ctl.signal);
  ctl.abort();
  await assert.rejects(p4, /Cancelado/);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(third, false);
  r1();
  const r3 = await p3;
  assert.equal(third, true);
  r2();
  r3();
  assert.equal(lim.active, 0);
});
