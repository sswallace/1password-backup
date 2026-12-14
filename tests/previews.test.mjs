import test from 'node:test';
import assert from 'node:assert/strict';
import {imageMimeType,createImagePreview} from '../src/previews.js';
import {openExport,itemAttachments} from '../src/core.js';
import {makeZip} from './fixture.mjs';

// A minimal DOM stand-in exercises asynchronous cleanup, not browser decoding.
function host(){
  return {isConnected:true,children:[],replaceChildren(...children){this.children=children;},
    ownerDocument:{createElement(tag){return {tag,hidden:false,setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];}};}}};
}
function urls(t){
  const created=[],revoked=[];
  t.mock.method(URL,'createObjectURL',blob=>{created.push(blob);return `blob:fictional-${created.length}`;});
  t.mock.method(URL,'revokeObjectURL',url=>revoked.push(url));
  return {created,revoked};
}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=','base64');
const entry={name:'files/fictional__card.png'};

test('only recognized raster extensions are offered as image previews',()=>{
  assert.equal(imageMimeType('files/example__CARD.JPG'),'image/jpeg');
  for(const [ext,type] of [['png','image/png'],['gif','image/gif'],['webp','image/webp'],['avif','image/avif'],['heic','image/heic'],['tiff','image/tiff']])assert.equal(imageMimeType(`files/x__image.${ext}`),type);
  for(const name of ['file.svg','file.html','file.pdf','file.png.html','file','file.constructor','file.__proto__'])assert.equal(imageMimeType(name),null);
});
test('a native image attachment becomes an inline Blob image without a download',async t=>{
  const tracking=urls(t),container=host();
  const item={details:{sections:[{fields:[{value:{file:{documentId:'fictional',fileName:'card.png'}}}]}]}};
  const data={accounts:[{vaults:[{items:[item]}]}]};
  const source=new File([makeZip([['export.attributes',JSON.stringify({version:3})],['export.data',JSON.stringify(data)],[entry.name,png]])],'fictional-image.1pux');
  const session=await openExport(source);
  const attachment=itemAttachments(session.index.exportData.accounts[0].vaults[0].items[0],session.index.entries)[0];
  const preview=createImagePreview({host:container,entry:attachment,session,isCurrent:()=>true,label:'Fictional card'});
  try{
    await preview.ready;
    assert.equal(tracking.created.length,1);assert.equal(tracking.created[0].type,'image/png');
    assert.deepEqual(Buffer.from(await tracking.created[0].arrayBuffer()),png);
    const [status,img]=container.children;
    assert.deepEqual(container.children.map(e=>e.tag),['p','img']);
    assert.equal(img.alt,'Fictional card');assert.equal(img.src,'blob:fictional-1');
    assert.equal(img.hidden,true);img.onload();assert.equal(img.hidden,false);assert.equal(status.hidden,true);
    preview.dispose();assert.equal(container.children.length,0);assert.equal(img.src,undefined);
    assert.deepEqual(tracking.revoked,['blob:fictional-1']);
  }finally{preview.dispose();session.close();}
});
test('preview creation wipes the temporary extracted byte array',async t=>{
  const tracking=urls(t),content=new Uint8Array(png),container=host();
  const preview=createImagePreview({host:container,entry,session:{attachment:async()=>content},isCurrent:()=>true});
  await preview.ready;
  assert.ok(content.every(b=>b===0));assert.deepEqual(Buffer.from(await tracking.created[0].arrayBuffer()),png);
  preview.dispose();preview.dispose();assert.equal(tracking.revoked.length,1);
});
test('pending previews cannot display after hiding, closing, or leaving the item',async t=>{
  const tracking=urls(t);
  for(const reason of ['hide','close','detach']){
    const container=host(),content=new Uint8Array(png);let finish,current=true;
    const preview=createImagePreview({host:container,entry,session:{attachment:()=>new Promise(resolve=>{finish=resolve;})},isCurrent:()=>current});
    if(reason==='hide')preview.dispose();
    if(reason==='close')current=false;
    if(reason==='detach')container.isConnected=false;
    finish(content);await preview.ready;
    assert.ok(content.every(b=>b===0));assert.equal(tracking.created.length,0);
    preview.dispose();
  }
});
test('a late image load after the session changes is removed and its URL revoked',async t=>{
  const tracking=urls(t),container=host();let current=true;
  const preview=createImagePreview({host:container,entry,session:{attachment:async()=>new Uint8Array(png)},isCurrent:()=>current});
  await preview.ready;const img=container.children[1];current=false;img.onload();
  assert.equal(img.src,undefined);assert.equal(container.children.length,0);assert.deepEqual(tracking.revoked,['blob:fictional-1']);
});
test('read and decoder failures offer a download fallback and release preview URLs',async t=>{
  const tracking=urls(t);
  const failed=host(),a=createImagePreview({host:failed,entry,session:{attachment:async()=>{throw new Error('fixture read failure');}},isCurrent:()=>true});
  await a.ready;assert.match(failed.children[0].textContent,/Use Download/);assert.equal(tracking.created.length,0);a.dispose();
  const undecodable=host(),b=createImagePreview({host:undecodable,entry,session:{attachment:async()=>new Uint8Array([0,1,2])},isCurrent:()=>true});
  await b.ready;undecodable.children[1].onerror();
  assert.match(undecodable.children[0].textContent,/Use Download/);assert.equal(undecodable.children[1].hidden,true);
  assert.deepEqual(tracking.revoked,['blob:fictional-1']);b.dispose();
});
