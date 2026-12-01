// One log file per download, kept on disk and rotated so the folder never grows forever.
import fs from 'node:fs';
import path from 'node:path';

const KEEP_FILES = 300;

export class JobLog {
  constructor(dir, jobId) {
    this.dir = dir;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.file = path.join(dir, `${stamp}_${jobId}.log`);
    this.lines = [];
  }

  add(line) {
    const entry = `${new Date().toISOString()} ${line}`;
    this.lines.push(entry);
    if (this.lines.length > 2000) this.lines.splice(0, 500);
  }

  text() {
    return this.lines.join('\n');
  }

  save() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.file, this.text() + '\n', 'utf8');
    } catch {
      // Logging must never break a download.
    }
  }
}

export function rotateLogs(dir, keep = KEEP_FILES) {
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.log')).sort();
    for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(dir, f), { force: true });
  } catch {
    // Folder may not exist yet.
  }
}
