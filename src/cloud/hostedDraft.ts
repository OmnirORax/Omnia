import {createClassifiedDraft,DraftRelayError,losslessDraftWorld} from '../../scripts/classified-draft.ts';
import {sameValue} from '../core/equality.ts';
import {createStore} from '../core/store.ts';
import {createDraftClient} from './client.ts';
import {draftRequest} from './request.ts';
export {draftMarkers} from './sync.ts';

type BuildSource={generation:number;source:string;sourceDirty:boolean};
type DraftStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
declare const OMNIUM_BUILD_SOURCE:BuildSource|null;

export function createHostedDraftClient(_storage:DraftStorage,request=draftRequest,build=typeof OMNIUM_BUILD_SOURCE==='undefined'?null:OMNIUM_BUILD_SOURCE){
 const revision=build?.generation===2&&build.sourceDirty===false&&/^[a-f0-9]{40}$/.test(build.source)?build.source:'';
 const snapshots=createClassifiedDraft({
  revision,
  verifyWorld:world=>losslessDraftWorld(createStore,world,sameValue),
  async classified(input){
   const response=await(await request('','POST',input)).json();
   if(!response||!Object.hasOwn(response,'data'))throw new DraftRelayError(502,'Invalid classified Shared Draft response.');
   return response.data;
  },
 });
 return createDraftClient({request,snapshots});
}

