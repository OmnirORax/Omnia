import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build,createServer} from 'vite';
import config from '../vite.config.mjs';

// Probe the boundary itself; never inspect or execute snapshot implementations.
const retired=fileURLToPath(new URL('../reuse/scene-image-auto-colors/src/scene/autoColors.ts',import.meta.url));
test('production bundling rejects an archived implementation as an entry point',async()=>{
 await assert.rejects(build({configFile:false,plugins:config.plugins,logLevel:'silent',
  build:{write:false,rollupOptions:{input:retired}},
 }),/Inactive \/reuse\/ implementations cannot enter the active application/);
});

test('the dev server refuses direct requests for archived code and manifests',async()=>{
 const server=await createServer({...config,configFile:false,logLevel:'silent',
  optimizeDeps:{...config.optimizeDeps,noDiscovery:true,include:[]},
  server:{...config.server,port:0,host:'127.0.0.1'},
 });
 try{
  await server.listen();const port=server.httpServer.address().port;
  for(const path of ['/reuse/scene-image-auto-colors/package.json','/reuse/scene-image-auto-colors/src/scene/autoColors.ts']){
   assert.equal((await fetch(`http://127.0.0.1:${port}${path}`)).status,403);
  }
 }finally{await server.close();}
});
