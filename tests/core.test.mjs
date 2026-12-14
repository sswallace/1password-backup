import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {openExport,inspectExport,itemFields,itemAttachments,attachmentName,totp,safeURL,readZipDirectory} from '../src/core.js';
import {fixture,makeZip,fictionalExport} from './fixture.mjs';
const exportFile=()=>new File([fixture()],'fictional.1pux');

test('native 1PUX opens directly with fields and attachments, without modifying its source',async()=>{
  const original=exportFile(),before=new Uint8Array(await original.arrayBuffer()),s=await openExport(original);
  try{
    assert.equal(s.index.itemCount,3);assert.equal(s.index.fileCount,1);
    assert.equal(s.index.sourceName,'fictional.1pux');assert.deepEqual(s.index.exportData,fictionalExport);
    const item=s.index.exportData.accounts[0].vaults[0].items[0];
    assert.equal(itemFields(item).find(x=>x.label==='PIN').secret,true);
    const attachment=itemAttachments(item,s.index.entries)[0];assert.ok(attachment);
    assert.equal(new TextDecoder().decode(await s.attachment(attachment)),'FICTIONAL recovery attachment\n');
    assert.deepEqual(new Uint8Array(await original.arrayBuffer()),before);
    s.close();assert.equal(s.index,null);
    await assert.rejects(()=>s.read(0,1),/closed/);await assert.rejects(()=>s.attachment(attachment),/closed/);
  }finally{s.close();}
});
test('110 MiB exports open using metadata reads and retrieve only requested attachment ranges',async()=>{
  const original=new File([fixture(110*1024**2)],'large-fictional.1pux'),reads=[];
  const tracked={name:original.name,size:original.size,slice(start,end){reads.push([start,end]);return original.slice(start,end);}};
  const s=await openExport(tracked);
  try{
    assert.ok(reads.reduce((sum,[a,b])=>sum+b-a,0)<100000,'Opening must not read the large attachment');
    const at=4*1024**2-10;assert.deepEqual(await s.read(at,at+50),new Uint8Array(await original.slice(at,at+50).arrayBuffer()));
    reads.length=0;
    const entry=itemAttachments(s.index.exportData.accounts[0].vaults[0].items[0],s.index.entries)[0];
    assert.equal(new TextDecoder().decode(await s.attachment(entry)),'FICTIONAL recovery attachment\n');
    assert.ok(reads.reduce((sum,[a,b])=>sum+b-a,0)<1024,'A small attachment must not load the rest of the export');
  }finally{s.close();}
});
test('closing an export during a pending read rejects and clears the returned bytes',async()=>{
  const original=exportFile();let pause=false,finish,returned;
  const tracked={size:original.size,slice(a,b){
    const part=original.slice(a,b);
    return pause?{arrayBuffer:()=>new Promise(resolve=>{finish=async()=>{returned=await part.arrayBuffer();resolve(returned);};})}:part;
  }};
  const s=await openExport(tracked);pause=true;
  const pending=s.read(0,30),rejected=assert.rejects(pending,/closed/);s.close();await finish();await rejected;
  assert.ok(new Uint8Array(returned).every(b=>b===0));
});
test('non-native files and unsupported export versions have explicit errors',async()=>{
  await assert.rejects(()=>openExport(new File(['legacy'],'old.vault')),/original .1pux/);
  const source=makeZip([['export.attributes',JSON.stringify({version:99})],['export.data',JSON.stringify(fictionalExport)]]);
  await assert.rejects(()=>openExport(new File([source],'unsupported.1pux')),/version 3/);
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
  for(const name of ['export.data','export.attributes']){
    const bad=makeZip([['export.data','{}'],['export.attributes','{}'],[name,'{}']]);
    await assert.rejects(()=>readZipDirectory(new Blob([bad])),/Duplicate 1Password account-data/);
  }
  for(const name of ['', 'files/invalid\0name.txt']){
    const bad=makeZip([['export.data','{}'],['export.attributes','{}'],[name,'fictional']]);
    await assert.rejects(()=>readZipDirectory(new Blob([bad])),/Invalid ZIP entry name/);
  }
  const good=fixture(),badCRC=Buffer.from(good);badCRC[badCRC.indexOf(Buffer.from('FICTIONAL'))>=0?badCRC.indexOf(Buffer.from('FICTIONAL')):100]^=1;
  await assert.rejects(()=>inspectExport(new File([badCRC],'broken.1pux')));
});
test('repeated attachment and directory names preserve every entry',async()=>{
  const first='FICTIONAL recovery attachment\n',different='DIFFERENT fictional attachment\n';
  const source=makeZip([
    ['export.attributes',JSON.stringify({version:3,createdAt:1797200000})],
    ['export.data',JSON.stringify(fictionalExport)],
    ['files/','',0],['files/','',0],
    ['files/doc1___recovery.txt',first,8],
    ['files/doc1___recovery.txt',first,0],
    ['files/doc1___recovery.txt',different,8],
    ['files/icon1___custom.png',Buffer.from([137,80,78,71]),0],
    ['files/icon1___custom.png',Buffer.from([137,80,78,71]),8]
  ]);
  const original=new File([source],'duplicates-fictional.1pux');
  const inspected=await inspectExport(original);assert.equal(inspected.itemCount,3);assert.equal(inspected.fileCount,5);
  const s=await openExport(original);
  try{
    assert.equal(s.index.entries.length,9);
    const item=fictionalExport.accounts[0].vaults[0].items[0];
    const matches=itemAttachments(item,s.index.entries);
    assert.equal(matches.length,3);assert.equal(new Set(matches.map(e=>e.offset)).size,3);
    assert.deepEqual(matches.map(attachmentName),['recovery (entry 1 of 3).txt','recovery (entry 2 of 3).txt','recovery (entry 3 of 3).txt']);
    const contents=[];for(const entry of matches)contents.push(new TextDecoder().decode(await s.attachment(entry)));
    assert.deepEqual(contents,[first,first,different]);
    for(const entry of s.index.entries.filter(e=>e.name==='files/icon1___custom.png'))assert.deepEqual(await s.attachment(entry),new Uint8Array([137,80,78,71]));
  }finally{s.close();}
});
test('two-underscore exports link files to their items and preserve duplicate attachments',async()=>{
  const source=makeZip([
    ['export.attributes',JSON.stringify({version:3,createdAt:1797200000})],
    ['export.data',JSON.stringify(fictionalExport)],
    ['files/doc1__recovery.txt','FICTIONAL first copy'],
    ['files/doc1__recovery.txt','FICTIONAL second copy'],
    ['files/doc10__recovery.txt','Unrelated longer document ID'],
    ['files/unrelated__recovery.txt','Unrelated same filename'],
    ['files/doc1_other.txt','Unrelated ID prefix without a delimiter'],
    ['files/doc1__folder/','',0]
  ]);
  const s=await openExport(new File([source],'fictional-two-underscore.1pux'));
  try{
    const [login,document,unrelated]=s.index.exportData.accounts[0].vaults[0].items;
    const attached=itemAttachments(login,s.index.entries);
    assert.equal(attached.length,2);
    assert.deepEqual(itemAttachments(document,s.index.entries),attached);
    assert.deepEqual(itemAttachments(unrelated,s.index.entries),[]);
    assert.deepEqual(attached.map(attachmentName),['recovery (entry 1 of 2).txt','recovery (entry 2 of 2).txt']);
    const contents=[];for(const entry of attached)contents.push(new TextDecoder().decode(await s.attachment(entry)));
    assert.deepEqual(contents,['FICTIONAL first copy','FICTIONAL second copy']);
  }finally{s.close();}
});
test('attachment matching supports both delimiters and ID-only names without guessing ownership',()=>{
  const item={details:{sections:[{fields:[{value:{file:{documentId:'doc1',fileName:'card.png'}}}]}]}};
  const names=['files/doc1__card.png','files/doc1___card.png','files/doc1','files/doc10__card.png','other/doc1__card.png','files/another__card.png','files/doc1__folder/'];
  const entries=names.map(name=>({name}));
  assert.deepEqual(itemAttachments(item,entries),entries.slice(0,3));
  assert.deepEqual(entries.slice(0,3).map(attachmentName),['card.png','card.png','doc1']);
  assert.deepEqual(itemAttachments({details:{documentAttributes:{documentID:'doc1'}}},entries),entries.slice(0,3));
  assert.deepEqual(itemAttachments({details:{documentAttributes:{documentId:''}}},entries),[]);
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
  assert.ok(html.includes('img-src data: blob:;'));assert.ok(html.includes("object-src 'none'"));
  assert.ok(!/innerHTML\s*=|\beval\(|localStorage|sessionStorage|indexedDB|\bfetch\(/.test(script));
});

test('the simplified interface has complete bindings and no backup-creation controls',async()=>{
  const [html,app]=await Promise.all(['../src/page.html','../src/app.js'].map(path=>readFile(new URL(path,import.meta.url),'utf8')));
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
  for(const match of app.matchAll(/\$\('([^']+)'\)|show\('([^']+)'/g))assert.ok(ids.has(match[1]||match[2]),`Missing UI element: ${match[1]||match[2]}`);
  assert.ok(html.includes('accept=".1pux"'));
  assert.ok(!/type="password"|Create.*backup|Unlock|restore-confirm|build-form/.test(html));
  assert.ok(!/buildBackup|openBackup|lockVault/.test(app));
});
