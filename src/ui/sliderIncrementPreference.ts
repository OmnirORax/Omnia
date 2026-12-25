type Increment={value:number;expression?:string};
const PREFIX='omnium.slider.increment.v1:';
/** Cache by mounted control; durable keys use the labelled control and its DOM scope. */
export function sliderIncrementPreference(labelFor:(root:HTMLElement)=>string|undefined){
 const keys=new WeakMap<HTMLElement,string>(),values=new WeakMap<HTMLElement,Increment|null>();
 const key=(root:HTMLElement)=>{
  const cached=keys.get(root);if(cached)return cached;
  const label=labelFor(root)??root.getAttribute?.('aria-label')??root.getAttribute?.('name')??root.id;
  if(!label||!root.isConnected)return;
  const scope:string[]=[];
  for(let node:HTMLElement|null=root;node&&node.tagName!=='BODY';node=node.parentElement){
   if(node.id){scope.unshift('#'+node.id);break;}
   const name=node.getAttribute?.('data-property')??node.getAttribute?.('data-window-id')??node.getAttribute?.('aria-label');
   const siblings=node.parentElement?.children;
   const index=siblings?Array.from(siblings).indexOf(node):0;
   scope.unshift(name??node.tagName+':'+index);
  }
  const result=PREFIX+JSON.stringify([scope,label]);keys.set(root,result);return result;
 };
 return {
  read(root:HTMLElement):Increment|undefined{
   if(values.has(root))return values.get(root)??undefined;
   const id=key(root);if(!id)return;
   let value:Increment|undefined;
   try{const raw=localStorage.getItem(id);if(raw){const parsed=JSON.parse(raw);if(typeof parsed.value==='number'&&Number.isFinite(parsed.value)&&parsed.value>0)value={value:parsed.value,expression:typeof parsed.expression==='string'?parsed.expression:undefined};}}catch{}
   values.set(root,value??null);return value;
  },
  save(root:HTMLElement,value:number,expression?:string){
   if(!Number.isFinite(value)||value<=0)return;
   const entry={value,expression};values.set(root,entry);const id=key(root);
   if(id)try{localStorage.setItem(id,JSON.stringify(entry));}catch{}
  }
 };
}
