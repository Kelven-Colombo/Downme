// Human-readable labels and warnings for presets, shared by the main screen and the editor.

export const FORMAT_LABEL = {
  mp3: 'MP3',
  m4a: 'AAC (M4A)',
  flac: 'FLAC (sem perda)',
  wav: 'WAV (sem compressão)',
  opus: 'Opus (original do YouTube)',
};

export const rateLabel = (r) => (r ? `${(r / 1000).toLocaleString('pt-BR')} kHz` : 'Manter o original');
export const heightLabel = (h) => (h ? `${h}p` : 'A maior disponível');
export const fpsLabel = (f) => (f ? `${f} fps` : 'Original');
export const coverSizeLabel = (s) => (s ? `${s} x ${s}` : 'Tamanho original');
export const qualityLabel = { 18: 'Alta (arquivo maior)', 21: 'Boa', 25: 'Econômica (arquivo menor)' };
export const templateLabel = {
  '{artist} - {title}': 'Artista - Música',
  '{title} - {artist}': 'Música - Artista',
  '{title}': 'Só o nome da música',
};

export function presetSummary(p) {
  if (p.kind === 'audio') {
    const a = p.audio;
    const parts = [FORMAT_LABEL[a.format || 'mp3'].split(' ')[0]];
    if (a.format === 'mp3' || !a.format) parts.push(a.mode === 'vbr' ? `VBR V${a.vbrQuality}` : `${a.bitrateKbps} kbps`);
    if (a.format === 'm4a' || a.format === 'opus') parts.push(`${a.bitrateKbps} kbps`);
    if (a.format !== 'opus') parts.push(rateLabel(a.sampleRate).replace('Manter o original', 'taxa original'));
    if (a.channels === 1) parts.push('mono');
    if (a.normalize) parts.push('volume normalizado');
    if (!p.cover?.unsupported) parts.push(p.cover?.embed ? 'com capa' : 'sem capa');
    return parts.join(' · ');
  }
  const v = p.video;
  const res = v.maxHeight ? `até ${v.maxHeight}p` : 'maior resolução';
  if (!v.reencode) return `Original, sem reconverter · ${res}`;
  return `${(v.container || 'mp4').toUpperCase()} H.264 · ${res} · ${fpsLabel(v.maxFps)} · áudio ${p.audio.bitrateKbps} kbps`;
}

/** Warnings shown while editing, aimed at "will it play in the car?". */
export function presetWarnings(p) {
  const w = [];
  if (p.kind === 'audio') {
    const a = p.audio;
    if (a.format === 'mp3' && a.mode === 'vbr') w.push('Alguns rádios de carro não tocam MP3 com bitrate variável (VBR).');
    if (a.format === 'flac' || a.format === 'wav') w.push('A maioria dos rádios de carro não toca FLAC nem WAV. Bom para edição e samples.');
    if (a.format === 'opus') w.push('Rádios de carro e muitos aparelhos não tocam Opus.');
    if (a.format === 'm4a') w.push('Nem todo rádio de carro toca M4A.');
    if (a.format !== 'opus' && a.sampleRate !== 44100) w.push('Aparelhos antigos às vezes só tocam 44,1 kHz.');
    if (a.format === 'mp3' && a.id3Version === 4) w.push('Rádios antigos leem melhor a tag ID3v2.3.');
    if (p.cover?.embed && p.cover.size !== 300) w.push('Capas grandes podem impedir rádios antigos de tocar o arquivo.');
    if ((a.format === 'mp3' && a.mode !== 'vbr' && a.bitrateKbps >= 320) || a.format === 'flac' || a.format === 'wav') {
      w.push('O áudio do YouTube já vem comprimido: mais qualidade aqui só aumenta o arquivo, não melhora o som.');
    }
  } else {
    const v = p.video;
    if (!v.reencode) w.push('Pode sair em MKV ou com codec VP9/AV1, que muitas TVs e centrais multimídia não abrem.');
    if (v.reencode && (!v.maxHeight || v.maxHeight > 1080)) w.push('Converter vídeos acima de 1080p é bem lento.');
    if (v.reencode && v.container === 'mkv') w.push('Muitos aparelhos não abrem MKV. MP4 é mais compatível.');
    if (v.reencode && !v.compatProfile) w.push('Sem o perfil compatível, aparelhos antigos podem não abrir o vídeo.');
  }
  return w;
}
