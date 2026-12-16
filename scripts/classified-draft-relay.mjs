import {isDeepStrictEqual} from 'node:util';
import {createClassifiedDraft,DraftRelayError,losslessDraftWorld as checkWorld} from './classified-draft.ts';

export {DraftRelayError};
export const losslessDraftWorld=(createStore,world)=>checkWorld(createStore,world,isDeepStrictEqual);

export function classifiedDraftRelay(options){
 const snapshots=createClassifiedDraft(options);
 let intent;
 const requireLauncher=()=>{
  if(!options.revision||!options.binding)throw new DraftRelayError(409,'Open this revision in the workspace launcher to sync Shared Draft.');
 };
 return {
  requireLauncher,
  begin(choice){
   if(choice!=='local'&&choice!=='remote'&&choice!=='auto')throw new DraftRelayError(400,'Choose Push or Pull to start a Shared Draft transfer.');
   snapshots.reset();intent=choice;
  },
  pushing:()=>intent==='local'||intent==='auto',
  async load(){const loaded=await snapshots.load(intent);if(intent==='remote')intent='auto';return loaded;},
  save:input=>{
   if(intent!=='local'&&intent!=='auto')throw new DraftRelayError(400,'Start an explicit Push before saving the Shared Draft.');
   return snapshots.save(input);
  },
 };
}
