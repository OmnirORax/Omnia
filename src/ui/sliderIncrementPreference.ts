type Increment={value:number;expression?:string};
/** A stable labelled window scope survives window ordering and DOM recreation.
 * Read the previous full-path key as a fallback for existing preferences. */
export function sliderPreference<T>(labelFor:(root:HTMLElement)=>string|undefined,kind:string,decode:(value:unknown)=>T|undefined,explicitId?:(root:HTMLElement)=>string|undefined){
 const prefix=`omnium.slider.${kind}.v1:`;
 const keys=new WeakMap<HTMLElement,{label:string;id:string;legacy:string}>(),values=new WeakMap<HTMLElement,{id:string|undefined;entry:T|null;raw?:string}>();
 const sharedValues=new Map<string,{id:string|undefined;entry:T|null;raw?:string}>();
 const cachedValue=(root:HTMLElement,id?:string)=>explicitId?.(root)&&id?sharedValues.get(id):values.get(root);
 const cacheValue=(root:HTMLElement,value:{id:string|undefined;entry:T|null;raw?:string})=>{if(explicitId?.(root)&&value.id)sharedValues.set(value.id,value);else values.set(root,value);};
 const key=(root:HTMLElement)=>{
  const label=labelFor(root)||root.getAttribute?.('aria-label')||root.getAttribute?.('name')||root.id||(root as HTMLInputElement).labels?.[0]?.textContent?.trim()||'';
  const cached=keys.get(root);if(cached&&(cached.label===label||!root.isConnected))return cached;
  if(!root.isConnected||(!label&&!root.parentElement))return;
  const scope:string[]=[];let stable:string[]|undefined;
  for(let node:HTMLElement|null=root;node&&node.tagName!=='BODY';node=node.parentElement){
   if(node.id){scope.unshift('#'+node.id);break;}
   const name=node.getAttribute?.('data-property')??node.getAttribute?.('data-window-id')??node.getAttribute?.('aria-label');
   const siblings=node.parentElement?.children,index=siblings?Array.from(siblings).indexOf(node):0;
   scope.unshift(name??node.tagName+':'+index);
   if(!stable&&(node.getAttribute?.('data-window-id')||node.getAttribute?.('role')==='dialog'&&name))stable=[...scope];
  }
  const id=prefix+JSON.stringify(explicitId?.(root)?['owner',explicitId(root)]:[stable??scope,label]),legacy=prefix+JSON.stringify(explicitId?.(root)?[stable??scope,label]:[scope,label]);
  const result={label,id,legacy};keys.set(root,result);return result;
 };
 return {
  identity:(root:HTMLElement)=>key(root)?.id,
  read(root:HTMLElement):T|undefined{
   const identity=key(root),id=identity?.id,cached=cachedValue(root,id);if(cached&&cached.id===id)return cached.entry??undefined;
   if(!identity||!id)return;
   let entry:T|undefined,raw:string|undefined;
   try{const current=localStorage.getItem(id);const stored=current??(identity.legacy!==id?localStorage.getItem(identity.legacy):null);if(stored){entry=decode(JSON.parse(stored));raw=current??undefined;}}catch{}
   cacheValue(root,{id,entry:entry??null,raw});return entry;
  },
  save(root:HTMLElement,entry:T){
   const id=key(root)?.id,raw=JSON.stringify(entry),cached=cachedValue(root,id);cacheValue(root,{id,entry,raw});
   if(!id||cached?.id===id&&cached.raw===raw)return;
   try{localStorage.setItem(id,raw);}catch{}
  }
 };
}
export function sliderIncrementPreference(labelFor:(root:HTMLElement)=>string|undefined,kind='increment',explicitId?:(root:HTMLElement)=>string|undefined){
 const preference=sliderPreference<Increment>(labelFor,kind,value=>{
  const parsed=value as Partial<Increment>|null;
  if(parsed&&typeof parsed.value==='number'&&Number.isFinite(parsed.value)&&parsed.value>0)return {value:parsed.value,expression:typeof parsed.expression==='string'?parsed.expression:undefined};
 },explicitId);
 return {read:preference.read,save(root:HTMLElement,value:number,expression?:string){if(Number.isFinite(value)&&value>0)preference.save(root,{value,expression});}};
}

