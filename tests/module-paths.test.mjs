import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// Vite's extensionless resolution must not depend on filesystem casing.
function modulePathConflicts(paths){
 const groups=new Map();
 for(const path of new Set(paths)){
  if(!/\.(?:[cm]?[jt]s|[jt]sx|json)$/i.test(path))continue;
  const key=path.replace(/\.[^.]+$/,'').toLowerCase();
  const group=groups.get(key)??[];
  group.push(path);groups.set(key,group);
 }
 return [...groups.values()].filter(group=>group.length>1).map(group=>group.sort());
}

test('module path guard detects case and extension ambiguity but permits distinct names and declaration companions',()=>{
 assert.deepEqual(modulePathConflicts([
  'src/HoverPreview.tsx','src/hoverPreview.ts',
  'src/Model.js','src/model.js',
  'src/Dial.ts','src/Dial.json',
  'src/PropertyTreeView.tsx','src/propertyTree.ts',
  'src/kernel.mjs','src/kernel.d.mts',
  'other/Model.js',
 ]),[
  ['src/HoverPreview.tsx','src/hoverPreview.ts'],
  ['src/Model.js','src/model.js'],
  ['src/Dial.json','src/Dial.ts'],
 ]);
});

test('active module paths are unambiguous on case-insensitive filesystems',()=>{
 // Git retains original path spelling even on case-insensitive hosts.
 // Include new, non-ignored files so local tests catch violations before staging.
 const paths=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard','--','.',':(exclude)reuse/**'],{
  cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',
 }).split('\0');
 assert.deepEqual(modulePathConflicts(paths),[],'Rename conflicting modules to distinct descriptive names.');
});
