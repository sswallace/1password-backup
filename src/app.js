const $ = id => document.getElementById(id);
const viewerSource = '<!doctype html>\n' + document.documentElement.outerHTML;
let session=null, items=[], selectedId=null, busy=false, operation=0, resultLimit=100, fileLimit=100;
let generated=null, generatedName='', lastActivity=Date.now(), hiddenAt=0, detailGeneration=0;
let otpTimer=null;
const blobURLs=new Set();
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
  for(const id of ['open-button','build-button','open-tab','build-tab','open-created','export-file','backup-file'])$(id).disabled=value;
}
function tab(build) {
  show('build-panel',build);show('open-panel',!build);
  $('build-tab').setAttribute('aria-selected',String(build));$('open-tab').setAttribute('aria-selected',String(!build));
  $('open-password').value='';$('build-password').value='';$('confirm-password').value='';
}
$('open-tab').onclick=()=>tab(false);$('build-tab').onclick=()=>tab(true);
$('save-viewer').onclick=()=>download(new Blob([viewerSource],{type:'text/html'}),'emergency-viewer.html');
for(const id of ['open-tab','build-tab'])$(id).addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();if(!busy){tab(id==='open-tab');$(id==='open-tab'?'build-tab':'open-tab').focus();}}});

$('build-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;
  const file=$('export-file').files[0];let password=$('build-password').value;
  if(!file)return;
  if(password!==$('confirm-password').value){message('The passphrases do not match.',true);return;}
  if(password.length<16){message('Use a passphrase with at least 16 characters.',true);return;}
  generated=null;show('created',false);setBusy(true);message('Reading the export index…',false,0);
  try {
    const inspected=await inspectExport(file);
    const count=inspected.itemCount,files=inspected.fileCount;
    const result=await buildBackup(file,password,(p,t)=>message(t,false,p),inspected);
    message('Checking the encrypted backup…',false,0);
    const check=await openBackup(result,password);
    try {await check.verify(p=>message('Verifying every encrypted block…',false,p));}finally{check.lock();}
    generated=result;generatedName=`emergency-backup-${new Date().toISOString().slice(0,10)}.vault`;$('backup-file').required=false;
    $('created-summary').textContent=`${count.toLocaleString()} items · ${files.toLocaleString()} exported files · ${formatSize(result.size)}. All encrypted blocks verified. Save both the backup and this viewer.`;
    show('created',true);message('Backup created and verified. Save it using the button below.');
  } catch(err) {message(err.message||'Could not create the backup.',true);}
  finally {password='';$('build-password').value='';$('confirm-password').value='';$('export-file').value='';setBusy(false);}
});
$('download-backup').onclick=()=>{if(generated)download(generated,generatedName);};
$('open-created').onclick=()=>{tab(false);$('backup-file').value='';message('Enter your backup passphrase to open the newly created backup.');$('open-password').focus();};

$('open-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;
  const file=$('backup-file').files[0]||generated; if(!file){message('Choose an encrypted .vault backup first.',true);return;}
  let password=$('open-password').value;setBusy(true);message('Unlocking the searchable index…');
  try {
    session=await openBackup(file,password);lastActivity=Date.now();hiddenAt=document.hidden?Date.now():0;
    items=flattenItems(session.index.exportData).map(row=>{
      const item=row.item, fields=itemFields(item);
      const searchable=fields.filter(f=>!f.secret).map(f=>f.value).join(' ');
      return {...row,search:[row.title,row.vault,row.account,item.overview?.subtitle,item.overview?.url,
        ...(item.overview?.urls||[]).map(x=>x.url),...(item.overview?.tags||[]),item.details?.notesPlain,searchable].join(' ').toLowerCase()};
    });
    const filter=$('vault-filter');filter.replaceChildren(new Option('All vaults',''));const seen=new Set();
    for(const row of items)if(!seen.has(row.vaultId)){seen.add(row.vaultId);filter.add(new Option(`${row.account} / ${row.vault}`,row.vaultId));}
    const stamp=session.index.attributes?.createdAt;
    const date=Number.isFinite(stamp)?new Date(stamp*1000):new Date(session.index.createdAt);
    $('snapshot').textContent=`Export: ${Number.isNaN(date.getTime())?'unknown date':date.toLocaleString()} · ${items.length.toLocaleString()} items · Original export ${formatSize(session.originalSize)}`;
    $('search').value='';$('state-filter').value='active';$('file-search').value='';resultLimit=100;fileLimit=100;
    show('welcome',false);show('created',false);show('workspace',true);show('lock',true);show('status-wrap',false);
    renderItems();renderFiles();$('search').focus();
  } catch(err){if(session){session.lock();session=null;}message(err.message||'Could not unlock the backup.',true);}
  finally{password='';$('open-password').value='';$('backup-file').value='';setBusy(false);}
});

function lockVault(note='Vault locked.') {
  operation++;detailGeneration++;clearInterval(otpTimer);otpTimer=null;$('backup-file').required=true;
  if(session)session.lock();session=null;items=[];selectedId=null;generated=null;
  for(const url of blobURLs)URL.revokeObjectURL(url);blobURLs.clear();
  $('item-list').replaceChildren();$('detail').replaceChildren();$('file-list').replaceChildren();$('vault-filter').replaceChildren(new Option('All vaults',''));
  $('search').value='';$('file-search').value='';$('snapshot').textContent='';$('result-count').textContent='';$('created-summary').textContent='';
  $('restore-confirm').checked=false;$('restore').disabled=true;$('file-browser').open=false;
  show('workspace',false);show('lock',false);show('welcome',true);show('created',false);tab(false);setBusy(false);message(note);
}
$('lock').onclick=()=>lockVault();
for(const event of ['pointerdown','keydown','input','scroll'])document.addEventListener(event,()=>{lastActivity=Date.now();},{capture:true,passive:true});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)hiddenAt=Date.now();
  else{if(session&&hiddenAt&&Date.now()-hiddenAt>=30000)lockVault('Vault locked after the page was hidden.');hiddenAt=0;}
});
setInterval(()=>{if(session&&(Date.now()-lastActivity>=300000||(hiddenAt&&Date.now()-hiddenAt>=30000)))lockVault('Vault locked automatically.');},1000);
window.addEventListener('pagehide',()=>{if(session)lockVault();});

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
  if(attachments.length){d.append(node('h3','Attachments'));for(const entry of attachments)d.append(fileRow(entry));}
  if(detail.passwordHistory?.length){const history=node('details');history.append(node('summary',`${detail.passwordHistory.length} previous passwords`));for(const h of detail.passwordHistory)addField(history,{label:h.time?new Date(h.time*1000).toLocaleString():'Previous password',value:String(h.value??''),secret:true});d.append(node('h3','Password history'),history);}
  const raw=node('details');raw.append(node('summary','All exported fields (includes secrets)'));
  raw.addEventListener('toggle',()=>{if(raw.open){if(!raw.querySelector('pre'))raw.append(node('pre',JSON.stringify(item,null,2),'raw'));}else raw.querySelector('pre')?.remove();});d.append(node('h3','Original item data'),raw);
}
function fileRow(entry){
  const row=node('div',undefined,'file-row');row.append(node('span',`${entry.name.replace(/^files\//,'').replace(/^[^/]+___/,'')} · ${formatSize(entry.uncompressed)}`));
  row.append(button('Download',e=>runSessionAction(e.currentTarget,async s=>{
    const content=await s.attachment(entry);return ()=>{download(new Blob([content],{type:'application/octet-stream'}),entry.name.split('/').pop().replace(/^[^/]+___/,''));content.fill(0);};
  },'Attachment decrypted. Its downloaded copy is unencrypted.')));return row;
}
function renderFiles(){if(!session)return;const q=$('file-search').value.toLowerCase();const entries=session.index.entries.filter(e=>e.name.startsWith('files/')&&!e.name.endsWith('/')&&e.name.toLowerCase().includes(q));$('file-list').replaceChildren(...entries.slice(0,fileLimit).map(fileRow));show('file-more',entries.length>fileLimit);}
$('file-search').oninput=()=>{fileLimit=100;renderFiles();};$('file-more').onclick=()=>{fileLimit+=100;renderFiles();};
async function runSessionAction(b,fn,success) {
  if(!session||busy)return;const s=session,op=operation;b.disabled=true;setBusy(true);message('Working…',false,0);
  try{const finish=await fn(s);if(session!==s||op!==operation)return;if(finish)finish();message(success);}
  catch(err){if(session===s&&op===operation)message(err.message||'Operation failed.',true);}
  finally{b.disabled=false;if(op===operation)setBusy(false);}
}
$('verify').onclick=e=>runSessionAction(e.currentTarget,async s=>{await s.verify(p=>{if(session===s)message('Verifying encrypted blocks…',false,p);});},'Every encrypted block passed authentication.');
$('restore-confirm').onchange=()=>{$('restore').disabled=!$('restore-confirm').checked;};
$('restore').onclick=e=>{if(!$('restore-confirm').checked)return;runSessionAction(e.currentTarget,async s=>{const name=s.index.sourceName,blob=await s.restore(p=>{if(session===s)message('Restoring original export…',false,p);});return()=>download(blob,name);},'Original export downloaded. This copy is unencrypted.');};

if(!globalThis.crypto?.subtle||!globalThis.Blob?.prototype?.slice){$('compatibility').textContent='This environment cannot run the encrypted viewer. Open the file in a current full browser with Web Crypto support.';show('compatibility',true);$('open-button').disabled=true;$('build-button').disabled=true;}
