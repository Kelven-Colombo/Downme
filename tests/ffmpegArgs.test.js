import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAudioArgs, buildVideoArgs, planVideo, formatSelector } from '../server/lib/ffmpegArgs.js';
import { loadFactoryPresets } from '../server/lib/presets.js';

const presets = Object.fromEntries(loadFactoryPresets().map((p) => [p.id, p]));
const tags = { artist: 'Artista', title: 'Música' };

const valueAfter = (args, flag) => args[args.indexOf(flag) + 1];

test('there are exactly 3 audio and 3 video factory presets, compat is default', () => {
  const list = Object.values(presets);
  assert.equal(list.filter((p) => p.kind === 'audio').length, 3);
  assert.equal(list.filter((p) => p.kind === 'video').length, 3);
  assert.equal(list.find((p) => p.kind === 'audio' && p.isDefault).id, 'audio-compat');
  assert.equal(list.find((p) => p.kind === 'video' && p.isDefault).id, 'video-compat');
});

test('audio compat: CBR 192k, 44.1kHz, stereo, ID3v2.3 + v1, no cover', () => {
  const args = buildAudioArgs({ input: 'in.webm', cover: 'cover.jpg', output: 'out.mp3', preset: presets['audio-compat'], tags });
  assert.equal(valueAfter(args, '-c:a'), 'libmp3lame');
  assert.equal(valueAfter(args, '-b:a'), '192k');
  assert.equal(valueAfter(args, '-ar'), '44100');
  assert.equal(valueAfter(args, '-ac'), '2');
  assert.equal(valueAfter(args, '-id3v2_version'), '3');
  assert.equal(valueAfter(args, '-write_id3v1'), '1');
  assert.ok(args.includes('-vn'));
  assert.ok(!args.includes('cover.jpg'), 'cover must not be an input when embed is off');
  assert.ok(!args.includes('-q:a') && !args.includes('-V'), 'no VBR flags');
  assert.ok(args.includes('title=Música') && args.includes('artist=Artista'));
  assert.equal(args.at(-1), 'out.mp3');
});

test('audio compat with cover turned on embeds a 300x300 cover', () => {
  const preset = structuredClone(presets['audio-compat']);
  preset.cover.embed = true;
  const args = buildAudioArgs({ input: 'in.webm', cover: 'cover.jpg', output: 'out.mp3', preset, tags });
  assert.ok(args.includes('cover.jpg'));
  assert.match(valueAfter(args, '-filter:v'), /scale=300:300/);
  assert.equal(valueAfter(args, '-disposition:v:0'), 'attached_pic');
  assert.ok(!args.includes('-vn'));
});

test('audio balanced: 256k with 300x300 cover; max: 320k, original rate, original cover, ID3v2.4', () => {
  const bal = buildAudioArgs({ input: 'i', cover: 'c.jpg', output: 'o', preset: presets['audio-balanced'], tags });
  assert.equal(valueAfter(bal, '-b:a'), '256k');
  assert.match(valueAfter(bal, '-filter:v'), /scale=300:300/);

  const max = buildAudioArgs({ input: 'i', cover: 'c.jpg', output: 'o', preset: presets['audio-max'], tags });
  assert.equal(valueAfter(max, '-b:a'), '320k');
  assert.ok(!max.includes('-ar'), 'keeps original sample rate');
  assert.doesNotMatch(valueAfter(max, '-filter:v'), /scale=/);
  assert.equal(valueAfter(max, '-id3v2_version'), '4');
});

test('cover on but no thumbnail downloaded: falls back to no cover', () => {
  const args = buildAudioArgs({ input: 'i', cover: null, output: 'o', preset: presets['audio-balanced'], tags });
  assert.ok(args.includes('-vn'));
});

const probeOf = (v, a) => ({ streams: [{ codec_type: 'video', ...v }, ...(a ? [{ codec_type: 'audio', ...a }] : [])] });
const h264_720 = { codec_name: 'h264', pix_fmt: 'yuv420p', height: 720, width: 1280, avg_frame_rate: '30/1', profile: 'High', level: 31 };
const aac = { codec_name: 'aac', sample_rate: '44100', channels: 2 };

test('video compat: H.264/AAC within limits is only remuxed', () => {
  const plan = planVideo(probeOf(h264_720, aac), presets['video-compat']);
  assert.equal(plan.copyVideo, true);
  assert.equal(plan.copyAudio, true);
  const args = buildVideoArgs({ input: 'i.mkv', output: 'o.mp4', preset: presets['video-compat'], plan, tags });
  assert.equal(valueAfter(args, '-c:v'), 'copy');
  assert.equal(valueAfter(args, '-c:a'), 'copy');
  assert.equal(valueAfter(args, '-movflags'), '+faststart');
});

test('video compat: VP9 1080p60 + Opus is re-encoded to 720p30 H.264 high 4.0 + AAC 128k 44.1k', () => {
  const plan = planVideo(
    probeOf({ codec_name: 'vp9', pix_fmt: 'yuv420p', height: 1080, avg_frame_rate: '60/1' }, { codec_name: 'opus', sample_rate: '48000', channels: 2 }),
    presets['video-compat'],
  );
  assert.equal(plan.copyVideo, false);
  assert.equal(plan.copyAudio, false);
  const args = buildVideoArgs({ input: 'i', output: 'o.mp4', preset: presets['video-compat'], plan, tags });
  assert.equal(valueAfter(args, '-vf'), 'scale=-2:720,fps=30');
  assert.equal(valueAfter(args, '-c:v'), 'libx264');
  assert.equal(valueAfter(args, '-profile:v'), 'high');
  assert.equal(valueAfter(args, '-level:v'), '4.0');
  assert.equal(valueAfter(args, '-pix_fmt'), 'yuv420p');
  assert.equal(valueAfter(args, '-c:a'), 'aac');
  assert.equal(valueAfter(args, '-b:a'), '128k');
  assert.equal(valueAfter(args, '-ar'), '44100');
});

test('video compat: 48 kHz AAC gets the audio re-encoded but video copied', () => {
  const plan = planVideo(probeOf(h264_720, { ...aac, sample_rate: '48000' }), presets['video-compat']);
  assert.equal(plan.copyVideo, true);
  assert.equal(plan.copyAudio, false);
});

test('video: AAC above the preset bitrate is re-encoded, at the bitrate it is copied', () => {
  const small = structuredClone(presets['video-compat']);
  small.audio.bitrateKbps = 96;
  assert.equal(planVideo(probeOf(h264_720, { ...aac, bit_rate: '128000' }), small).copyAudio, false);
  assert.equal(planVideo(probeOf(h264_720, { ...aac, bit_rate: '129500' }), presets['video-compat']).copyAudio, true);
});

test('video max: never re-encodes; MKV when codecs do not fit MP4', () => {
  const vp9 = planVideo(probeOf({ codec_name: 'vp9', height: 2160 }, { codec_name: 'opus' }), presets['video-max']);
  assert.equal(vp9.container, 'mkv');
  assert.equal(vp9.copyVideo && vp9.copyAudio, true);
  const args = buildVideoArgs({ input: 'i', output: 'o.mkv', preset: presets['video-max'], plan: vp9, tags });
  assert.equal(valueAfter(args, '-f'), 'matroska');

  const h264 = planVideo(probeOf({ codec_name: 'h264', height: 1080 }, aac), presets['video-max']);
  assert.equal(h264.container, 'mp4');
});

test('format selectors prefer H.264 + AAC within the height limit', () => {
  assert.equal(formatSelector(presets['audio-compat']), 'ba/b');
  assert.match(formatSelector(presets['video-compat']), /^bv\*\[vcodec\^=avc1\]\[height<=720\]\[fps<=30\]\+ba\[acodec\^=mp4a\]/);
  assert.equal(formatSelector(presets['video-max']), 'bv*+ba/b');
});
