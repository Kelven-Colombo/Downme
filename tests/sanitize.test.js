import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeFilename, buildBaseName, uniquePath, applyTemplate } from '../server/lib/sanitize.js';

const compat = { template: '{artist} - {title}', keepAccents: false, maxLength: 80 };

test('removes accents, emoji and forbidden characters', () => {
  assert.equal(sanitizeFilename('Canção: Ação & Coração 🎵🔥'), 'Cancao - Acao & Coracao');
  assert.equal(sanitizeFilename('AC/DC - Back In Black'), 'AC-DC - Back In Black');
  assert.equal(sanitizeFilename('What? "Yes" <no> *star* |pipe|'), 'What Yes no star -pipe');
  assert.equal(sanitizeFilename('Straße Øresund Æon'), 'Strasse Oresund AEon');
  assert.equal(sanitizeFilename('Ñandú – “Remix”'), 'Nandu - Remix');
  assert.equal(sanitizeFilename('👨‍👩‍👧 família 🇧🇷'), 'familia');
});

test('keeps accents when asked, still drops emoji and forbidden chars', () => {
  assert.equal(sanitizeFilename('Canção: Coração 🎵', { keepAccents: true }), 'Canção - Coração');
});

test('falls back when nothing is left', () => {
  assert.equal(sanitizeFilename('🎵🎵', { fallback: 'audio-x' }), 'audio-x');
  assert.equal(sanitizeFilename('日本語の歌', { fallback: 'audio-abc' }), 'audio-abc');
  assert.equal(sanitizeFilename('...', { fallback: 'f' }), 'f');
});

test('limits length and trims trailing dots and spaces', () => {
  const long = 'Palavra '.repeat(30);
  const out = sanitizeFilename(long);
  assert.ok(out.length <= 80, out.length);
  assert.ok(!out.endsWith(' '));
  assert.equal(sanitizeFilename('Nome terminado. . .'), 'Nome terminado');
});

test('Windows reserved names get a prefix', () => {
  assert.equal(sanitizeFilename('CON'), '_CON');
  assert.equal(sanitizeFilename('com1'), '_com1');
});

test('template and track number', () => {
  assert.equal(applyTemplate('{artist} - {title}', { artist: '', title: 'Solo' }), 'Solo');
  assert.equal(buildBaseName({ artist: 'Anitta', title: 'Envolver', trackNumber: 3 }, compat), '03 - Anitta - Envolver');
  assert.equal(buildBaseName({ artist: 'Anitta', title: 'Envolver', trackNumber: 3, trackPad: 3 }, compat), '003 - Anitta - Envolver');
  assert.equal(buildBaseName({ artist: 'Zé Neto', title: 'Notificação' }, compat), 'Ze Neto - Notificacao');
});

test('uniquePath adds (2), (3) and respects reserved names', () => {
  const onDisk = new Set(['c:\\out\\song.mp3', 'c:\\out\\song (2).mp3'].map((p) => p.toLowerCase()));
  const exists = (p) => onDisk.has(p.toLowerCase());
  const reserved = new Set();
  const a = uniquePath('C:\\out', 'Song', '.mp3', reserved, exists);
  assert.match(a, /Song \(3\)\.mp3$/);
  const b = uniquePath('C:\\out', 'Song', '.mp3', reserved, exists);
  assert.match(b, /Song \(4\)\.mp3$/);
});
