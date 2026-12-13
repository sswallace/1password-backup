import {deflateRawSync} from 'node:zlib';
import {crc32} from '../src/core.js';
export const fictionalExport={accounts:[{attrs:{accountName:'Fictional household'},vaults:[{attrs:{name:'Personal'},items:[
  {uuid:'demo-login',state:'active',overview:{title:'Example mail',url:'https://example.com',tags:['email','personal']},details:{loginFields:[{designation:'username',value:'alex@example.test',type:'E'},{designation:'password',value:'FICTIONAL-password-only',type:'P'}],notesPlain:'Fictional recovery note. <img src=x onerror=alert(1)>',sections:[{title:'Security',fields:[{title:'PIN',value:{concealed:'123456'}},{title:'Authenticator',value:{totp:'otpauth://totp/Example?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&digits=8'}},{title:'Recovery file',value:{file:{documentId:'doc1',fileName:'recovery.txt'}}}]}],passwordHistory:[{value:'FICTIONAL-older-password',time:1700000000}]}},
  {uuid:'demo-document',state:'active',overview:{title:'Recovery document'},details:{documentAttributes:{documentId:'doc1',fileName:'recovery.txt'}}},
  {uuid:'demo-archived',state:'archived',overview:{title:'Old account'},details:{notesPlain:'Archived fictional item.'}}
]}]}]};
function zipRecord(name,raw,method,offset){
  const n=Buffer.from(name),data=method===8?deflateRawSync(raw):raw,crc=crc32(raw);
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(method,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(n.length,26);
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0x800,8);central.writeUInt16LE(method,10);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(raw.length,24);central.writeUInt16LE(n.length,28);central.writeUInt32LE(offset,42);
  return {local:Buffer.concat([local,n,data]),central:Buffer.concat([central,n])};
}
export function makeZip(records){const locals=[],central=[];let offset=0;for(const [name,raw,method=8] of records){const r=zipRecord(name,Buffer.from(raw),method,offset);locals.push(r.local);central.push(r.central);offset+=r.local.length;}const c=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(records.length,8);end.writeUInt16LE(records.length,10);end.writeUInt32LE(c.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,c,end]);}
export function fixture(size=0){return makeZip([
  ['export.attributes',JSON.stringify({version:3,createdAt:1797200000,description:'Fictional test export'})],
  ['export.data',JSON.stringify(fictionalExport)],
  ['files/doc1___recovery.txt','FICTIONAL recovery attachment\n'],
  ...(size?[['files/large___test.bin',Buffer.alloc(size,0x5a),0]]:[])
]);}
