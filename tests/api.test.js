// Smoke test of the HTTP API: every route answers as expected (no yt-dlp/ffmpeg needed).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/index.js';

let srv;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'downme-api-'));
  srv = await createServer({ dataDir, binDir: path.join(dataDir, 'no-bin'), webDir: path.join(dataDir, 'no-web') });
});

after(async () => {
  await srv.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function call(method, url, body, headers = {}) {
  const res = await fetch(`${srv.url}/api${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

test('blocks requests from other websites', async () => {
  const r = await call('GET', '/health', undefined, { Origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});

test('health and settings', async () => {
  const h = await call('GET', '/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.ok, true);
  assert.equal(h.json.bins.ytdlp, false);

  const s = await call('GET', '/settings');
  assert.equal(s.status, 200);
  assert.ok(Array.isArray(s.json.browsers));
  const u = await call('PUT', '/settings', { concurrency: 2 });
  assert.equal(u.status, 200);
  assert.equal(u.json.concurrency, 2);
});

test('presets: list, duplicate, edit, cover toggle, reset, delete', async () => {
  const list = await call('GET', '/presets');
  assert.equal(list.status, 200);
  assert.ok(list.json.some((p) => p.id === 'audio-compat'));
  assert.equal((await call('GET', '/preset-options')).status, 200);

  assert.equal((await call('PUT', '/presets/audio-compat', { name: 'x' })).status, 403);
  assert.equal((await call('DELETE', '/presets/audio-compat')).status, 403);
  assert.equal((await call('POST', '/presets/nope/duplicate')).status, 404);

  const dup = await call('POST', '/presets/audio-compat/duplicate');
  assert.equal(dup.status, 200);
  const edited = await call('PUT', `/presets/${dup.json.id}`, { ...dup.json, name: 'Meu preset' });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.name, 'Meu preset');

  assert.equal((await call('PATCH', '/presets/audio-compat', { coverEmbed: 'x' })).status, 400);
  const cover = await call('PATCH', '/presets/audio-compat', { coverEmbed: true });
  assert.equal(cover.status, 200);
  const reset = await call('POST', '/presets/audio-compat/reset');
  assert.equal(reset.status, 200);
  assert.equal((await call('POST', '/presets/nope/reset')).status, 404);

  await call('PUT', '/settings', { defaultAudioPreset: dup.json.id });
  assert.equal((await call('DELETE', `/presets/${dup.json.id}`)).status, 200);
  assert.equal((await call('GET', '/settings')).json.defaultAudioPreset, 'audio-compat');
  assert.equal((await call('DELETE', `/presets/${dup.json.id}`)).status, 404);
});

test('inspect and downloads validate input', async () => {
  const bad = await call('POST', '/inspect', { url: 'https://example.com/x' });
  assert.equal(bad.status, 400);
  assert.ok(bad.json.error.message);

  assert.equal((await call('POST', '/downloads', { mode: 'x' })).status, 400);
  assert.equal((await call('POST', '/downloads', { mode: 'audio', presetId: 'video-compat', items: [] })).status, 400);
  assert.equal((await call('POST', '/downloads', { mode: 'audio', presetId: 'audio-compat', items: [] })).status, 400);
  assert.equal(
    (await call('POST', '/downloads', { mode: 'audio', presetId: 'audio-compat', items: [{ url: 'https://example.com' }] })).status,
    400,
  );
});

test('jobs and history routes', async () => {
  const jobs = await call('GET', '/jobs');
  assert.equal(jobs.status, 200);
  assert.deepEqual(jobs.json, []);
  assert.equal((await call('POST', '/jobs/nope/cancel')).json.ok, false);
  assert.equal((await call('POST', '/jobs/nope/retry')).json.ok, false);
  assert.deepEqual((await call('POST', '/jobs/clear')).json, { removed: [] });
  assert.equal((await call('GET', '/jobs/nope/log')).status, 404);

  assert.deepEqual((await call('GET', '/history')).json, []);
  assert.equal((await call('POST', '/history/remove', { ids: ['x'] })).status, 200);
  assert.equal((await call('POST', '/history/clear')).status, 200);
  assert.equal((await call('POST', '/history/redownload', { ids: ['x'] })).status, 404);
  assert.equal((await call('POST', '/open-folder', { jobId: 'nope' })).status, 404);
});

test('yt-dlp status and update guard', async () => {
  const y = await call('GET', '/ytdlp');
  assert.equal(y.status, 200);
  assert.equal(y.json.found.ytdlp, false);
});
