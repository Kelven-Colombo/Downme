# Downme

App desktop (Windows primeiro) pra baixar áudio, vídeo e playlists do YouTube com presets de conversão. Uso inicial: loja (funcionários leigos). Uso futuro: pessoal (músicas, samples) e talvez algo maior.

Diferencial: o preset padrão sai pronto pra tocar em som de carro e caixa de som com USB, sem o funcionário mexer em nada.

## Stack

- **Front:** React + Vite
- **Back:** Node + Express, rodando local dentro do app
- **Empacotamento:** Electron (gera `.exe` pro Windows). Back e front se falam por HTTP em `127.0.0.1`, assim portar pra PWA/celular depois não exige reescrever nada.
- **Motores externos:** `yt-dlp`, `ffmpeg`, `ffprobe` e um runtime JS (Deno ou Node) que o yt-dlp usa pra resolver o YouTube. Tudo embutido no instalador. Runtime confirmado (wiki EJS do yt-dlp, nov/2026): **Deno ≥ 2.3** (único ativado por padrão; usar `deno`, não `denort`). O `yt-dlp.exe` oficial já embute o `yt-dlp-ejs`. Deno na mesma pasta do `yt-dlp.exe` ou no PATH é achado sozinho; senão `--js-runtimes deno:CAMINHO`. `npm run fetch-bins` baixa os binários pra `bin/`.
- Chamar processos com `spawn` e array de argumentos. Nunca montar comando concatenando string com a URL do usuário.
- Back escuta só em `127.0.0.1` por padrão. Acesso pela rede (celular) fica como opção desligada, fase 3.

## Escopo

**Dentro:** YouTube (vídeo, áudio, playlist), fila, presets, histórico, atualização do yt-dlp.
**Fora (decidido):**
- Gravar/formatar pendrive. O app só salva numa pasta. Formatação FAT32/MBR é com o Rufus.
- Baixar do Spotify. O áudio é protegido por DRM, então nada de quebrar proteção. Só a fase 3 (importar lista) é possível, veja abaixo.
- App nativo de celular. Fica pra depois.

## Fluxo principal (tem que ser simples pra leigo)

1. Cola o link.
2. App detecta o tipo (vídeo, playlist, Mix) e mostra título, miniatura e quantidade de itens.
3. Escolhe **Áudio** ou **Vídeo** e o preset (o de compatibilidade já vem marcado).
4. Clica em Baixar. Barra de progresso por item.
5. Ao terminar, botão "Abrir pasta".

A tela principal só mostra link, tipo, preset e botão. O resto fica em Configurações.

## Presets

Cada preset é um JSON salvo em disco. Os 3 de fábrica são somente leitura, com botão "Restaurar padrão". O usuário pode **duplicar e editar** qualquer um e criar os seus. O preset marcado como padrão é o de compatibilidade.

### Áudio (MP3)

| | Compatibilidade (padrão) | Equilibrado | Qualidade máxima |
|---|---|---|---|
| Codec | MP3 (`libmp3lame`) | MP3 | MP3 |
| Bitrate | CBR 192 kbps | CBR 256 kbps | CBR 320 kbps |
| Sample rate | 44100 Hz | 44100 Hz | manter o original |
| Canais | estéreo | estéreo | estéreo |
| Tag | ID3v2.3 (+ ID3v1) | ID3v2.3 | ID3v2.4 |
| Título/artista | sim | sim | sim |
| Capa embutida (opcional) | **desligada** por padrão | ligada, JPEG 300x300 | ligada, resolução original |
| Nome do arquivo | sanitizado (abaixo) | sanitizado | pode manter acento |

Notas:
- CBR de verdade, nunca VBR no preset de compatibilidade. Isso é a causa mais provável das reclamações de "pendrive não toca".
- Título e artista ficam nas tags pra rádio de carro mostrar o nome. Só a capa sai no preset de compatibilidade.
- **Capa é opcional em todos os presets:** um liga/desliga "Baixar capa" nas configurações de cada preset, inclusive nos 3 de fábrica (é a única coisa editável neles; "Restaurar padrão" volta ao valor original). Os 3 níveis continuam: máxima compatibilidade, meio-termo (Equilibrado) e máxima qualidade. Ao ligar a capa no de compatibilidade, avisar que alguns rádios antigos não tocam MP3 com capa.
- A fonte do YouTube já é com perda (Opus/AAC). Converter pra 320k não melhora a qualidade, só reencoda. Deixar esse aviso visível na descrição do preset "Qualidade máxima".
- Formatos extras na aba **Avançado** (escondida): M4A/AAC, FLAC, WAV (útil pra samples), Opus original sem reencode, VBR.

### Vídeo (MP4)

| | Compatibilidade (padrão) | Equilibrado | Qualidade máxima |
|---|---|---|---|
| Container | MP4 (`+faststart`) | MP4 | MKV (ou MP4 quando o codec permitir) |
| Vídeo | H.264, profile high, level 4.0, `yuv420p` | H.264 `yuv420p` | melhor stream disponível, sem reencode |
| Resolução | até 720p | até 1080p | a maior disponível |
| FPS | máx. 30 | máx. 60 | original |
| Áudio | AAC 128 kbps, 44.1 kHz, estéreo | AAC 192 kbps | melhor áudio disponível |

Se o stream baixado já for H.264/AAC no limite do preset, fazer só remux, sem reencodar (mais rápido, sem perda). Reencodar apenas quando necessário.

### Nome de arquivo (todos os presets de compatibilidade)

- Sem acento, sem caractere especial (`\ / : * ? " < > |`), sem emoji.
- Limite de ~80 caracteres.
- Template padrão: `Artista - Titulo.mp3`. Em playlist, opção de prefixar com número da faixa.
- Tudo numa pasta só, sem subpasta (opção de criar pasta por playlist, desligada por padrão).
- Tratar nomes duplicados com sufixo ` (2)`.

### Verificação pós-conversão

Depois de converter, rodar `ffprobe` no arquivo e conferir se bate com o preset (codec, bitrate, sample rate). Se não bater, marcar o item como "atenção" na lista. Isso pega problema de compatibilidade antes de o arquivo chegar no cliente.

## Funcionalidades obrigatórias pra não quebrar com o tempo

1. **Atualização do yt-dlp.** Checar versão ao abrir o app e atualizar sozinho (com botão manual também). O YouTube quebra o extrator com frequência, então app com yt-dlp velho para de funcionar.
2. **Cookies do navegador.** Opção em Configurações pra escolher o navegador (Chrome, Edge, Firefox) e passar `--cookies-from-browser`. Resolve o erro "Sign in to confirm you're not a bot". Mostrar uma explicação em português quando esse erro aparecer.
3. **Rate limit.** Pausa entre itens de playlist (padrão 3 a 8 s aleatório), retry com espera crescente em HTTP 429, concorrência padrão = 1.
4. **Detecção de Mix.** URL com `list=RD...` é Mix infinito. Avisar "isso é um Mix do YouTube, não uma playlist" e deixar o usuário baixar só o vídeo ou limitar a N itens, em vez de travar em "obtendo metadados".
5. **Metadados com timeout.** Nunca ficar girando pra sempre: timeout, botão cancelar, mensagem de erro clara.
6. **Erros em português e com ação sugerida.** Traduzir os erros comuns do yt-dlp (vídeo indisponível, privado, bloqueio por região, bot, 429). Botão "Copiar log" pra suporte.
7. **Seleção de itens na playlist.** Marcar/desmarcar faixas antes de baixar, "selecionar tudo".
8. **Fila persistente.** Fechar o app no meio não perde a fila; retomar ao abrir.
9. **Histórico.** Lista do que foi baixado, com data, preset usado e botão "baixar de novo".

## Configurações

- Pasta de saída padrão.
- Preset padrão de áudio e de vídeo.
- Gerenciar presets (duplicar, editar, restaurar).
- Navegador pros cookies.
- Concorrência e pausa entre itens.
- Atualizar yt-dlp.
- Aba Avançado (formatos extras, argumentos customizados do yt-dlp, caminho de ffmpeg).

## Fases

**Fase 1 (MVP):** link único e playlist, áudio MP3 com os 3 presets, vídeo MP4 com os 3 presets, fila, progresso, nomes sanitizados, verificação com ffprobe, auto-update do yt-dlp, cookies do navegador, detecção de Mix, empacotamento `.exe`.

**Fase 2:** presets customizáveis completos (criar/duplicar/editar), histórico, fila persistente, aba Avançado (FLAC/WAV/M4A/Opus), seleção de itens, tela de erros melhorada.
- Feito (nov/2026): presets do usuário (criar, duplicar, editar, excluir) com editor em Configurações; formatos MP3 CBR/VBR, M4A, FLAC, WAV, Opus original; opção "Normalizar volume" (loudnorm, desligada por padrão); seleção de faixas da playlist (todas, nenhuma, primeiras N, marcar à mão).
- Fila em 2 etapas: download (rede, com pausa de segurança contada do fim do download anterior) e conversão (local, em paralelo com o próximo download). Mesma segurança, ~20% mais rápido em playlist.
- Histórico (nov/2026): salvo em `history.json` na pasta de dados, agrupado por playlist, com busca, "Baixar de novo" (faixa ou playlist inteira), "Abrir pasta" e remover. Lista de downloads também agrupada (um cartão por playlist ou faixa avulsa).
- Visual (dez/2026): segue o padrão visual (skill `visual-padrao`), cabeçalho com abas (Baixar, Histórico, Configurações). Cores só em `web/src/theme.css`; tema claro/escuro/sistema em `web/src/theme.js`, lembrado no navegador. Etapas 1 a 3 feitas (tema, botões, campos; abas no topo e barra embaixo em tela estreita, estados vazios, busca, aviso rápido; ícones de traço no lugar de emojis, avisos com ícone, editor de preset com X, Esc e abrindo de baixo no celular, animações curtas). Ícones em `web/src/components/Icon.jsx`. Ícone do programa no padrão da família (skill `icone-padrao`, destaque azul): desenho em `build/icone.xaml`, `npm run icon` gera `build/icon.ico` (`scripts/gerar-icone.ps1`, prévia em `build/icone/`); o mesmo desenho em `web/public/icone.svg` é o favicon e a marca do topo.
- Falta: fila persistente, tela de erros melhorada.

**Fase 3:** (a) acesso pela rede local com PWA pro celular; (b) importar playlist do Spotify pela **API oficial** (só nome e artista), buscar cada faixa no YouTube e mostrar tela de conferência (candidato, duração, trocar manualmente) antes de baixar. Sem qualquer tentativa de baixar áudio do Spotify direto.

## Estrutura sugerida

```
downme/
  electron/        # processo principal, janela, auto-update do app
  server/          # Express: index.js (setup e segurança), routes/ (uma por área), lib/ (fila, wrappers yt-dlp/ffmpeg/ffprobe)
    presets/       # JSONs dos presets de fábrica
  web/             # React + Vite
  bin/             # yt-dlp, ffmpeg, ffprobe, runtime JS (não versionar binários)
  docs/
```

## Qualidade

- Testes unitários pro sanitizador de nomes, parser de URL (vídeo, playlist, Mix, youtu.be) e gerador de argumentos do ffmpeg por preset.
- Um teste de integração por preset de áudio: converter um arquivo de exemplo e checar com `ffprobe` que saiu CBR, 44.1 kHz, ID3v2.3 e sem capa (preset de compatibilidade).
- Validar a URL antes de chamar o yt-dlp. Aceitar só hosts do YouTube na fase 1.
- Logs por download guardados em disco (rotacionados).

## Convenções

- Interface em português (BR). Código e commits em inglês, ou como preferir o dono do projeto.
- Mensagens pro usuário leigo: curtas e sem jargão. Termos técnicos só na aba Avançado.
- Antes de implementar algo grande fora desta spec, perguntar.
