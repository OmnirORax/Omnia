import {draftServer} from '../../../src/cloud/server.ts';
import {productionWorkspaceCompatibility} from '../../../src/backend/workspaceCompatibility.ts';
const compatibility=productionWorkspaceCompatibility(Deno.env.get('OMNIUM_COMPATIBILITY_GITHUB_TOKEN'),true);
Deno.serve((request:Request)=>draftServer(request,{url:Deno.env.get('SUPABASE_URL')!,key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,ownerEmail:Deno.env.get('OMNIUM_SHARED_DRAFT_OWNER_EMAIL'),compatibility}));
// The deployment-bundle contract checks execute the same canonical transfer validator.
export {checkedWorld as validateDraftWorld} from '../../../src/core/transfer.ts';
