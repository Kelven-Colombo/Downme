// Translates common yt-dlp / ffmpeg failures into short Portuguese messages with a next step.

const RULES = [
  {
    code: 'bot',
    test: /sign in to confirm you.?re not a bot|confirm you are not a bot/i,
    message: 'O YouTube pediu confirmação de que você não é um robô.',
    action: 'Em Configurações, escolha o navegador em que você usa o YouTube (cookies) e tente de novo.',
  },
  {
    code: 'cookies',
    test: /could not copy .*cookie database|failed to decrypt with dpapi|could not find .* cookies database|cookies? .*(locked|permission)/i,
    message: 'Não deu para ler os cookies do navegador escolhido.',
    action: 'Feche o navegador e tente de novo. Se continuar, use o Firefox nas Configurações.',
  },
  {
    code: 'rate-limit',
    test: /HTTP Error 429|too many requests/i,
    message: 'O YouTube limitou os downloads por um tempo.',
    action: 'Espere alguns minutos e tente de novo.',
  },
  {
    code: 'age',
    test: /confirm your age|age[- ]restricted|inappropriate for some users/i,
    message: 'Este vídeo tem restrição de idade.',
    action: 'Escolha nas Configurações um navegador onde você está logado no YouTube e tente de novo.',
  },
  {
    code: 'private',
    test: /private video|video is private/i,
    message: 'Este vídeo é privado.',
    action: 'Só quem publicou pode liberar. Confira o link.',
  },
  {
    code: 'members',
    test: /members[- ]only|join this channel/i,
    message: 'Este vídeo é só para membros do canal.',
    action: 'Não é possível baixar sem ser membro.',
  },
  {
    code: 'region',
    test: /available in your country|blocked it in your country|geo.?restrict/i,
    message: 'Este vídeo está bloqueado na sua região.',
    action: 'Não é possível baixar daqui.',
  },
  {
    code: 'not-started',
    test: /premieres in|live event will begin|is upcoming/i,
    message: 'Este vídeo ainda não foi lançado.',
    action: 'Tente de novo depois que a estreia começar.',
  },
  {
    code: 'unavailable',
    test: /video unavailable|this video is unavailable|has been removed|account .* terminated|does not exist|playlist does not exist/i,
    message: 'Este vídeo não está mais disponível.',
    action: 'Confira o link. O vídeo pode ter sido apagado.',
  },
  {
    code: 'js-runtime',
    test: /javascript runtime|js runtime|n challenge|nsig extraction failed|signature extraction failed/i,
    message: 'O YouTube mudou e o Downme precisa de atualização.',
    action: 'Em Configurações, clique em "Atualizar agora" e tente de novo.',
  },
  {
    code: 'format',
    test: /requested format is not available/i,
    message: 'Não há uma versão deste vídeo no formato escolhido.',
    action: 'Tente outro preset.',
  },
  {
    code: 'network',
    test: /unable to download webpage|getaddrinfo|timed? ?out|connection (reset|refused|aborted)|network is unreachable|urlopen error/i,
    message: 'Falha de conexão com o YouTube.',
    action: 'Confira a internet e tente de novo.',
  },
  {
    code: 'disk',
    test: /no space left|ENOSPC|disk full/i,
    message: 'Não há espaço livre no disco.',
    action: 'Libere espaço ou escolha outra pasta nas Configurações.',
  },
  {
    code: 'missing-binary',
    test: /ENOENT.*(yt-dlp|ffmpeg|ffprobe|deno)|componente não encontrado/i,
    message: 'Um componente do Downme está faltando.',
    action: 'Reinstale o Downme.',
  },
];

export function translateError(text) {
  const s = String(text || '');
  for (const rule of RULES) {
    if (rule.test.test(s)) return { code: rule.code, message: rule.message, action: rule.action };
  }
  return {
    code: 'unknown',
    message: 'Não foi possível baixar este item.',
    action: 'Tente de novo. Se continuar, use "Copiar log" e envie para o suporte.',
  };
}

export function isRateLimit(text) {
  return /HTTP Error 429|too many requests/i.test(String(text || ''));
}
