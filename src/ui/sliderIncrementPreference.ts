type Increment={value:number;expression?:string};
/** Cache by mounted control; durable keys use the labelled control and its DOM scope. */
export function sliderIncrementPreference(labelFor:(root:HTMLElement)=>string|undefined,kind='increment'){
 const prefix=`omnium.slider.${kind}.v1:`;
 const keys=new WeakMap<HTMLElement,{label:string;id:string}>(),values=new WeakMap<HTMLElement,{id:string|undefined;entry:Increment|null}>();
 const key=(root:HTMLElement)=>{
  const label=labelFor(root)||root.getAttribute?.('aria-label')||root.getAttribute?.('name')||root.id||(root as HTMLInputElement).labels?.[0]?.textContent?.trim()||'';
  const cached=keys.get(root);if(cached&&(cached.label===label||!root.isConnected))return cached.id;
  if(!root.isConnected||(!label&&!root.parentElement))return;
  const scope:string[]=[];
  for(let node:HTMLElement|null=root;node&&node.tagName!=='BODY';node=node.parentElement){
   if(node.id){scope.unshift('#'+node.id);break;}
   const name=node.getAttribute?.('data-property')??node.getAttribute?.('data-window-id')??node.getAttribute?.('aria-label');
   const siblings=node.parentElement?.children;
   const index=siblings?Array.from(siblings).indexOf(node):0;
   scope.unshift(name??node.tagName+':'+index);
  }
  const result=prefix+JSON.stringify([scope,label]);keys.set(root,{label,id:result});return result;
 };
 return {
  read(root:HTMLElement):Increment|undefined{
   const id=key(root),cached=values.get(root);if(cached&&cached.id===id)return cached.entry??undefined;
   if(!id)return;
   let value:Increment|undefined;
   try{const raw=localStorage.getItem(id);if(raw){const parsed=JSON.parse(raw);if(typeof parsed.value==='number'&&Number.isFinite(parsed.value)&&parsed.value>0)value={value:parsed.value,expression:typeof parsed.expression==='string'?parsed.expression:undefined};}}catch{}
   values.set(root,{id,entry:value??null});return value;
  },
  save(root:HTMLElement,value:number,expression?:string){
   if(!Number.isFinite(value)||value<=0)return;
   const entry={value,expression},id=key(root);values.set(root,{id,entry});
   if(!id)return;
   try{localStorage.setItem(id,JSON.stringify(entry));}catch{}
  }
 };
}
