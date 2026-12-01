import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { History } from '../server/lib/history.js';
import { groupItems, countStatuses } from '../web/src/grouping.js';

const job = (id, extra = {}) => ({
  id,
  url: `https://www.youtube.com/watch?v=${id.padEnd(11, 'x')}`,
  title: `Song ${id}`,
  mode: 'audio',
  presetId: 'audio-compat',
  presetName: 'Compatibilidade',
  status: 'done',
  output: null,
  finishedAt: new Date().toISOString(),
  ...extra,
});

test('history saves to disk, survives restart, newest first, retry replaces entry', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downme-hist-'));
  try {
    const h = new History(dir);
    const realFile = path.join(dir, 'real.mp3');
    fs.writeFileSync(realFile, 'x');
    h.add(job('a', { output: realFile }), { id: 'audio-compat' });
    h.add(job('b', { groupId: 'g1', groupTitle: 'Minha playlist', trackNumber: 1 }), {});
    h.add(job('a', { output: realFile, title: 'Song a (retry)' }), {});
    h.flush();

    const again = new History(dir);
    const list = again.list();
    assert.deepEqual(list.map((e) => e.id), ['a', 'b']);
    assert.equal(list[0].title, 'Song a (retry)');
    assert.equal(list[0].exists, true);
    assert.equal(list[1].exists, false);
    assert.equal('preset' in list[0], false, 'preset snapshot is not sent to the UI');
    assert.ok(again.get('a').preset, 'but it is kept for "baixar de novo"');

    assert.equal(again.remove(['b']), 1);
    assert.equal(again.clear(), 1);
    again.flush();
    assert.deepEqual(new History(dir).list(), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('grouping: one card per playlist, one per single track, tracks in order', () => {
  const list = [
    job('s1'),
    job('p2', { groupId: 'g', groupTitle: 'Rock', trackNumber: 2 }),
    job('p1', { groupId: 'g', groupTitle: 'Rock', trackNumber: 1, status: 'error' }),
    job('s2'),
    job('q1', { groupId: 'h', groupTitle: 'Pop', trackNumber: 1 }),
  ];
  const cards = groupItems(list);
  assert.deepEqual(cards.map((c) => c.type + ':' + (c.title || c.item.id)), ['single:s1', 'group:Rock', 'single:s2', 'group:Pop']);
  assert.deepEqual(cards[1].items.map((j) => j.id), ['p1', 'p2']);
  assert.equal(countStatuses(cards[1].items).error, 1);
});
