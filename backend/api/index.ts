import fs from 'node:fs';
import path from 'node:path';

const candidates = [
  path.resolve(process.cwd(), 'runtime'),
  path.resolve(process.cwd(), 'backend/runtime'),
  path.resolve(__dirname, '../runtime')
];

const runtime = candidates.find(dir =>
  fs.existsSync(path.join(dir, 'index.html'))
) ?? candidates[0];

console.log('Frontend runtime check:', {
  cwd: process.cwd(),
  runtime,
  htmlExists: fs.existsSync(path.join(runtime, 'index.html')),
  uiExists: fs.existsSync(path.join(runtime, 'frontend'))
});

process.env.FRONTEND_HTML_PATH = path.join(runtime, 'index.html');
process.env.FRONTEND_UI_PATH = path.join(runtime, 'frontend');

const { createApp } = require('../src/app') as typeof import('../src/app');

export default createApp();
