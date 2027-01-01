const permission={origins:chrome.runtime.getManifest().optional_host_permissions};
const button=document.getElementById('toggle'),statusLine=document.getElementById('status');
let granted=false;
async function refresh(){
 granted=await chrome.permissions.contains(permission);
 button.textContent=granted?'Turn off interactive outputs':'Allow interactive outputs';
 statusLine.textContent=granted?'On. Return to Omnium and import the reply again or request a new one.':'Off. Standard Builder chat is available.';
 button.disabled=false;
}
button.onclick=async()=>{
 button.disabled=true;
 try{
  if(granted)await chrome.permissions.remove(permission);
  else await chrome.permissions.request(permission);
  await refresh();
 }catch(error){statusLine.textContent=error.message;button.disabled=false;}
};
void refresh();
