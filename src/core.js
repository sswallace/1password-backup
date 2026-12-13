/* Browser and Node-compatible core. No network or storage APIs. */
export const FORMAT = Object.freeze({magic: '1PVLT001', headerSize: 64,
  iterations: 600000, chunkSize: 4 * 1024 * 1024,
  maxSource: 2 * 1024 ** 3, maxIndex: 64 * 1024 ** 2});
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', {fatal: true});
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const concat = (...parts) => { const b = new Uint8Array(parts.reduce((n,p) => n + p.length, 0)); let o = 0; for (const p of parts) { b.set(p,o); o += p.length; } return b; };
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
async function bytes(blob, start, end) {
  assert(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end >= start && end <= blob.size, 'File range is invalid or truncated.');
  const b = new Uint8Array(await blob.slice(start, end).arrayBuffer());
  assert(b.length === end - start, 'Could not read the complete file.');
  return b;
}
export function safeName(name) { return String(name || 'download').replace(/[\\/\x00-\x1f\x7f]/g, '_').slice(0, 180) || 'download'; }
export function safeURL(value) {
  try { const u = new URL(String(value)); return ['https:', 'http:'].includes(u.protocol) ? u.href : null; }
  catch { return null; }
}

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(b) { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// Only read the ZIP directory and requested entries; never inflate all attachments.
export async function readZipDirectory(blob) {
  assert(blob.size >= 22 && blob.size <= FORMAT.maxSource, 'Choose a valid 1PUX file no larger than 2 GiB.');
  const tailStart = Math.max(0, blob.size - 65557);
  const tail = await bytes(blob, tailStart, blob.size), tv = view(tail);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50 && i + 22 + tv.getUint16(i + 20, true) === tail.length) { e = i; break; }
  }
  assert(e >= 0, 'Not a supported ZIP/1PUX file.');
  assert(tv.getUint16(e + 4, true) === 0 && tv.getUint16(e + 6, true) === 0, 'Split ZIP archives are not supported.');
  const count = tv.getUint16(e + 10, true), size = tv.getUint32(e + 12, true), start = tv.getUint32(e + 16, true);
  assert(count !== 65535 && size !== 0xffffffff && start !== 0xffffffff, 'ZIP64 archives are not supported in this version.');
  assert(count === tv.getUint16(e + 8, true) && size <= FORMAT.maxIndex && start + size <= tailStart + e, 'Invalid ZIP directory.');
  const directory = await bytes(blob, start, start + size), dv = view(directory);
  const entries = [], names = new Set(); let p = 0;
  for (let i = 0; i < count; i++) {
    assert(p + 46 <= directory.length && dv.getUint32(p, true) === 0x02014b50, 'Invalid ZIP entry.');
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const compressed = dv.getUint32(p + 20, true), uncompressed = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    assert(p + 46 + nl + xl + cl <= directory.length, 'Truncated ZIP entry.');
    assert(!(flags & 1) && !(flags & 64) && [0, 8].includes(method), 'Unsupported ZIP encryption or compression.');
    assert(compressed !== 0xffffffff && uncompressed !== 0xffffffff && offset !== 0xffffffff && dv.getUint16(p + 34, true) === 0, 'ZIP64 or split entries are not supported.');
    const name = dec.decode(directory.subarray(p + 46, p + 46 + nl));
    assert(!name.includes('\0') && !names.has(name), 'Duplicate or invalid ZIP entry name.'); names.add(name);
    assert(offset + 30 <= start, 'Invalid ZIP entry offset.');
    entries.push({name, method, flags, compressed, uncompressed, offset, crc: dv.getUint32(p + 16, true)});
    p += 46 + nl + xl + cl;
  }
  assert(p === directory.length, 'Unexpected ZIP directory data.');
  assert(names.has('export.data') && names.has('export.attributes'), 'This archive does not contain a 1Password export.');
  return entries;
}

export async function extractEntry(read, entry, sourceSize, limit = 256 * 1024 ** 2) {
  assert(entry && Number.isSafeInteger(entry.offset) && entry.offset >= 0 && entry.uncompressed <= limit, 'Attachment is too large to open here, or its entry is invalid. Restore the original export instead.');
  const h = await read(entry.offset, entry.offset + 30), v = view(h);
  assert(v.getUint32(0, true) === 0x04034b50 && v.getUint16(8, true) === entry.method, 'Invalid ZIP local header.');
  assert(!(v.getUint16(6, true) & 1), 'Encrypted ZIP entries are unsupported.');
  const nl = v.getUint16(26, true), xl = v.getUint16(28, true);
  const name = dec.decode(await read(entry.offset + 30, entry.offset + 30 + nl));
  assert(name === entry.name, 'ZIP entry name mismatch.');
  const start = entry.offset + 30 + nl + xl, end = start + entry.compressed;
  assert(end <= sourceSize, 'Truncated ZIP content.');
  const compressed = await read(start, end); let plain;
  if (entry.method === 0) plain = compressed;
  else {
    let ds;
    try { ds = new DecompressionStream('deflate-raw'); }
    catch { throw new Error('This browser cannot decompress this export. Try a current desktop browser.'); }
    const reader = new Blob([compressed]).stream().pipeThrough(ds).getReader();
    const parts = []; let size = 0;
    try {
      for (;;) {
        const {value, done} = await reader.read(); if (done) break;
        size += value.length;
        if (size > entry.uncompressed || size > limit) { await reader.cancel(); throw new Error('ZIP content exceeds its declared size.'); }
        parts.push(value);
      }
      plain = concat(...parts);
    } finally { reader.releaseLock(); }
  }
  assert(plain.length === entry.uncompressed && crc32(plain) === entry.crc, 'ZIP content failed its integrity check.');
  return plain;
}

export function flattenItems(data) {
  assert(data && Array.isArray(data.accounts), 'Missing accounts in export.data.');
  const items = [];
  for (const [ai, account] of data.accounts.entries()) {
    assert(Array.isArray(account.vaults), 'Missing vault list in export.data.');
    for (const [vi, vault] of account.vaults.entries()) {
      assert(Array.isArray(vault.items), 'Missing item list in export.data.');
      for (const [ii, item] of vault.items.entries()) {
        assert(item && typeof item === 'object', 'Invalid item in export.data.');
        items.push({id: `${ai}:${vi}:${ii}`, vaultId: `${ai}:${vi}`,
          account: account.attrs?.accountName || account.attrs?.name || `Account ${ai + 1}`,
          vault: vault.attrs?.name || `Vault ${vi + 1}`,
          title: item.overview?.title || 'Untitled', item});
      }
    }
  }
  return items;
}

export async function inspectExport(file) {
  const entries = await readZipDirectory(file), read = (s,e) => bytes(file,s,e);
  const exportData = JSON.parse(dec.decode(await extractEntry(read, entries.find(e=>e.name==='export.data'), file.size, FORMAT.maxIndex / 2)));
  const attributes = JSON.parse(dec.decode(await extractEntry(read, entries.find(e=>e.name==='export.attributes'), file.size, 1024 ** 2)));
  assert(attributes.version === 3, 'This builder supports 1PUX format version 3.');
  const items = flattenItems(exportData);
  return {exportData, attributes, entries, itemCount: items.length,
    fileCount: entries.filter(e=>e.name.startsWith('files/') && !e.name.endsWith('/')).length};
}

async function keyFromPassword(password, salt, iterations) {
  const encoded = enc.encode(password);
  try {
    const material = await crypto.subtle.importKey('raw', encoded, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, material,
      {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
  } finally { encoded.fill(0); }
}
function params(header, record) {
  const iv = new Uint8Array(12); iv.set(header.subarray(48,56)); new DataView(iv.buffer).setUint32(8,record,false);
  return {name:'AES-GCM', iv, additionalData: concat(header,u32(record)), tagLength:128};
}
export async function buildBackup(file, password, progress = ()=>{}, inspection) {
  assert(typeof password === 'string' && password.length >= 16, 'Use at least 16 characters; a long, unique passphrase is best.');
  const scanned = inspection || await inspectExport(file);
  const index = {version:1, createdAt: new Date().toISOString(), sourceName:safeName(file.name || 'backup.1pux'),
    attributes:scanned.attributes, exportData:scanned.exportData, entries:scanned.entries};
  const indexBytes = enc.encode(JSON.stringify(index));
  assert(indexBytes.length + 16 <= FORMAT.maxIndex, 'The searchable index exceeds this version’s 64 MiB limit.');
  const header = new Uint8Array(FORMAT.headerSize), h = view(header);
  header.set(enc.encode(FORMAT.magic)); h.setUint32(8,FORMAT.iterations,true); h.setUint32(12,FORMAT.chunkSize,true);
  h.setBigUint64(16,BigInt(file.size),true); h.setUint32(24,indexBytes.length+16,true);
  const count = Math.ceil(file.size/FORMAT.chunkSize); h.setUint32(28,count,true);
  crypto.getRandomValues(header.subarray(32,48)); crypto.getRandomValues(header.subarray(48,56));
  progress(0,'Deriving encryption key…');
  const key = await keyFromPassword(password,header.subarray(32,48),FORMAT.iterations);
  const parts = [header];
  try { parts.push(await crypto.subtle.encrypt(params(header,0),key,indexBytes)); }
  finally { indexBytes.fill(0); }
  for (let i=0;i<count;i++) {
    const plain = await bytes(file,i*FORMAT.chunkSize,Math.min(file.size,(i+1)*FORMAT.chunkSize));
    try { parts.push(await crypto.subtle.encrypt(params(header,i+1),key,plain)); }
    finally { plain.fill(0); }
    progress((i+1)/count,`Encrypting original export: ${i+1} of ${count} blocks`);
  }
  return new Blob(parts,{type:'application/octet-stream'});
}

export async function openBackup(file,password) {
  const header = await bytes(file,0,FORMAT.headerSize), h = view(header);
  assert(dec.decode(header.subarray(0,8)) === FORMAT.magic, 'Not a supported emergency backup file.');
  assert(h.getUint32(8,true) === FORMAT.iterations && h.getUint32(12,true) === FORMAT.chunkSize && header.subarray(56).every(b=>b===0), 'Unsupported or damaged backup header.');
  const originalSize = Number(h.getBigUint64(16,true)), indexSize=h.getUint32(24,true), count=h.getUint32(28,true);
  assert(Number.isSafeInteger(originalSize) && originalSize >= 22 && originalSize <= FORMAT.maxSource && indexSize >= 16 && indexSize <= FORMAT.maxIndex, 'Invalid backup sizes.');
  assert(count===Math.ceil(originalSize/FORMAT.chunkSize) && file.size===64+indexSize+originalSize+16*count, 'Backup is incomplete or has unexpected extra data.');
  const key=await keyFromPassword(password,header.subarray(32,48),FORMAT.iterations); let plain;
  try { plain=new Uint8Array(await crypto.subtle.decrypt(params(header,0),key,await bytes(file,64,64+indexSize))); }
  catch { throw new Error('Unable to unlock. Check your passphrase; the backup may also be damaged.'); }
  let index;
  try { index=JSON.parse(dec.decode(plain)); } finally { plain.fill(0); }
  assert(index.version===1 && Array.isArray(index.entries), 'Unsupported backup index.');
  flattenItems(index.exportData);
  let activeKey=key, active=true;
  const check=()=>assert(active,'The backup has been locked.');
  const chunk=async n=>{
    check(); const start=64+indexSize+n*(FORMAT.chunkSize+16);
    const length=Math.min(FORMAT.chunkSize,originalSize-n*FORMAT.chunkSize)+16;
    let b;
    try { b=new Uint8Array(await crypto.subtle.decrypt(params(header,n+1),activeKey,await bytes(file,start,start+length))); }
    catch { throw new Error('Backup block failed authentication. The file may be damaged.'); }
    if(!active) { b.fill(0); check(); } return b;
  };
  const read=async(start,end)=>{
    check(); assert(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>=start&&end<=originalSize,'Invalid archive range.');
    const out=new Uint8Array(end-start);
    for(let n=Math.floor(start/FORMAT.chunkSize);n<Math.ceil(end/FORMAT.chunkSize);n++) {
      const b=await chunk(n), left=Math.max(start,n*FORMAT.chunkSize), right=Math.min(end,(n+1)*FORMAT.chunkSize);
      out.set(b.subarray(left-n*FORMAT.chunkSize,right-n*FORMAT.chunkSize),left-start); b.fill(0);
    }
    check(); return out;
  };
  return {index, originalSize, read,
    async attachment(entry) { check(); const b=await extractEntry(read,entry,originalSize); check(); return b; },
    async restore(progress=()=>{}) {
      check(); const parts=[];
      for(let n=0;n<count;n++) { const b=await chunk(n); parts.push(new Blob([b])); b.fill(0); progress((n+1)/count); }
      check(); return new Blob(parts,{type:'application/octet-stream'});
    },
    async verify(progress=()=>{}) { for(let n=0;n<count;n++) { const b=await chunk(n); b.fill(0); progress((n+1)/count); } check(); },
    lock() { active=false; activeKey=null; this.index=null; index=null; }
  };
}

export function itemFields(item) {
  const fields=[], d=item.details||{};
  if(d.password!==undefined) fields.push({label:'Password',value:String(d.password),secret:true});
  for(const f of d.loginFields||[]) fields.push({label:f.designation||f.name||'Login field',value:String(f.value??''),
    secret:f.designation==='password'||f.type==='P'||f.fieldType==='P'});
  for(const section of d.sections||[]) for(const f of section.fields||[]) {
    const value=f.value, entries=value&&typeof value==='object'?Object.entries(value):[['string',value]];
    for(const [type,v] of entries) {
      if(type==='file') continue;
      const text=typeof v==='object'?JSON.stringify(v,null,2):String(v??'');
      fields.push({label:f.title||f.id||type, section:section.title||'Details', type,value:text,
        secret:!!f.guarded||['concealed','creditCardNumber','totp','sshKey'].includes(type)||/password|secret|pin|recovery|backup.?code/i.test(f.title||'')});
    }
  }
  return fields;
}
export function itemAttachments(item,entries) {
  const refs=[];
  const visit=o=> { if(!o||typeof o!=='object')return; if(typeof o.documentId==='string')refs.push(o.documentId); if(typeof o.documentID==='string')refs.push(o.documentID); for(const v of Object.values(o))if(typeof v==='object')visit(v); };
  visit(item.details);
  return entries.filter(e=>!e.name.endsWith('/')&&refs.some(id=>e.name===`files/${id}`||e.name.startsWith(`files/${id}___`)));
}
function base32(input) {
  const s=input.toUpperCase().replace(/[\s-]/g,'').replace(/=+$/,'');
  assert(s.length>0 && /^[A-Z2-7]+$/.test(s),'Invalid authenticator secret.');
  let bits=0,value=0; const out=[];
  for(const c of s) { value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c); bits+=5; if(bits>=8) {out.push((value>>>(bits-8))&255);bits-=8;} }
  return new Uint8Array(out);
}
export async function totp(input,time=Date.now()) {
  let secret=input,algorithm='SHA1',digits=6,period=30;
  if(input.startsWith('otpauth://')) {
    const u=new URL(input); assert(u.hostname==='totp','Only time-based authenticator codes are supported.');
    secret=u.searchParams.get('secret')||''; algorithm=(u.searchParams.get('algorithm')||'SHA1').toUpperCase();
    digits=Number(u.searchParams.get('digits')||6);period=Number(u.searchParams.get('period')||30);
    assert(!u.searchParams.has('encoder'),'This authenticator uses an unsupported custom encoder.');
  }
  assert(['SHA1','SHA256','SHA512'].includes(algorithm)&&[6,8].includes(digits)&&Number.isInteger(period)&&period>=1&&period<=300,'Unsupported authenticator settings.');
  const raw=base32(secret), counter=new Uint8Array(8); view(counter).setBigUint64(0,BigInt(Math.floor(time/1000/period)),false);
  let key; try {key=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:algorithm.replace('SHA','SHA-')},false,['sign']);}finally{raw.fill(0);}
  const h=new Uint8Array(await crypto.subtle.sign('HMAC',key,counter)), offset=h[h.length-1]&15;
  const n=((h[offset]&127)*2**24+(h[offset+1]<<16)+(h[offset+2]<<8)+h[offset+3])%10**digits;
  return {code:String(n).padStart(digits,'0'),remaining:period-Math.floor(time/1000)%period};
}
