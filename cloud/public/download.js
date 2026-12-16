const $=s=>document.querySelector(s);
async function hash(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')}
$('#access').onsubmit=async e=>{
 e.preventDefault();
 const token=$('#invite').value.trim();
 $('#invite').value='';
 $('button').disabled=true;
 $('#notice').textContent='Checking invitation…';
 $('#checksum').textContent='';
 async function get(path){
  const r=await fetch('/v1/'+path,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error'});
  if(!r.ok)throw Error(r.status===401?'Check your invite or ask the pilot organizer for access.':'Download unavailable. Please try again later.');
  return r;
 }
 try{
  const r=await(await get('release')).json();
  const data=new Uint8Array(r.bytes);
  let offset=0;
  $('progress').hidden=false;$('progress').max=r.bytes;$('progress').value=0;
  $('#notice').textContent='Downloading Sastakode '+r.version;
  for(const part of r.parts){
   const bytes=await(await get('part/'+part)).arrayBuffer();
   if(await hash(bytes)!==part)throw Error('Part checksum failed.');
   data.set(new Uint8Array(bytes),offset);offset+=bytes.byteLength;$('progress').value=offset;
  }
  if(offset!==r.bytes||await hash(data)!==r.sha256)throw Error('Archive checksum failed.');
  const a=document.createElement('a');
  a.download='Sastakode-'+r.version+'-arm64.zip';
  a.href=URL.createObjectURL(new Blob([data],{type:'application/zip'}));
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  $('#notice').textContent='Verified · SHA-256';
  $('#checksum').textContent=r.sha256;
 } catch(error){$('#notice').textContent=error.message}
 finally{$('button').disabled=false;$('progress').hidden=true}
};
