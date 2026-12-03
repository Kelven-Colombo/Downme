// Downloads yt-dlp, ffmpeg/ffprobe and deno into bin/ (Windows x64). Run: npm run fetch-bins
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'bin');
const tmp = path.join(bin, '.tmp');
const force = process.argv.includes('--force');

const SOURCES = {
  ytdlp: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
  ffmpeg: 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
  deno: 'https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip',
};

async function download(url, dest) {
  console.log(`Baixando ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

function unzip(zip, dest) {
  fs.mkdirSync(dest, { recursive: true });
  // Windows 10+ ships bsdtar, which reads zip files. Call it by full path: in Git Bash, plain
  // "tar" is GNU tar, which can't read zip.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const r = spawnSync(tar, ['-xf', zip, '-C', dest], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`Falha ao extrair ${zip}`);
}

function findFile(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findFile(full, name);
      if (hit) return hit;
    } else if (entry.name.toLowerCase() === name) return full;
  }
  return null;
}

const need = (name) => force || !fs.existsSync(path.join(bin, name));

fs.mkdirSync(tmp, { recursive: true });
try {
  if (need('yt-dlp.exe')) await download(SOURCES.ytdlp, path.join(bin, 'yt-dlp.exe'));

  if (need('ffmpeg.exe') || need('ffprobe.exe')) {
    const zip = path.join(tmp, 'ffmpeg.zip');
    await download(SOURCES.ffmpeg, zip);
    unzip(zip, path.join(tmp, 'ffmpeg'));
    for (const exe of ['ffmpeg.exe', 'ffprobe.exe']) {
      fs.copyFileSync(findFile(path.join(tmp, 'ffmpeg'), exe), path.join(bin, exe));
    }
  }

  if (need('deno.exe')) {
    const zip = path.join(tmp, 'deno.zip');
    await download(SOURCES.deno, zip);
    unzip(zip, path.join(tmp, 'deno'));
    fs.copyFileSync(findFile(path.join(tmp, 'deno'), 'deno.exe'), path.join(bin, 'deno.exe'));
  }
  console.log('Pronto. Binários em', bin);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
