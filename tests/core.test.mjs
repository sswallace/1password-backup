import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {FORMAT,buildBackup,openBackup,inspectExport,itemFields,itemAttachments,totp,safeURL,readZipDirectory} from '../src/core.js';
import {fixture,makeZip,fictionalExport} from './fixture.mjs';
const password='fictional passphrase for testing only';
const exportFile=()=>new File([fixture()],'fictional.1pux');
const corrupt=async(blob,offset)=>{const b=new Uint8Array(await blob.arrayBuffer());b[offset]^=1;return new Blob([b]);};

test('realistic 1PUX fields, documents and exact original restoration',async()=>{
  const original=exportFile(),scan=await inspectExport(original);
  assert.equal(scan.itemCount,3);assert.equal(scan.fileCount,1);
  const output=await buildBackup(original,password);const s=await openBackup(output,password);
  assert.equal(s.index.sourceName,'fictional.1pux');assert.deepEqual(s.index.exportData,fictionalExport);
  const item=fictionalExport.accounts[0].vaults[0].items[0];
  assert.equal(itemFields(item).find(x=>x.label==='PIN').secret,true);
  const attachment=itemAttachments(item,s.index.entries)[0];assert.ok(attachment);
  assert.equal(new TextDecoder().decode(await s.attachment(attachment)),'FICTIONAL recovery attachment\n');
  await s.verify();assert.deepEqual(new Uint8Array(await (await s.restore()).arrayBuffer()),new Uint8Array(await original.arrayBuffer()));
  s.lock();await assert.rejects(()=>s.read(0,1),/locked/);assert.equal(s.index,null);
});
test('wrong passwords, tampered ciphertext, headers and truncation fail closed',async()=>{
  const output=await buildBackup(exportFile(),password);
  await assert.rejects(()=>openBackup(output,'wrong passphrase'),/Unable to unlock/);
  await assert.rejects(()=>openBackup(output.slice(0,output.size-1),password),/incomplete/);
  await assert.rejects(()=>openBackup(new Blob(['invalid']),password));
  for(const offset of [8,12,16,24,28,32,48,56,64,100]){
    const damaged=await corrupt(output,offset);await assert.rejects(()=>openBackup(damaged,password));
  }
  const damaged=await corrupt(output,output.size-1);const s=await openBackup(damaged,password);
  await assert.rejects(()=>s.verify(),/authentication/);s.lock();
});
test('every backup uses fresh salts and encryption nonces; metadata is not in plaintext',async()=>{
  const a=await buildBackup(exportFile(),password),b=await buildBackup(exportFile(),password);
  const aa=Buffer.from(await a.arrayBuffer()),bb=Buffer.from(await b.arrayBuffer());
  assert.notDeepEqual(aa,bb);assert.notDeepEqual(aa.subarray(32,56),bb.subarray(32,56));
  for(const secret of ['Example mail','alex@example.test','FICTIONAL-password-only','recovery.txt'])assert.equal(aa.includes(Buffer.from(secret)),false);
  await assert.rejects(()=>buildBackup(exportFile(),'short'),/16 characters/);
});
test('110 MiB original stays binary, retrieves ranges, and restores byte for byte',async()=>{
  const original=new File([fixture(110*1024**2)],'large-fictional.1pux');
  const output=await buildBackup(original,password);assert.ok(output.size<original.size+100000);
  const reads=[];
  const tracked={size:output.size,slice(start,end){reads.push(end-start);return output.slice(start,end);}};
  const s=await openBackup(tracked,password);assert.ok(Math.max(...reads)<65536,'Unlock must only read the small encrypted index');
  const at=FORMAT.chunkSize-10;assert.deepEqual(await s.read(at,at+50),new Uint8Array(await original.slice(at,at+50).arrayBuffer()));
  const restored=await s.restore();
  const hash=async b=>createHash('sha256').update(new Uint8Array(await b.arrayBuffer())).digest('hex');
  assert.equal(await hash(restored),await hash(original));
  assert.ok(Math.max(...reads)<=FORMAT.chunkSize+16);s.lock();
});
test('swapping encrypted blocks is detected',async()=>{
  const original=new File([fixture(9*1024**2)],'blocks.1pux'),output=await buildBackup(original,password);
  const b=new Uint8Array(await output.arrayBuffer()),indexLength=new DataView(b.buffer).getUint32(24,true),start=64+indexLength,n=FORMAT.chunkSize+16;
  const first=b.slice(start,start+n),second=b.slice(start+n,start+2*n);b.set(second,start);b.set(first,start+n);
  const s=await openBackup(new Blob([b]),password);await assert.rejects(()=>s.verify(),/authentication/);s.lock();
});
test('RFC 6238 time-based authenticator vectors',async()=>{
  const b32=b=>{let bits=0,n=0,out='';for(const x of b){n=(n<<8)|x;bits+=8;while(bits>=5){bits-=5;out+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(n>>>bits)&31];}}if(bits)out+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(n<<(5-bits))&31];return out;};
  const vectors=[['SHA1','12345678901234567890','94287082'],['SHA256','12345678901234567890123456789012','46119246'],['SHA512','1234567890123456789012345678901234567890123456789012345678901234','90693936']];
  for(const [alg,secret,expected]of vectors)assert.equal((await totp(`otpauth://totp/Test?secret=${b32(Buffer.from(secret))}&algorithm=${alg}&digits=8`,59000)).code,expected);
  assert.equal((await totp('otpauth://totp/Test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&digits=8',1111111109000)).code,'07081804');
  await assert.rejects(()=>totp('otpauth://hotp/Test?secret=AAAA'),/time-based/);
  await assert.rejects(()=>totp('not-a-base32-secret!'),/Invalid/);
});
test('malformed ZIP archives are rejected',async()=>{
  await assert.rejects(()=>readZipDirectory(new Blob(['not a zip'])),/valid/);
  const bad=makeZip([['export.data','{}'],['export.data','{}'],['export.attributes','{}']]);
  await assert.rejects(()=>readZipDirectory(new Blob([bad])),/Duplicate/);
  const good=fixture(),badCRC=Buffer.from(good);badCRC[badCRC.indexOf(Buffer.from('FICTIONAL'))>=0?badCRC.indexOf(Buffer.from('FICTIONAL')):100]^=1;
  await assert.rejects(()=>inspectExport(new File([badCRC],'broken.1pux')));
});
test('unsafe website schemes are never linked',()=>{
  for(const s of ['javascript:alert(1)','data:text/html,hi','file:///etc/passwd','ftp://example.com'])assert.equal(safeURL(s),null);
  assert.equal(safeURL('https://example.com'),'https://example.com/');
});
test('built HTML embeds all code and enforces correct CSP hashes',async()=>{
  const html=await readFile(new URL('../emergency-viewer.html',import.meta.url),'utf8');
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1],css=html.match(/<style>([\s\S]*?)<\/style>/)[1];
  for(const text of [script,css])assert.ok(html.includes(`sha256-${createHash('sha256').update(text).digest('base64')}`));
  assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=|<link[^>]+href=/i.test(html));
  assert.ok(!/innerHTML\s*=|\beval\(|localStorage|sessionStorage|indexedDB|\bfetch\(/.test(script));
});
