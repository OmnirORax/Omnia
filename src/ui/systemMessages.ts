export type SystemMessageLogOptions={duration?:number;limit?:number};

export function createSystemMessageLog(host:HTMLElement,{duration=4500,limit=500}:SystemMessageLogOptions={}){
 const root=document.createElement('div');root.className='system-message-host';
 const toast=document.createElement('div');toast.className='system-message-toast';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');toast.hidden=true;
 const log=document.createElement('section');log.className='system-message-log';log.hidden=true;log.setAttribute('aria-label','Chronological system message log');
 const heading=document.createElement('div');heading.className='system-message-log-heading';heading.textContent='System log';
 const list=document.createElement('ol');list.className='system-message-log-list';
 log.append(heading,list);root.append(log,toast);host.append(root);
 const entries:{time:number;text:string}[]=[];
 let timer:ReturnType<typeof setTimeout>|undefined,expanded=false;
 const render=()=>{
  list.replaceChildren(...entries.map(entry=>{
   const item=document.createElement('li'),time=document.createElement('time'),text=document.createElement('span');
   time.dateTime=new Date(entry.time).toISOString();time.textContent=new Date(entry.time).toLocaleTimeString();
   text.textContent=entry.text;item.append(time,text);return item;
  }));
  if(expanded)list.scrollTop=list.scrollHeight;
  log.hidden=!expanded;
 };
 const push=(message:string)=>{
  const text=message.trim();if(!text)return;
  const entry={time:Date.now(),text};entries.push(entry);
  if(entries.length>limit)entries.splice(0,entries.length-limit);
  toast.textContent=text;toast.hidden=false;
  if(timer!==undefined)clearTimeout(timer);
  timer=setTimeout(()=>{toast.hidden=true;timer=undefined;},duration);
  if(expanded)render();
 };
 const toggle=()=>{expanded=!expanded;render();};
 const editable=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('input,textarea,select,[contenteditable="true"],[role="textbox"],.cm-editor');
 const keydown=(event:KeyboardEvent)=>{
  if(event.defaultPrevented||event.repeat||event.ctrlKey||event.metaKey||event.altKey||editable(event.target))return;
  if(event.key!=='<'&&event.code!=='IntlBackslash')return;
  event.preventDefault();event.stopPropagation();toggle();
 };
 window.addEventListener('keydown',keydown);
 return {root,push,toggle,get expanded(){return expanded;},destroy(){window.removeEventListener('keydown',keydown);if(timer!==undefined)clearTimeout(timer);root.remove();}};
}
