// Turns yt-dlp info into the artist/title that go in tags and file names.

const NOISE = /\s*[([](?:[^)\]]*\b(?:official|oficial|lyrics?|letra|legendado|audio|áudio|video|vídeo|clipe|clip|visuali[sz]er|hd|hq|4k|mv|m\/v|remaster(?:ed)?|ao vivo|live)\b[^)\]]*)[)\]]/gi;

export function cleanTitle(title) {
  return String(title || '')
    .replace(NOISE, '')
    .replace(/\s*\|\s*(official|oficial).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanChannel(name) {
  return String(name || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/, '')
    .replace(/\s+(Official|Oficial)$/i, '')
    .trim();
}

export function extractTags(info = {}) {
  let artist = info.artist || info.creator || (Array.isArray(info.artists) && info.artists[0]) || '';
  let title = info.track || '';

  // Music tracks often list several artists separated by commas; keep it as given.
  if (!title) {
    title = cleanTitle(info.title);
    if (!artist) {
      const m = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      if (m) {
        artist = m[1].trim();
        title = m[2].trim();
      }
    }
  }
  if (!artist) artist = cleanChannel(info.uploader || info.channel || '');
  if (!title) title = info.id || 'Sem titulo';
  return { artist: String(artist).trim(), title: String(title).trim() };
}
