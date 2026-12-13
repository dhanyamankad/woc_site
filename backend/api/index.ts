import path from 'node:path';
// Configure bundled asset locations before importing the application/config module.
process.env.FRONTEND_HTML_PATH=path.resolve(process.cwd(),'runtime/index.html');
process.env.FRONTEND_UI_PATH=path.resolve(process.cwd(),'runtime/frontend');
const {createApp}=require('../src/app') as typeof import('../src/app');
export default createApp();
