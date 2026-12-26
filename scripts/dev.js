const {spawn} = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const processes = [
  spawn(process.execPath,['server.js'],{cwd:path.join(root,'backend'),stdio:'inherit',windowsHide:true}),
  spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1'],{cwd:path.join(root,'frontend'),stdio:'inherit',windowsHide:true})
];
let stopping=false;
function stop(code=0) {if(stopping)return;stopping=true;for(const p of processes)p.kill();process.exitCode=code;}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
for(const p of processes){p.on('error',e=>{console.error(e.message);stop(1);});p.on('exit',code=>stop(code||0));}
