const os = require('node:os'), path = require('node:path');
const fs=require('fs'),net=require('net'),assert=require('assert/strict');
const ws=fs.mkdtempSync(path.join(os.tmpdir(), 'olw-parallel-'));
const vars=Array.from({length:10},(_,n)=>({name:'INS.v'+n,type:'float',size:4,addr:'0x'+(0x20000000+4*n).toString(16)}));
fs.mkdirSync(ws+'/.openocd-live-watch');
fs.writeFileSync(ws+'/.openocd-live-watch/rtt-watch.json',JSON.stringify({variables:vars}));
const api={TreeItem:class{},workspace:{workspaceFolders:[{uri:{fsPath:ws}}],getConfiguration:()=>({get:(k,d)=>k==='rtt.enabled'?false:d})}};
const source=fs.readFileSync('src/extension.ts','utf8')+`
export function launch(port,dataPort,vars){
 outputChannel={appendLine:console.log};
 liveWatchProvider={refreshValues(){}};
 watchList=vars.map(x=>({...x,expr:x.name,address:x.addr}));
 watchList.push({...watchList[0],expr:'tick',address:'0x20000100'});
 watchList.push({expr:'folded',isExpandable:true,children:[{...watchList[0],expr:'hidden',address:'0x20000200'}]});
 for (const v of vars) waveformVars.add(v.name);
 waveformPanel={webview:{postMessage:()=>true}}; waveformWebviewReady=true;
 startMonitoring(port,2); tryConnectRTTServer(dataPort);
}
export function snapshot(){return {values:watchList.map(v=>v.value),factor:pollBudget.factor,lost:link.lost,frames:link.received,mode:activePollingMode}}
export function toggle(active,exclusive=false){concurrentWatch=!exclusive;waveformPaused=!active;updateWaveformTransportMode('test');}
export function edit(){return writeVariableValue(watchList[0],'3.5')}
export {stopMonitoring};`;
const js=require('esbuild').buildSync({stdin:{contents:source,loader:'ts',resolveDir:process.cwd()+'/src'},bundle:true,write:false,platform:'node',external:['vscode']}).outputFiles[0].text;
const mod={exports:{}};
new Function('require','module','exports',js)(k=>k==='vscode'?api:require(k),mod,mod.exports);
const x=mod.exports,wait=ms=>new Promise(r=>setTimeout(r,ms));
let q=0,reads=[],sent=0,edit=false,peer,streams=0;
const stream=net.createServer(s=>{peer=s;streams++;s.on('error',()=>{})});
const server=net.createServer(s=>{
 let buf='';
 s.on('data',b=>{
  buf+=b;const lines=buf.split('\n');buf=lines.pop();
  for(const line of lines){
   if(line.includes('OLWS:')) s.write('OLWS:0:running\r\n');
   if(line.includes('mww 0x20000000 0x40600000'))edit=true;
   const m=line.match(/olw_n\} \{([^}]+)\}.*OLWR(\d+)/);if(!m)continue;
   const parts=m[1].split(' ');q++;
   for(let i=0;i<parts.length;i+=2){
    reads.push(parts[i]);
    s.write('OLWR'+m[2]+':'+parts[i]+':'+Array(+parts[i+1]).fill('0x3f800000').join(' ')+'\r\n');
   }
  }
 });
});
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r(s.address().port)));
(async()=>{
 x.launch(await listen(server),await listen(stream),vars);
 await wait(60);
 const start=performance.now();
 const timer=setInterval(()=>{
  if(!peer||peer.destroyed)return;
  const count=Math.min(200,Math.floor(performance.now()-start)-sent);
  if(count<=0)return;
  const data=Buffer.alloc(56*count);
  for(let n=0;n<count;n++){
   const offset=56*n;sent++;
   data.write('LWB1',offset);data.writeUInt32LE(sent,offset+4);
   data.writeUInt32LE(sent*1000,offset+8);data.writeUInt32LE(1023,offset+12);
   for(let i=0;i<10;i++)data.writeFloatLE(sent+i,offset+16+4*i);
  }
  peer.write(data);
 },10);
 await wait(500);reads=[];
 await wait(10000);
 const snap=x.snapshot();console.log({snap,sent,q});
 assert(snap.frames>9500&&snap.lost===0&&snap.mode==='batch');
 assert(+snap.values[0]>9700&&+snap.values[9]===+snap.values[0]+9);
 assert.equal(+snap.values[10],1);
 assert(reads.length>=70&&reads.every(a=>a==='0x20000100'));
 assert(x.edit());await wait(90);assert(edit);
 x.toggle(true,true);await wait(100);assert.equal(x.snapshot().mode,undefined);
 x.toggle(true);await wait(200);assert.equal(x.snapshot().mode,'batch');
 peer.destroy();await wait(850);assert.equal(streams,2);
 clearInterval(timer);reads=[];await wait(650);assert(reads.includes('0x20000000'));assert.equal(+x.snapshot().values[0],1);
 x.toggle(false);assert.equal(x.snapshot().mode,'batch');
 x.stopMonitoring();stream.close();server.close();
 fs.rmSync(ws,{recursive:true,force:true});console.log('PARALLEL PASS');
})().catch(e=>{console.error(e);process.exit(1)});
