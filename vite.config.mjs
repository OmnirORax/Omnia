import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { localDraftPlugin } from './scripts/local-draft-transport.mjs';

import {localChatGPTPlugin} from './scripts/local-chatgpt-transport.mjs';

let provenance;
export default defineConfig({
  base: './',
  build: { rollupOptions: { input: { main: 'index.html', bloomLab: 'bloom-lab.html', bloomTextLab: 'bloom-text-lab.html' } } },
  optimizeDeps: { entries: ['index.html'] },
  server: {
    watch: { ignored: ['**/reuse/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/reuse/**'] },
  },
  plugins: [localDraftPlugin(), localChatGPTPlugin(), {
    name: 'inactive-reuse-boundary',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        let path;
        try { path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
        catch { return next(); }
        if (path.replaceAll('\\', '/').split('/').includes('reuse')) {
          response.statusCode = 403;
          response.end('Inactive /reuse/ implementations are not served.');
          return;
        }
        next();
      });
    },
    load(id) {
      if (id.replaceAll('\\', '/').split('/').includes('reuse')) {
        this.error('Inactive /reuse/ implementations cannot enter the active application.');
      }
    },
  }, {
    name: 'source-provenance',
    apply: 'build',
    config() {
      provenance = {
        generation: 2,
        source: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        sourceDirty: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()),
      };
      return { define: { OMNIUM_BUILD_SOURCE: JSON.stringify(provenance) } };
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'source.json',
        source: JSON.stringify(provenance, null, 2) + '\n',
      });
    },
  }],
});
