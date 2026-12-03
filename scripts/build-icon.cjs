// Builds build/icon.ico (and build/icon.svg as reference) from the app's brand mark:
// blue gradient rounded square with the white download arrow, same as the header.
// Run: npm run icon   (renders each size with Electron, so small sizes stay sharp)
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'build');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const ARROW = 'M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14';

/** Small icons get less margin and a thicker stroke, so the arrow stays readable. */
function svg(size) {
  const small = size <= 32;
  const inset = small ? 0 : 0.03 * size;
  const side = size - 2 * inset;
  const radius = side * (small ? 0.22 : 0.23);
  const scale = (side * (small ? 0.72 : 0.62)) / 16; // arrow is ~16 units tall incl. stroke
  const stroke = small ? 2.6 : 2.1;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3668D6"/><stop offset="1" stop-color="#2753B8"/>
    </linearGradient>
    <linearGradient id="l" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.22"/><stop offset="0.55" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="${inset}" y="${inset}" width="${side}" height="${side}" rx="${radius}" fill="url(#g)"/>
  <rect x="${inset}" y="${inset}" width="${side}" height="${side}" rx="${radius}" fill="url(#l)"/>
  <g transform="translate(${size / 2} ${size / 2}) scale(${scale}) translate(-12 -11.5)" fill="none" stroke="#fff"
     stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"><path d="${ARROW}"/></g>
</svg>`;
}

/** ICO with PNG entries (Windows Vista and later). */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2);
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  // One window; each size is drawn in its top-left corner and captured.
  const win = new BrowserWindow({
    width: 256,
    height: 256,
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  await win.loadURL('data:text/html,<body style="margin:0;background:transparent;overflow:hidden"></body>');
  const pngs = [];
  for (const size of SIZES) {
    await win.webContents.executeJavaScript(`document.body.innerHTML = ${JSON.stringify(svg(size))}; 1`);
    await new Promise((r) => setTimeout(r, 200));
    let img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    if (img.getSize().width !== size) img = img.resize({ width: size, height: size, quality: 'best' });
    pngs.push({ size, data: img.toPNG() });
    if (size === 256) fs.writeFileSync(path.join(OUT, 'icon.png'), img.toPNG());
  }
  win.destroy();
  fs.writeFileSync(path.join(OUT, 'icon.svg'), svg(256));
  fs.writeFileSync(path.join(OUT, 'icon.ico'), ico(pngs));
  console.log(`build/icon.ico: ${pngs.map((p) => p.size).join(', ')} px`);
  app.quit();
});
