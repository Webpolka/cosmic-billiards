import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 9444;
const APP = 'http://localhost:4173/';
const chrome = spawn('google-chrome', ['--headless=new','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--mute-audio',`--remote-debugging-port=${PORT}`,'--window-size=1440,900', APP], {stdio:['ignore','ignore','ignore']});
let wsUrl;
for (let i=0;i<80;i++){ try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); const t = await r.json(); const p = t.find(x=>x.type==='page'); if (p) { wsUrl = p.webSocketDebuggerUrl; break; } } catch {} await sleep(150); }
const ws = new WebSocket(wsUrl);
await new Promise(r => ws.addEventListener('open', r, {once:true}));
let id=1; const pending=new Map();
ws.addEventListener('message', e=>{ const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){pending.get(m.id)(m.result);pending.delete(m.id);} });
const send=(method,params={})=>new Promise(res=>{const i=id++;pending.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
await send('Page.enable'); await send('Runtime.enable');
await sleep(1600);
async function shot(name, script){ if(script) await send('Runtime.evaluate',{expression:script,awaitPromise:true}); await sleep(900); const r=await send('Page.captureScreenshot',{format:'png'}); writeFileSync(`docs/${name}.png`, Buffer.from(r.data,'base64')); console.log('saved', name); }
await shot('menu');
await send('Runtime.evaluate',{expression:'document.getElementById("btn-campaign").click()'});
await shot('levels');
await send('Runtime.evaluate',{expression:'document.getElementById("btn-levels-back").click()'});
await sleep(400);
await send('Runtime.evaluate',{expression:'document.getElementById("btn-settings").click()'});
await shot('settings');
await send('Runtime.evaluate',{expression:'document.getElementById("btn-settings-done").click()'});
await send('Runtime.evaluate',{expression:'window.__cosmicBilliards.startLevel(1)'});
await shot('game1', `(async()=>{const s=window.__cosmicBilliards.state.session; s.setAim({x:s.cue.x+500,y:s.cue.y-60}); await new Promise(r=>setTimeout(r,200));})()`);
await send('Runtime.evaluate',{expression:'window.__cosmicBilliards.startLevel(8)'});
await shot('game8');
await send('Runtime.evaluate',{expression:'window.__cosmicBilliards.startLevel(10)'});
await shot('game10');
ws.close(); chrome.kill('SIGKILL');
process.exit(0);
