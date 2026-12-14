const $ = id => document.getElementById(id);
let session=null, items=[], selectedId=null, busy=false, operation=0, resultLimit=100, fileLimit=100;
let detailGeneration=0;
let otpTimer=null;
const blobURLs=new Set();
const imagePreviews=new Map();
function clearImagePreviews(root){
  for(const [host,preview] of imagePreviews)if(!root||root.contains(host)){preview.dispose();imagePreviews.delete(host);}
}
const show=(id,visible)=>{$(id).hidden=!visible;};
const formatSize=n=>n>=1024**2?`${(n/1024**2).toFixed(1)} MiB`:`${(n/1024).toFixed(1)} KiB`;
function message(text,isError=false,fraction) {
  show('status-wrap',true); $('status').textContent=text; $('status').className=isError?'error notice':'';
  show('progress',typeof fraction==='number'); if(typeof fraction==='number')$('progress').value=fraction;
}
function node(tag,text,className) {const n=document.createElement(tag); if(text!==undefined)n.textContent=String(text); if(className)n.className=className; return n;}
function button(text,fn) {const b=node('button',text); b.type='button';b.addEventListener('click',fn);return b;}
function download(blob,name) {
  const url=URL.createObjectURL(blob);blobURLs.add(url);const a=document.createElement('a');a.href=url;a.download=safeName(name);document.body.append(a);a.click();a.remove();
  setTimeout(()=>{URL.revokeObjectURL(url);blobURLs.delete(url);},60000);
}
function setBusy(value) {
  busy=value;
  for(const id of ['open-button','export-file'])$(id).disabled=value;
}

$('open-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;
  const file=$('export-file').files[0];if(!file){message('Choose a .1pux export first.',true);return;}
  const op=++operation;setBusy(true);message('Reading your 1Password export…');
  try {
    const opened=await openExport(file);
    if(op!==operation){opened.close();return;}
    session=opened;
    items=flattenItems(session.index.exportData).map(row=>{
      const item=row.item, fields=itemFields(item);
      const searchable=fields.filter(f=>!f.secret).map(f=>f.value).join(' ');
      return {...row,search:[row.title,row.vault,row.account,item.overview?.subtitle,item.overview?.url,
        ...(item.overview?.urls||[]).map(x=>x.url),...(item.overview?.tags||[]),item.details?.notesPlain,searchable].join(' ').toLowerCase()};
    });
    const filter=$('vault-filter');filter.replaceChildren(new Option('All vaults',''));const seen=new Set();
    for(const row of items)if(!seen.has(row.vaultId)){seen.add(row.vaultId);filter.add(new Option(`${row.account} / ${row.vault}`,row.vaultId));}
    const stamp=session.index.attributes?.createdAt;
    const date=Number.isFinite(stamp)?new Date(stamp*1000):null;
    $('snapshot').textContent=`Export: ${!date||Number.isNaN(date.getTime())?'unknown date':date.toLocaleString()} · ${items.length.toLocaleString()} items · Original export ${formatSize(session.originalSize)}`;
    $('search').value='';$('state-filter').value='active';$('file-search').value='';resultLimit=100;fileLimit=100;
    show('welcome',false);show('workspace',true);show('close-export',true);show('status-wrap',false);
    renderItems();renderFiles();$('search').focus();
  } catch(err){if(op===operation){closeExport();message(err.message||'Could not open the export.',true);}}
  finally{if(op===operation){$('export-file').value='';setBusy(false);}}
});

function closeExport(note='Export closed.') {
  operation++;detailGeneration++;clearInterval(otpTimer);otpTimer=null;
  clearImagePreviews();
  if(session)session.close();session=null;items=[];selectedId=null;
  for(const url of blobURLs)URL.revokeObjectURL(url);blobURLs.clear();
  $('item-list').replaceChildren();$('detail').replaceChildren();$('file-list').replaceChildren();$('vault-filter').replaceChildren(new Option('All vaults',''));
  $('search').value='';$('file-search').value='';$('snapshot').textContent='';$('result-count').textContent='';$('export-file').value='';
  $('file-browser').open=false;
  show('workspace',false);show('close-export',false);show('welcome',true);setBusy(false);message(note);
}
$('close-export').onclick=()=>closeExport();
window.addEventListener('pagehide',()=>closeExport());

async function copy(value,b) {
  const label=b.textContent;
  try{await navigator.clipboard.writeText(value);b.textContent='Copied';}
  catch{
    const t=node('textarea');t.value=value;t.setAttribute('readonly','');document.body.append(t);t.select();
    const ok=document.execCommand('copy');t.remove();b.textContent=ok?'Copied':'Select and copy';
    if(!ok)message('Clipboard access is unavailable. Reveal the field and copy its text manually.');
  }
  setTimeout(()=>{b.textContent=label;},1800);
}
function renderItems() {
  if(!session)return;const q=$('search').value.toLowerCase().trim(),vault=$('vault-filter').value,state=$('state-filter').value;
  const rows=items.filter(r=>(!q||q.split(/\s+/).every(w=>r.search.includes(w)))&&(!vault||r.vaultId===vault)&&(state==='all'||(state==='archived'?r.item.state==='archived':r.item.state!=='archived')));
  $('result-count').textContent=`${rows.length.toLocaleString()} matching items`;const list=$('item-list');list.replaceChildren();
  for(const row of rows.slice(0,resultLimit)){
    const b=button('',()=>selectItem(row));b.className='item-button';b.setAttribute('aria-pressed',String(selectedId===row.id));b.dataset.itemId=row.id;
    b.append(node('span',row.title),node('span',`${row.vault}${row.item.state==='archived'?' · Archived':''}`,'small muted'));list.append(b);
  }
  if(!rows.length)list.append(node('p','No matching items. Try all vaults or include archived items.','muted'));
  show('more',rows.length>resultLimit);
}
for(const id of ['search','vault-filter','state-filter'])$(id).addEventListener('input',()=>{resultLimit=100;renderItems();});
$('more').onclick=()=>{resultLimit+=100;renderItems();};

function addField(parent,field) {
  const wrap=node('div',undefined,'field');wrap.append(node('div',field.label,'field-label'));
  const content=node('div',undefined,'field-content'),value=node('div',field.secret?'••••••••••••':field.value,'field-value');
  const controls=node('div',undefined,'field-buttons');
  if(field.secret)controls.append(button('Reveal',e=>{const hidden=e.currentTarget.textContent==='Reveal';value.textContent=hidden?field.value:'••••••••••••';e.currentTarget.textContent=hidden?'Hide':'Reveal';}));
  controls.append(button('Copy',e=>copy(field.value,e.currentTarget)));content.append(value,controls);wrap.append(content);parent.append(wrap);
}
function selectItem(row) {
  if(!session)return;selectedId=row.id;const gen=++detailGeneration;clearInterval(otpTimer);otpTimer=null;renderItems();
  clearImagePreviews($('detail'));
  const d=$('detail');d.replaceChildren(node('p',`${row.account} / ${row.vault}`,'small muted'),node('h2',row.title));
  const item=row.item,detail=item.details||{};
  const urls=[item.overview?.url,...(item.overview?.urls||[]).map(u=>u.url)];
  for(const value of new Set(urls.filter(Boolean))){const url=safeURL(value);if(url){const a=node('a',value,'website');a.href=url;a.target='_blank';a.rel='noopener noreferrer';d.append(a);}else d.append(node('p',value,'small muted'));}
  if(item.overview?.tags?.length)d.append(node('p',item.overview.tags.join(' · '),'small muted'));
  const fields=itemFields(item),codes=[];let section='';
  for(const f of fields){const heading=f.section||'Login';if(heading!==section){d.append(node('h3',heading));section=heading;}addField(d,f);
    if(f.type==='totp'){
      const wrap=node('div',undefined,'field'),display=node('span','••••••','otp'),remaining=node('span','','otp-remaining');
      wrap.append(node('div','Current authenticator code','field-label'));const reveal=button('Show code',()=>{reveal.remove();codes.push({secret:f.value,display,remaining});updateCodes();});
      wrap.append(display,node('span',' '),reveal,node('span',' '),remaining);d.append(wrap);
    }
  }
  async function updateCodes(){for(const c of codes){try{const out=await totp(c.secret);if(!session||gen!==detailGeneration)return;c.display.textContent=out.code;c.remaining.textContent=`${out.remaining}s remaining`;}catch(err){if(gen===detailGeneration){c.display.textContent='Unavailable';c.remaining.textContent=err.message;}}}}
  otpTimer=setInterval(updateCodes,1000);
  if(detail.notesPlain){d.append(node('h3','Notes'),node('p',detail.notesPlain,'notes'));d.append(button('Copy notes',e=>copy(detail.notesPlain,e.currentTarget)));}
  const attachments=itemAttachments(item,session.index.entries);
  if(attachments.length){d.append(node('h3','Attachments'));for(const entry of attachments)d.append(fileRow(entry,true));}
  if(detail.passwordHistory?.length){const history=node('details');history.append(node('summary',`${detail.passwordHistory.length} previous passwords`));for(const h of detail.passwordHistory)addField(history,{label:h.time?new Date(h.time*1000).toLocaleString():'Previous password',value:String(h.value??''),secret:true});d.append(node('h3','Password history'),history);}
  const raw=node('details');raw.append(node('summary','All exported fields (includes secrets)'));
  raw.addEventListener('toggle',()=>{if(raw.open){if(!raw.querySelector('pre'))raw.append(node('pre',JSON.stringify(item,null,2),'raw'));}else raw.querySelector('pre')?.remove();});d.append(node('h3','Original item data'),raw);
}
function fileRow(entry,autoPreview=false){
  const card=node('div',undefined,'attachment'),row=node('div',undefined,'file-row'),controls=node('div',undefined,'attachment-controls');
  row.append(node('span',`${attachmentName(entry)} · ${formatSize(entry.uncompressed)}`),controls);card.append(row);
  if(imageMimeType(entry.name)){
    let host=null;
    const toggle=button('Show image',()=>{if(host){clearImagePreviews(host);host.remove();host=null;toggle.textContent='Show image';}else showImage();});
    function showImage(){
      if(!session)return;const s=session;
      host=node('div',undefined,'attachment-preview');card.append(host);toggle.textContent='Hide image';
      imagePreviews.set(host,createImagePreview({host,entry,session:s,isCurrent:()=>session===s,label:attachmentName(entry)}));
    }
    controls.append(toggle);if(autoPreview)showImage();
  }
  controls.append(button('Download',e=>runSessionAction(e.currentTarget,async s=>{
    const content=await s.attachment(entry);return ()=>{download(new Blob([content],{type:'application/octet-stream'}),attachmentName(entry));content.fill(0);};
  },'Attachment downloaded.')));return card;
}
function renderFiles(){if(!session)return;clearImagePreviews($('file-list'));const q=$('file-search').value.toLowerCase();const entries=session.index.entries.filter(e=>e.name.startsWith('files/')&&!e.name.endsWith('/')&&e.name.toLowerCase().includes(q));$('file-list').replaceChildren(...entries.slice(0,fileLimit).map(entry=>fileRow(entry)));show('file-more',entries.length>fileLimit);}
$('file-browser').addEventListener('toggle',()=>{if(!$('file-browser').open){clearImagePreviews($('file-list'));renderFiles();}});
$('file-search').oninput=()=>{fileLimit=100;renderFiles();};$('file-more').onclick=()=>{fileLimit+=100;renderFiles();};
async function runSessionAction(b,fn,success) {
  if(!session||busy)return;const s=session,op=operation;b.disabled=true;setBusy(true);message('Working…',false,0);
  try{const finish=await fn(s);if(session!==s||op!==operation)return;if(finish)finish();message(success);}
  catch(err){if(session===s&&op===operation)message(err.message||'Operation failed.',true);}
  finally{b.disabled=false;if(op===operation)setBusy(false);}
}
if(!globalThis.Blob?.prototype?.slice||!globalThis.DecompressionStream){$('compatibility').textContent='Open this viewer in a full browser with file-reading and ZIP decompression support.';show('compatibility',true);$('open-button').disabled=true;}
