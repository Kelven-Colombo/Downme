import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeUrl, isMixListId } from '../server/lib/url.js';

const ID = 'dQw4w9WgXcQ';

test('video links in every common shape', () => {
  for (const u of [
    `https://www.youtube.com/watch?v=${ID}`,
    `youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `  https://www.youtube.com/watch?v=${ID}  `,
  ]) {
    const r = parseYouTubeUrl(u);
    assert.equal(r.ok, true, u);
    assert.equal(r.kind, 'video', u);
    assert.equal(r.videoId, ID, u);
    assert.equal(r.url, `https://www.youtube.com/watch?v=${ID}`);
  }
});

test('playlist links', () => {
  const r = parseYouTubeUrl('https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG');
  assert.equal(r.kind, 'playlist');
  assert.equal(r.videoId, null);
  assert.equal(r.url, 'https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG');

  const w = parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&list=PLabc123&index=3`);
  assert.equal(w.kind, 'playlist');
  assert.equal(w.videoId, ID);
  assert.equal(w.videoUrl, `https://www.youtube.com/watch?v=${ID}`);
});

test('mix links (list=RD...)', () => {
  const r = parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&list=RD${ID}&start_radio=1`);
  assert.equal(r.kind, 'mix');
  assert.equal(r.videoId, ID);
  assert.equal(parseYouTubeUrl(`https://youtu.be/${ID}?list=RDMM`).kind, 'mix');
  assert.equal(isMixListId('RDCLAK5uy_abc'), false);
  assert.equal(parseYouTubeUrl(`https://music.youtube.com/playlist?list=RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs`).kind, 'playlist');
});

test('rejects other sites and broken links', () => {
  for (const u of [
    '',
    'hello',
    'https://vimeo.com/123',
    'https://open.spotify.com/track/abc',
    'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'ftp://youtube.com/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/@channel',
    'https://www.youtube.com/watch',
  ]) {
    assert.equal(parseYouTubeUrl(u).ok, false, u);
  }
  assert.equal(parseYouTubeUrl(null).ok, false);
});

test('rejects video ids with injection characters', () => {
  assert.equal(parseYouTubeUrl('https://youtu.be/--exec=calc').ok, false);
  assert.equal(parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXc;').ok, false);
});
