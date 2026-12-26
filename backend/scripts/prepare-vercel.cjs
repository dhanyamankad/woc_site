const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const repo=path.dirname(root);
const source=path.join(repo,'index.html');
const ui=path.join(repo,'frontend');
if(!fs.existsSync(source))throw new Error('Commit the repository root index.html before deploying.');
const runtime=path.join(root,'runtime');
fs.mkdirSync(runtime,{recursive:true});
fs.cpSync(ui,path.join(runtime,'frontend'),{recursive:true});
const pdfBuild=path.join(root,'node_modules','pdfmake','build');
fs.copyFileSync(
    path.join(pdfBuild,'pdfmake.min.js'),
    path.join(runtime,'frontend','admin-pdfmake.js')
);
fs.copyFileSync(
    path.join(pdfBuild,'vfs_fonts.js'),
    path.join(runtime,'frontend','admin-pdf-fonts.js')
);
fs.copyFileSync(source,path.join(runtime,'index.html'));
const {upgradeRegistrationFrontend}=require('../dist/utils/registrationFrontend');
const {upgradeMobileFrontend}=require('../dist/utils/mobileFrontend');
const html=upgradeMobileFrontend(upgradeRegistrationFrontend(fs.readFileSync(source,'utf8')));
const bytes=Buffer.byteLength(html)+4096;
if(bytes>4400000)throw new Error('HTML approaches Vercel response limit. Externalize embedded assets before deploying.');
fs.mkdirSync(path.join(root,'public'),{recursive:true});
console.log('Vercel bundle ready; estimated HTML response bytes:',bytes);
fs.writeFileSync(path.join(root,'public','deployment.txt'),'MSTC Winter of Code 9');
