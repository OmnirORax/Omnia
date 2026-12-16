import {createClassifiedDraft,DraftRelayError,losslessDraftWorld} from '../../scripts/classified-draft.ts';
import {sameValue} from '../core/equality.ts';
import {createStore} from '../core/store.ts';
import {createDraftClient} from './client.ts';
import {draftRequest} from './request.ts';
export {draftMarkers} from './sync.ts';

type BuildSource={generation:number;source:string;sourceDirty:boolean};
type DraftStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
declare const OMNIUM_BUILD_SOURCE:BuildSource|null;

const groupId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function createHostedDraftClient(storage:DraftStorage,request=draftRequest,build=typeof OMNIUM_BUILD_SOURCE==='undefined'?null:OMNIUM_BUILD_SOURCE){
 const revision=build?.generation===2&&build.sourceDirty===false&&/^[a-f0-9]{40}$/.test(build.source)?build.source:'';
 const bindingKey='omnium.shared-draft.group.1.'+revision;
 const get=()=>{
  const group=storage.getItem(bindingKey);
  if(group!==null&&!groupId.test(group))throw new DraftRelayError(409,'The hosted Shared Draft group binding is invalid.');
  return group??undefined;
 };
 const snapshots=createClassifiedDraft({
  revision,
  binding:{get,bind(group){
   const current=get();
   if(current===group)return;
   if(current!==undefined||!groupId.test(group))throw Error('Shared Draft group binding is immutable.');
   storage.setItem(bindingKey,group);
  }},
  verifyWorld:world=>losslessDraftWorld(createStore,world,sameValue),
  async classified(input){
   const response=await(await request('','POST',input)).json();
   if(!response||!Object.hasOwn(response,'data'))throw new DraftRelayError(502,'Invalid classified Shared Draft response.');
   return response.data;
  },
 });
 return createDraftClient({request,snapshots});
}

