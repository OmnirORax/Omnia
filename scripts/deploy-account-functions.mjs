import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';import {resolve} from 'node:path';
import {compatibilityFingerprint,compatibilityStatusContext,compatibilityStatusDescription} from './workspace-version-launcher.mjs';
const ref='tqjjcabekjjmmspttbli';
const base=`https://api.supabase.com/v1/projects/${ref}/functions`;
const functions=['backend','account-workspace','site-draft'];
const imports={'@supabase/supabase-js':'npm:@supabase/supabase-js@2.118.0',three:'npm:three@0.186.1'};
export async function buildAccountFunction(name){
 if(!functions.includes(name))throw Error('Unknown cloud function.');
 const define={
  OMNIUM_COMPATIBILITY_CONTEXT:JSON.stringify(compatibilityStatusContext('0'.repeat(40),compatibilityFingerprint(process.cwd())).slice(0,-40)),
  OMNIUM_COMPATIBLE_STATUS:JSON.stringify(compatibilityStatusDescription('compatible')),
  OMNIUM_INCOMPATIBLE_STATUS:JSON.stringify(compatibilityStatusDescription('incompatible')),
 };
 const output=await build({entryPoints:[`supabase/functions/${name}/index.ts`],bundle:true,write:false,platform:'neutral',format:'esm',target:'es2023',external:name==='site-draft'?[]:Object.keys(imports),define,metafile:true,logLevel:'silent'});
 if(output.outputFiles.length!==1||name==='site-draft'&&Object.values(output.metafile.outputs).some(file=>file.imports.length))throw Error('Expected one self-contained draft service module.');
 return output.outputFiles[0].text;
}
export async function deployAccountFunctions({token,mode='plan',fetcher=fetch}){
 if(!token)throw Error('SUPABASE_ACCESS_TOKEN is missing.');if(!['plan','verify','apply'].includes(mode))throw Error('Choose plan, verify or apply.');
 const bundled=[];
 for(const name of functions)bundled.push({name,code:await buildAccountFunction(name)});
 if(mode==='plan')return {mode,functions:bundled.map(({name,code})=>({name,bytes:Buffer.byteLength(code)}))};
 const headers={Authorization:`Bearer ${token}`};
 const metadata=async name=>{
  const response=await fetcher(`${base}/${name}`,{headers,signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error(`Function ${name} metadata unavailable (HTTP ${response.status}).`);
  return response.json();
 };
 // This existing Access-authenticated function must not be recreated or silently
 // switched to Supabase JWT verification. Preflight before any function writes.
 const existing=await metadata('site-draft');
 if(existing.slug!=='site-draft'||existing.status!=='ACTIVE'||existing.verify_jwt!==false||existing.import_map!==false||!existing.id||!Number.isSafeInteger(existing.version))throw Error('Unexpected site-draft configuration; deployment stopped.');
 if(mode==='apply'){
  const response=await fetcher(`https://api.supabase.com/v1/projects/${ref}/secrets`,{headers,signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Could not verify Shared Draft owner configuration. Deployment stopped.');
  const secrets=await response.json();
  if(!Array.isArray(secrets)||!secrets.some(secret=>secret?.name==='OMNIUM_SHARED_DRAFT_OWNER_EMAIL'))throw Error('Set OMNIUM_SHARED_DRAFT_OWNER_EMAIL in Supabase Edge Function secrets before deployment.');
 }
 const deployed=[];
 for(const {name,code} of bundled){
  const draft=name==='site-draft',form=new FormData();
  form.append('metadata',JSON.stringify({name,entrypoint_path:'index.ts',...(!draft?{import_map_path:'deno.json'}:{}),verify_jwt:false}));
  form.append('file',new File([code],'index.ts',{type:'application/typescript'}));
  if(!draft)form.append('file',new File([JSON.stringify({imports})],'deno.json',{type:'application/json'}));
  const response=await fetcher(`${base}/deploy?slug=${name}${mode==='verify'?'&bundleOnly=1':''}`,{method:'POST',headers,body:form,signal:AbortSignal.timeout(180000)});
  if(!response.ok)throw Error(`Function ${name} deployment failed (HTTP ${response.status}).`);
  if(mode==='verify'){await response.arrayBuffer();deployed.push({name,verified:true});continue;}
  const result=await response.json();if(result.status!=='ACTIVE')throw Error(`Function ${name} is not active.`);
  if(!draft){deployed.push({name,version:result.version});continue;}
  // Verify the exact deployment receipt against independently retrieved metadata.
  const active=await metadata(name);
  const mismatches=[
   ['receipt.slug',result.slug!==name],
   ['active.slug',active.slug!==name],
   ['active.id',active.id!==existing.id],
   ['receipt.id',result.id!==existing.id],
   ['active.status',active.status!=='ACTIVE'],
   ['active.verify_jwt',active.verify_jwt!==false],
   ['active.import_map',active.import_map!==false],
   ['receipt.version invalid or decreased',!Number.isSafeInteger(result.version)||result.version<existing.version],
   ['active.version differs from receipt',active.version!==result.version],
   ['receipt.ezbr_sha256 invalid',!(/^[a-f0-9]{64}$/i.test(result.ezbr_sha256??''))],
   ['active.ezbr_sha256 differs from receipt',active.ezbr_sha256!==result.ezbr_sha256],
   // An identical redeployment may retain its version. It must also retain
   // its existing bundle identity and pass the exact source and auth checks below.
   ['unchanged version with changed bundle checksum',result.version===existing.version&&result.ezbr_sha256!==existing.ezbr_sha256],
  ].filter(([,failed])=>failed).map(([field])=>field);
  if(mismatches.length)throw Error('site-draft deployment readback mismatch: '+mismatches.join('; ')+'.');
  // Request the same server-side source extraction used by Supabase CLI downloads.
  // Matching the downloaded module to the regression-tested upload proves which
  // validator is hosted; matching metadata alone cannot establish source parity.
  const body=await fetcher(`${base}/${name}/body`,{headers:{...headers,Accept:'multipart/form-data'},signal:AbortSignal.timeout(30000)});
  if(!body.ok)throw Error(`site-draft source readback unavailable (HTTP ${body.status}).`);
  const formType=body.headers.get('content-type')??'';
  if(!/^multipart\/form-data;/i.test(formType))throw Error('Unexpected site-draft source readback format.');
  const downloaded=await body.formData();
  const modules=[...downloaded.values()].filter(value=>value instanceof File);
  if(modules.length!==1||!/(^|\/)index\.ts$/.test(modules[0].name)||await modules[0].text()!==code)throw Error('Deployed site-draft source differs from the tested upload bundle.');
  const confirmed=await metadata(name);
  if(confirmed.id!==active.id||confirmed.version!==active.version||confirmed.ezbr_sha256!==active.ezbr_sha256||confirmed.status!=='ACTIVE'||confirmed.verify_jwt!==false||confirmed.import_map!==false)throw Error('site-draft changed during source verification.');
  // Never send a valid identity or a draft payload in a production verification.
  const anonymous=await fetcher(`https://${ref}.supabase.co/functions/v1/site-draft`,{redirect:'manual',signal:AbortSignal.timeout(15000)});
  if(anonymous.status!==401||(await anonymous.json().catch(()=>null))?.error!=='Access session could not be verified. Reload this preview and retry.')throw Error('site-draft did not reject anonymous access as expected.');
  deployed.push({name,version:active.version,verify_jwt:active.verify_jwt,source_sha256:createHash('sha256').update(code).digest('hex'),ezbr_sha256:active.ezbr_sha256,source_readback:'matched',anonymous:'rejected'});
 }
 return {mode,deployed};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{console.log(JSON.stringify(await deployAccountFunctions({token:process.env.SUPABASE_ACCESS_TOKEN,mode:process.argv[2]??'plan'})));}catch(error){console.error(error.message);process.exitCode=1;}}
