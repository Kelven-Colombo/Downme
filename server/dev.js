// Standalone server for development: `npm run dev` runs this plus Vite on port 5173.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './index.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.DOWNME_PORT || 5175);

const srv = await createServer({
  port,
  dataDir: process.env.DOWNME_DATA || path.join(root, '.dev-data'),
  extraOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
});
console.log(`Downme server em ${srv.url}`);
