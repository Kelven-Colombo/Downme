import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractTags, cleanTitle } from '../server/lib/meta.js';
import { translateError } from '../server/lib/errors.js';
import { readMp3Header } from '../server/lib/verify.js';

test('uses music metadata when YouTube has it', () => {
  assert.deepEqual(extractTags({ artist: 'Anitta', track: 'Envolver', title: 'Anitta - Envolver (Official Video)' }), {
    artist: 'Anitta',
    title: 'Envolver',
  });
});

test('splits "Artist - Title" and strips noise', () => {
  assert.deepEqual(extractTags({ title: 'Henrique & Juliano - Liberdade Provisória (Clipe Oficial)', uploader: 'HJ' }), {
    artist: 'Henrique & Juliano',
    title: 'Liberdade Provisória',
  });
  assert.equal(cleanTitle('Song [Official Music Video] (Lyrics)'), 'Song');
  assert.equal(cleanTitle('Song (feat. Someone)'), 'Song (feat. Someone)');
});

test('falls back to channel name without "- Topic" / VEVO', () => {
  assert.deepEqual(extractTags({ title: 'Evidências', uploader: 'Chitãozinho & Xororó - Topic' }), {
    artist: 'Chitãozinho & Xororó',
    title: 'Evidências',
  });
  assert.equal(extractTags({ title: 'Hello', uploader: 'AdeleVEVO' }).artist, 'Adele');
});

test('translates common yt-dlp errors to Portuguese', () => {
  assert.equal(translateError("ERROR: [youtube] abc: Sign in to confirm you’re not a bot.").code, 'bot');
  assert.equal(translateError('ERROR: unable to download video data: HTTP Error 429: Too Many Requests').code, 'rate-limit');
  assert.equal(translateError('ERROR: [youtube] abc: Private video. Sign in if you\'ve been granted access').code, 'private');
  assert.equal(translateError('ERROR: [youtube] abc: Video unavailable. The uploader has not made this video available in your country').code, 'region');
  assert.equal(translateError('ERROR: [youtube] abc: Video unavailable').code, 'unavailable');
  assert.equal(translateError('ERROR: [youtube] abc: Sign in to confirm your age').code, 'age');
  const unknown = translateError('something weird');
  assert.equal(unknown.code, 'unknown');
  assert.match(unknown.action, /Copiar log/);
});

test('reads ID3 version and CBR "Info" header', () => {
  const id3 = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0]);
  const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(32), Buffer.from('Info'), Buffer.alloc(100)]);
  const h = readMp3Header(Buffer.concat([id3, frame]));
  assert.equal(h.id3Version, 3);
  assert.equal(h.vbrTag, 'Info');
  const vbr = readMp3Header(Buffer.concat([id3, Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(32), Buffer.from('Xing')]));
  assert.equal(vbr.vbrTag, 'Xing');
});
