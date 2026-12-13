// Optional end-to-end test using an isolated Chromium process and synthetic data.
import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile,readdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const output=join(root,'test-output');await mkdir(output,{recursive:true});
const temp=await mkdtemp(join(tmpdir(),'emergency-vault-test-'));
const downloads=join(temp,'downloads');await mkdir(downloads);
const original=join(temp,'fictional-large.1pux');await writeFile(original,fixture(110*1024**2));
const chrome=process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const proc=spawn(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run',`--user-data-dir=${join(temp,'profile')}`,'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','pipe','pipe','pipe']});
let id=0,buf='',stderr='',sid;const pending=new Map(),errors=[],requests=[];
proc.stderr.on('data',d=>{stderr+=d.toString();});
proc.stdio[4].on('data',d=>{
  buf+=d.toString();for(;;){const pos=buf.indexOf('\0');if(pos<0)break;const line=buf.slice(0,pos);buf=buf.slice(pos+1);if(!line)continue;const msg=JSON.parse(line);
    if(msg.id){const p=pending.get(msg.id);if(p){pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(new Error(JSON.stringify(msg.error))):p.resolve(msg.result);}}
    else if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails);
    else if(msg.method==='Log.entryAdded'&&msg.params.entry.level==='error')errors.push(msg.params.entry.text);
    else if(msg.method==='Network.requestWillBeSent')requests.push(msg.params.request.url);
  }
});
proc.on('exit',code=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error(`Chrome exited ${code}: ${stderr.slice(-2000)}`));}pending.clear();});
function send(method,params={},sessionId=sid){return new Promise((resolve,reject)=>{const n=++id;const timer=setTimeout(()=>{pending.delete(n);reject(new Error(`CDP timed out: ${method}`));},60000);pending.set(n,{resolve,reject,timer});proc.stdio[3].write(JSON.stringify({id:n,method,params,...(sessionId?{sessionId}:{})})+'\0');});}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,description,timeout=45000){const start=Date.now();for(;;){if(await fn())return;if(Date.now()-start>timeout)throw new Error(`Timed out: ${description}. Status: ${await evaluate('document.getElementById("status")?.textContent')}`);await pause(100);}}
async function setFile(selector,path){const {root:doc}=await send('DOM.getDocument');const {nodeId}=await send('DOM.querySelector',{nodeId:doc.nodeId,selector});await send('DOM.setFileInputFiles',{nodeId,files:[path]});}
async function screenshot(name){const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(output,name),Buffer.from(data,'base64'));}
const password='fictional browser test passphrase only';
try{
  const {targetId}=await send('Target.createTarget',{url:'about:blank'},undefined);
  ({sessionId:sid}=await send('Target.attachToTarget',{targetId,flatten:true},undefined));
  for(const method of ['Page.enable','Runtime.enable','Log.enable','Network.enable'])await send(method);
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads},undefined);
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:pathToFileURL(join(root,'emergency-viewer.html')).href});
  await until(()=>evaluate('typeof document.getElementById("build-tab")?.onclick === "function"'),'app initialization');
  await screenshot('welcome.png');
  await evaluate('document.getElementById("build-tab").click()');
  await setFile('#export-file',original);
  await evaluate(`document.getElementById('build-password').value=${JSON.stringify(password)};document.getElementById('confirm-password').value=${JSON.stringify(password)};document.getElementById('build-form').requestSubmit()`);
  await until(()=>evaluate('!document.getElementById("created").hidden'),'110 MiB browser build');
  console.log('PASS: created and verified a synthetic 110 MiB export in Chrome');
  await evaluate('document.getElementById("download-backup").click()');
  let vault;
  await until(async()=>{vault=(await readdir(downloads)).find(x=>x.endsWith('.vault'));return !!vault;},'backup download');
  await evaluate('document.getElementById("open-created").click()');
  // Test the just-created fallback without a second file selection.
  await evaluate(`document.getElementById('open-password').value='wrong passphrase';document.getElementById('open-form').requestSubmit()`);
  await until(()=>evaluate('document.getElementById("status").textContent.includes("Unable to unlock")'),'wrong password rejection');
  await setFile('#backup-file',join(downloads,vault));
  await evaluate(`document.getElementById('open-password').value=${JSON.stringify(password)};document.getElementById('open-form').requestSubmit()`);
  await until(()=>evaluate('!document.getElementById("workspace").hidden'),'unlock downloaded backup');
  assert.equal(await evaluate('document.querySelectorAll(".item-button").length'),2);
  await evaluate(`document.getElementById('search').value='alex@example.test';document.getElementById('search').dispatchEvent(new Event('input'))`);
  assert.equal(await evaluate('document.querySelectorAll(".item-button").length'),1);
  await evaluate('document.querySelector(".item-button").click()');
  assert.equal(await evaluate('document.querySelector("#detail img")===null'),true);
  assert.equal(await evaluate('document.getElementById("detail").textContent.includes("FICTIONAL-password-only")'),false);
  await evaluate(`Array.from(document.querySelectorAll('#detail button')).find(b=>b.textContent==='Reveal').click()`);
  assert.equal(await evaluate('document.getElementById("detail").textContent.includes("FICTIONAL-password-only")'),true);
  await evaluate(`Array.from(document.querySelectorAll('#detail button')).find(b=>b.textContent==='Show code').click()`);
  await until(()=>evaluate('/^\\d{8}$/.test(document.querySelector(".otp").textContent)'),'TOTP display');
  await screenshot('unlocked-fictional.png');
  await evaluate(`document.querySelector('#detail .file-row button').click()`);
  await until(async()=>{try{return (await readFile(join(downloads,'recovery.txt'),'utf8'))==='FICTIONAL recovery attachment\n';}catch{return false;}},'attachment download');
  console.log('PASS: wrong password, search, reveal, safe text rendering, TOTP and attachment download');
  await evaluate('document.getElementById("restore-confirm").click();document.getElementById("restore").click()');
  await until(async()=>{try{await readFile(join(downloads,'fictional-large.1pux'));return true;}catch{return false;}},'full export download');
  const hash=b=>createHash('sha256').update(b).digest('hex');
  assert.equal(hash(await readFile(original)),hash(await readFile(join(downloads,'fictional-large.1pux'))));
  await evaluate('document.getElementById("lock").click()');
  assert.equal(await evaluate('document.getElementById("workspace").hidden && !document.body.textContent.includes("FICTIONAL-password-only")'),true);
  // Capture a narrow layout, and prove saving the viewer excludes decrypted data.
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await screenshot('narrow.png');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'),true);
  await evaluate('document.getElementById("save-viewer").click()');
  await until(async()=>{try{return (await readFile(join(downloads,'emergency-viewer.html'),'utf8')).includes('Emergency Vault');}catch{return false;}},'viewer download');
  const saved=await readFile(join(downloads,'emergency-viewer.html'),'utf8');assert.equal(saved.includes('FICTIONAL-password-only'),false);
  await send('Page.navigate',{url:pathToFileURL(join(downloads,'emergency-viewer.html')).href});
  await until(()=>evaluate('typeof document.getElementById("build-tab")?.onclick === "function"'),'saved viewer initialization');
  assert.deepEqual(errors,[]);assert.equal(requests.filter(url=>/^https?:/.test(url)).length,0);
  console.log('PASS: exact original restoration, lock clears UI, narrow layout, saved viewer works, no HTTP requests or browser errors');
  await writeFile(join(output,'browser-results.json'),JSON.stringify({browser:await send('Browser.getVersion',{},undefined),passed:true,syntheticOriginalBytes:(await readFile(original)).length,screenshots:['welcome.png','unlocked-fictional.png','narrow.png'],externalRequests:0},null,2));
}finally{
  proc.kill('SIGTERM');
  await pause(500);
  await rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
