import {isDeepStrictEqual} from 'node:util';

export const errorMessage=error=>error instanceof Error?error.message:String(error);

function memory(initial){
 const values=new Map(initial?[[initial.key,initial.text]]:[]);
 return {
  read:null,
  written:null,
  getItem(key){
   const text=values.get(key)??null;
   if(text!==null)this.read={key,text};
   return text;
  },
  setItem(key,text){
   values.set(key,text);
   this.written={key,text};
  },
 };
}

function difference(before,after,path=''){
 if(isDeepStrictEqual(before,after))return;
 if(before&&after&&typeof before==='object'&&typeof after==='object'&&Array.isArray(before)===Array.isArray(after)){
  const child=key=>path+'/'+key.replaceAll('~','~0').replaceAll('/','~1');
  // Report removals before additions or value changes at this level.
  for(const key of Object.keys(before))
   if(!Object.hasOwn(after,key))return {kind:'data_loss',path:child(key)};
  for(const key of Object.keys(before)){
   const change=difference(before[key],after[key],child(key));
   if(change)return change;
  }
  for(const key of Object.keys(after))
   if(!Object.hasOwn(before,key))return {kind:'transformation',path:child(key)};
 }
 return {kind:'transformation',path};
}

function load(createStore,storage,save){
 storage.read=null;
 const store=createStore(storage);
 if(store.message)throw Error(store.message);
 if(storage.read?.key!==save.key||storage.read.text!==save.text)
  throw Error('The store did not read the latest workspace write.');
 return store;
}

function roundTrip(origin,receiver,save){
 const storage=memory(save),expected=JSON.parse(save.text);
 let stage='load';
 try{
  const store=load(receiver,storage,save);
  const loaded=difference(expected,JSON.parse(JSON.stringify(store.world)));
  stage='save';
  // The browser store does not write on open. Its replacement path forces a
  // real write of the loaded world without making an unrelated edit.
  storage.written=null;
  store.replace(store.world);
  if(store.message||!storage.written)throw Error(store.message||'The store did not write the workspace.');
  const written=difference(expected,JSON.parse(storage.written.text));
  if(loaded)return {...loaded,stage:'load'};
  if(written)return {...written,stage:'save'};
  stage='reload';
  const restored=load(origin,storage,storage.written);
  const change=difference(expected,JSON.parse(JSON.stringify(restored.world)));
  if(change)return {...change,stage};
 }catch(error){
  return {kind:stage==='save'?'save_failed':'load_rejected',stage,message:errorMessage(error)};
 }
}

function checkOwner(producer,consumer){
 const reasons=[],fixtures=[];
 for(const {id,edit} of producer.fixtures){
  fixtures.push(id);
  const storage=memory();
  let native;
  try{
   const store=producer.createStore(storage);
   store.change(edit);
   if(store.message||!storage.written)throw Error(store.message||'The fixture did not produce a save.');
   native=roundTrip(producer.createStore,producer.createStore,storage.written);
  }catch(error){
   native={message:errorMessage(error),stage:'produce'};
  }
  if(native){
   reasons.push({...native,kind:'fixture_error',fixture:id,message:native.message??`Native round trip reported ${native.kind} at ${native.path||'/'}.`});
   continue;
  }
  const failure=roundTrip(producer.createStore,consumer.createStore,storage.written);
  if(failure)reasons.push({...failure,fixture:id});
 }
 return {fixtures,reasons};
}

export function checkDirection(producer,consumer){
 const result=checkOwner(producer,consumer);
 for(const [name,owner] of Object.entries(producer.owners??{})){
  const target=consumer.owners?.[name];
  if(!target){
   // First verify the producer's own fixture, so a broken test cannot
   // incorrectly classify a historical revision as incompatible.
   const native=checkOwner(owner,owner);
   result.fixtures.push(...native.fixtures);
   result.reasons.push(...native.reasons);
   for(const fixture of native.fixtures)if(!native.reasons.some(reason=>reason.fixture===fixture))
    result.reasons.push({kind:'load_rejected',stage:'load',fixture,message:'No compatible '+name+' persistence owner was found.'});
   continue;
  }
  const checked=checkOwner(owner,target);
  result.fixtures.push(...checked.fixtures);result.reasons.push(...checked.reasons);
 }
 return result;
}
