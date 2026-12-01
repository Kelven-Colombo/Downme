async function request(method, url, body, { signal } = {}) {
  const res = await fetch(`./api${url}`, {
    method,
    signal,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error(data?.error?.message || 'Algo deu errado.');
    err.info = data?.error || { message: err.message };
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('GET', '/health'),
  inspect: (body, signal) => request('POST', '/inspect', body, { signal }),
  presets: () => request('GET', '/presets'),
  setCover: (id, coverEmbed) => request('PATCH', `/presets/${id}`, { coverEmbed }),
  resetPreset: (id) => request('POST', `/presets/${id}/reset`),
  presetOptions: () => request('GET', '/preset-options'),
  createPreset: (p) => request('POST', '/presets', p),
  updatePreset: (id, p) => request('PUT', `/presets/${id}`, p),
  duplicatePreset: (id) => request('POST', `/presets/${id}/duplicate`),
  deletePreset: (id) => request('DELETE', `/presets/${id}`),
  download: (body) => request('POST', '/downloads', body),
  cancel: (id) => request('POST', `/jobs/${id}/cancel`),
  retry: (id) => request('POST', `/jobs/${id}/retry`),
  clear: () => request('POST', '/jobs/clear'),
  log: (id) => request('GET', `/jobs/${id}/log`),
  settings: () => request('GET', '/settings'),
  saveSettings: (s) => request('PUT', '/settings', s),
  openFolder: (jobId) => request('POST', '/open-folder', jobId ? { jobId } : {}),
  openHistoryFolder: (historyId) => request('POST', '/open-folder', { historyId }),
  history: () => request('GET', '/history'),
  removeHistory: (ids) => request('POST', '/history/remove', { ids }),
  clearHistory: () => request('POST', '/history/clear'),
  redownload: (ids) => request('POST', '/history/redownload', { ids }),
  ytdlp: () => request('GET', '/ytdlp'),
  updateYtdlp: () => request('POST', '/ytdlp/update'),
};

/** Live queue via Server-Sent Events. Returns a close function. */
export function subscribeJobs({ onSnapshot, onJob, onRemoved, onHistory }) {
  const es = new EventSource('./api/events');
  es.addEventListener('snapshot', (e) => onSnapshot(JSON.parse(e.data)));
  es.addEventListener('job', (e) => onJob(JSON.parse(e.data)));
  es.addEventListener('removed', (e) => onRemoved(JSON.parse(e.data)));
  es.addEventListener('history', () => onHistory?.());
  return () => es.close();
}
