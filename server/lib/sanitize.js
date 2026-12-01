import fs from 'node:fs';
import path from 'node:path';

// Letters that Unicode normalization does not split into base + accent.
const SPECIAL_LETTERS = {
  ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O',
  đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', þ: 'th', Þ: 'Th', ð: 'd', Ð: 'D',
};

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

export function sanitizeFilename(name, { keepAccents = false, maxLength = 80, fallback = 'audio' } = {}) {
  let s = String(name ?? '');

  s = s
    .replace(/[‘’‚′`´]/g, "'")
    .replace(/[“”„″]/g, '')
    .replace(/[–—―−]/g, '-')
    .replace(/…/g, '...')
    .replace(/[  -​  　]/g, ' ');

  // Emoji and invisible joiners never belong in a file name.
  s = s.replace(/[\p{Extended_Pictographic}‌‍︎️⃣]/gu, '');
  s = s.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, ''); // flag letters
  s = s.replace(/\p{Cc}|\p{Cf}/gu, '');

  if (!keepAccents) {
    s = s.replace(/[ßæÆœŒøØđĐłŁþÞðÐ]/g, (c) => SPECIAL_LETTERS[c]);
    s = s.normalize('NFKD').replace(/\p{M}/gu, '');
    s = s.replace(/[^\x20-\x7E]/g, '');
  } else {
    s = s.normalize('NFC');
  }

  s = s
    .replace(/[\\/|]/g, '-')
    .replace(/\s*:\s*/g, ' - ')
    .replace(/[*?"<>]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/(\s*-\s*){2,}/g, ' - ')
    .trim();

  s = truncate(s, maxLength);
  s = s.replace(/^[\s.-]+|[\s.-]+$/g, '');

  if (!s) s = fallback;
  if (WINDOWS_RESERVED.test(s)) s = `_${s}`;
  return s;
}

function truncate(s, max) {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  let cut = chars.slice(0, max).join('');
  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > max * 0.6) cut = cut.slice(0, lastSpace);
  return cut;
}

export function applyTemplate(template, { artist, title, track }) {
  let out = template
    .replace('{artist}', artist || '')
    .replace('{title}', title || '');
  // No artist: drop the dangling " - " separator.
  out = out.replace(/^\s*-\s*/, '').replace(/\s*-\s*$/, '');
  if (track) out = `${track} - ${out}`;
  return out;
}

export function buildBaseName({ artist, title, trackNumber, trackPad = 2 }, filenamePreset, fallback) {
  const track = trackNumber ? String(trackNumber).padStart(trackPad, '0') : null;
  const raw = applyTemplate(filenamePreset.template || '{artist} - {title}', { artist, title, track });
  return sanitizeFilename(raw, {
    keepAccents: !!filenamePreset.keepAccents,
    maxLength: filenamePreset.maxLength || 80,
    fallback,
  });
}

// Picks "name.ext", then "name (2).ext", "name (3).ext"... skipping files on disk and names
// already reserved by downloads still running.
export function uniquePath(dir, base, ext, reserved = new Set(), exists = fs.existsSync) {
  for (let n = 1; n < 10000; n++) {
    const name = n === 1 ? `${base}${ext}` : `${base} (${n})${ext}`;
    const full = path.join(dir, name);
    const key = full.toLowerCase();
    if (!reserved.has(key) && !exists(full)) {
      reserved.add(key);
      return full;
    }
  }
  throw new Error('Não foi possível escolher um nome de arquivo livre.');
}
