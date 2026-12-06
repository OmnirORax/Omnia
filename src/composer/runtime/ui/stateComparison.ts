/** One temporary comparison point shared by state owners. Never invokes history writes. */
export type ComparisonAdapter={
 read:()=>unknown;
 show:(value:any)=>void;
 clear:()=>void;
};
type Mode='none'|'before'|'after';
type Snapshot={adapter:ComparisonAdapter;value:unknown};
export function createStateComparison(){
 const adapters=new Map<string,ComparisonAdapter>(),listeners=new Set<()=>void>();
 let baseline=new Map<string,Snapshot>(),mode:Mode='none';
 const notify=()=>{for(const listener of listeners)listener();};
 function showAfter(){
  if(mode!=='before')return;
  mode='after';let error:unknown;
  for(const {adapter} of [...baseline.values()].reverse())try{adapter.clear();}catch(e){error??=e;}
  notify();if(error)throw error;
 }
 function remove(owner:string,adapter:ComparisonAdapter){
  if(adapters.get(owner)!==adapter)return;
  adapters.delete(owner);
  if(baseline.get(owner)?.adapter===adapter){
   try{if(mode==='before')adapter.clear();}
   finally{baseline.delete(owner);if(!baseline.size)mode='none';notify();}
  }
 }
 return {
  get mode(){return mode;},
  subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
  register(owner:string,adapter?:ComparisonAdapter){
   const old=adapters.get(owner);if(old)remove(owner,old);
   if(!adapter)return()=>{};
   adapters.set(owner,adapter);return()=>remove(owner,adapter);
  },
  capture(){
   showAfter();
   const next=new Map<string,Snapshot>();
   for(const [owner,adapter]of adapters)next.set(owner,{adapter,value:structuredClone(adapter.read())});
   baseline=next;mode=baseline.size?'after':'none';notify();
  },
  toggle(){
   if(mode==='none'){this.capture();return;}
   if(mode==='before'){showAfter();return;}
   mode='before';const shown:ComparisonAdapter[]=[];
   try{
    for(const {adapter,value} of baseline.values()){shown.push(adapter);adapter.show(value);}
   }catch(error){
    mode='after';for(const adapter of shown.reverse())try{adapter.clear();}catch{/* Preserve the original error. */}
    notify();throw error;
   }
   notify();
  },
  clear(){showAfter();baseline.clear();mode='none';notify();},
 };
}
export type StateComparison=ReturnType<typeof createStateComparison>;
