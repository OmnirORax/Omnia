type Turn={role:'user'|'assistant';content:string};
type Account={index:number;name:string};
type Model={slug:string;name:string;efforts:string[]};
async function request<T>(body:object):Promise<T>{
 const response=await fetch('/api/local-chatgpt',{method:'POST',headers:{'content-type':'application/json','x-omnium-chatgpt':'1'},body:JSON.stringify(body)});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Local ChatGPT unavailable.');
 return result as T;
}
export function documentChat(){
 let account:number|undefined,model:string|undefined,effort:string|undefined;
 const history:Turn[]=[];
 async function choose(){
  const {accounts}=await request<{accounts:Account[]}>({action:'accounts'});
  if(!accounts.length)throw Error('Sign in using node scripts/chatgpt-local.mjs first, then exit with /quit.');
  const choice=window.prompt(accounts.map((a,i)=> (i+1)+'. '+a.name).join('\n'),'1');
  if(choice===null)return false;
  const selected=accounts[Number(choice)-1];if(!selected)throw Error('Invalid connection.');
  const {models}=await request<{models:Model[]}>({action:'models',account:selected.index});
  const pick=window.prompt(models.map((m,i)=>(i+1)+'. '+m.name).join('\n'),'1');
  if(pick===null)return false;
  const chosen=models[Number(pick)-1];if(!chosen)throw Error('Invalid model.');
  const thinking=chosen.efforts.length?window.prompt(['0. Provider default',...chosen.efforts.map((e,i)=>(i+1)+'. '+e)].join('\n'),'0'):'0';
  if(thinking===null)return false;
  const value=thinking==='0'?undefined:chosen.efforts[Number(thinking)-1];
  if(thinking!=='0'&&!value)throw Error('Invalid thinking effort.');
  account=selected.index;model=chosen.slug;effort=value;return true;
 }
 return {async send(prompt:string){
  if(model===undefined&&!await choose())return;
  const input:Turn[]=[...history,{role:'user',content:prompt}];
  const {text}=await request<{text:string}>({action:'chat',account,model,effort,input});
  if(!text.trim())throw Error('Empty ChatGPT response.');
  return {text,accept(){history.push({role:'user',content:prompt},{role:'assistant',content:text});}};
 }};
}
