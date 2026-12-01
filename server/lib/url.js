// Validates and classifies YouTube links. Only YouTube hosts are accepted (phase 1).

const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LIST_ID = /^[A-Za-z0-9_-]{2,64}$/;

// "RD..." lists are YouTube Mixes (endless, generated per user).
// "RDCLAK..." are curated YouTube Music playlists with a fixed size, so they count as playlists.
export function isMixListId(listId) {
  return typeof listId === 'string' && listId.startsWith('RD') && !listId.startsWith('RDCLAK');
}

const fail = (error) => ({ ok: false, error });

export function parseYouTubeUrl(input) {
  if (typeof input !== 'string') return fail('Cole um link do YouTube.');
  let text = input.trim();
  if (!text) return fail('Cole um link do YouTube.');
  if (text.length > 2000) return fail('Link grande demais.');
  if (!/^[a-z]+:\/\//i.test(text)) text = `https://${text}`;

  let u;
  try {
    u = new URL(text);
  } catch {
    return fail('Isso não parece um link válido.');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return fail('Isso não parece um link válido.');
  const host = u.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return fail('Por enquanto o Downme só aceita links do YouTube.');

  let videoId = null;
  const parts = u.pathname.split('/').filter(Boolean);

  if (host.endsWith('youtu.be')) {
    videoId = parts[0] || null;
  } else if (parts[0] === 'watch') {
    videoId = u.searchParams.get('v');
  } else if (['shorts', 'live', 'embed', 'v'].includes(parts[0])) {
    videoId = parts[1] || null;
  } else if (parts[0] !== 'playlist') {
    return fail('Esse link do YouTube não é de um vídeo nem de uma playlist.');
  }

  if (videoId !== null && !VIDEO_ID.test(videoId)) return fail('O código do vídeo nesse link está incompleto.');

  let listId = u.searchParams.get('list');
  if (listId !== null && !LIST_ID.test(listId)) listId = null;

  if (!videoId && !listId) return fail('Esse link não tem vídeo nem playlist.');

  const videoUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : null;

  if (listId && isMixListId(listId)) {
    return {
      ok: true,
      kind: 'mix',
      videoId,
      listId,
      videoUrl,
      url: videoId
        ? `https://www.youtube.com/watch?v=${videoId}&list=${listId}`
        : `https://www.youtube.com/playlist?list=${listId}`,
    };
  }
  if (listId) {
    return {
      ok: true,
      kind: 'playlist',
      videoId,
      listId,
      videoUrl,
      url: `https://www.youtube.com/playlist?list=${listId}`,
    };
  }
  return { ok: true, kind: 'video', videoId, listId: null, videoUrl, url: videoUrl };
}
