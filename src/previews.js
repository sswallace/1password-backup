// Only raster images are embedded. Other attachments remain downloads.
export function imageMimeType(name) {
  const extension=String(name).toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',
    webp:'image/webp',bmp:'image/bmp',avif:'image/avif',ico:'image/x-icon',
    heic:'image/heic',heif:'image/heif',tif:'image/tiff',tiff:'image/tiff'};
  return Object.hasOwn(types,extension)?types[extension]:null;
}

export function createImagePreview({host,entry,session,isCurrent,label}) {
  const type=imageMimeType(entry.name);
  if(!type)throw new Error('This attachment does not support an image preview.');
  const doc=host.ownerDocument,status=doc.createElement('p'),image=doc.createElement('img');
  status.textContent='Loading image…';status.className='small muted';status.setAttribute('role','status');
  image.alt=label||'Attachment preview';image.hidden=true;image.decoding='async';
  host.replaceChildren(status,image);
  let disposed=false,url=null;
  const live=()=>!disposed&&isCurrent()&&host.isConnected;
  function release(){
    image.onload=null;image.onerror=null;image.removeAttribute('src');
    if(url){URL.revokeObjectURL(url);url=null;}
  }
  function dispose(){disposed=true;release();host.replaceChildren();}
  function unavailable(){
    release();image.hidden=true;status.hidden=false;
    status.textContent='This image could not be displayed. Use Download to open it in another app.';
  }
  const ready=(async()=>{
    let content;
    try{
      content=await session.attachment(entry);
      if(!live())return;
      url=URL.createObjectURL(new Blob([content],{type}));
      image.onload=()=>{if(!live()){dispose();return;}status.hidden=true;image.hidden=false;};
      image.onerror=()=>{if(live())unavailable();else dispose();};
      image.src=url;
    }catch{if(live())unavailable();}
    finally{content?.fill(0);}
  })();
  return {dispose,ready};
}
