const os = require('node:os'), path = require('node:path');
const fs=require('fs'),net=require('net'),assert=require('assert/strict');
const elf=path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'olw-reconnect-')), 'f.elf');fs.writeFileSync(elf,'1');
const api={TreeItem:class{},window:{showWarningMessage:console.log},workspace:{getConfiguration:()=>({get:(k,d)=>d})}};
const source=fs.readFileSync('src/extension.ts','utf8')+`
export function launch(port,elf){outputChannel={appendLine:console.log};currentElfPath=elf;startMonitoring(port,3);}
export function stats(){return [link.phase,link.adapter,link.speed,cpuState]}
export {stopMonitoring,writeVariableValue};`;
const js=require("esbuild").buildSync({stdin:{contents:source,loader:'ts',resolveDir:process.cwd()+'/src'},bundle:true,write:false,platform:'node',external:['vscode']}).outputFiles[0].text;
const mod={exports:{}};
new Function('require','module','exports',js)(k=>k==='vscode'?api:require(k),mod,mod.exports);
const x=mod.exports,wait=ms=>new Promise(r=>setTimeout(r,ms));let n=0,peer,cmds='';
const server=net.createServer(s=>{peer=s;n++;s.on('data',d=>{cmds+=d;s.write('OLWP:cmsis-dap\r\nadapter speed: 10000 kHz\r\nOLWS:0:running\r\n')});});
server.listen(0,'127.0.0.1',async()=>{
 const p=server.address().port;x.launch(p,elf);await wait(100);peer.end();await wait(700);
 assert.equal(n,2);assert.deepEqual(x.stats(),['online','cmsis-dap',10000,'running']);
 peer.destroy();await wait(70);x.stopMonitoring();await wait(1150);assert.equal(n,2);
 x.launch(p,elf);await wait(100);fs.appendFileSync(elf,'2');assert.equal(x.writeVariableValue({expr:'v',address:'0x20000000',size:4,type:'float'},'3'),false);assert.equal(x.stats()[0],'stale');assert(!cmds.includes('mww'));server.close();fs.rmSync(path.dirname(elf),{recursive:true,force:true});console.log('RECONNECT PASS');
});
