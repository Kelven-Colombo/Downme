// Groups queue jobs / history entries into "one card per playlist, one card per single track".

/** Keeps the order in which each group/single first appears. */
export function groupItems(list) {
  const cards = [];
  const byGroup = new Map();
  for (const item of list) {
    if (item.groupId) {
      let card = byGroup.get(item.groupId);
      if (!card) {
        card = { type: 'group', id: item.groupId, title: item.groupTitle || 'Playlist', items: [] };
        byGroup.set(item.groupId, card);
        cards.push(card);
      }
      card.items.push(item);
    } else {
      cards.push({ type: 'single', id: item.id, item });
    }
  }
  for (const card of cards) {
    if (card.type === 'group') card.items.sort((a, b) => (a.trackNumber || 0) - (b.trackNumber || 0));
  }
  return cards;
}

export function countStatuses(items) {
  const c = { done: 0, warning: 0, error: 0, canceled: 0, running: 0, queued: 0 };
  for (const it of items) c[it.status] = (c[it.status] || 0) + 1;
  return c;
}

const DATE_FMT = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `Hoje, ${time}`;
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Ontem, ${time}`;
  return DATE_FMT.format(d);
}
