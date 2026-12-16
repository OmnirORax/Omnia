import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {authoredWorkspaceFixtures} from '../../tests/fixtures/workspace-appearance.mjs';

export async function loadRevision(root,revision,{allowDuplicateFixtureIds=false}={}){
 const source=path=>import(pathToFileURL(join(root,path)).href);
 const path='tests/fixtures/workspace-compatibility.mjs';
 const {createStore}=await source('src/core/store.ts');
 const fixtures=existsSync(join(root,path))?(await source(path)).workspaceFixtures:await historicalFixtures(source,root);
 if(!Array.isArray(fixtures)||!fixtures.length)throw Error('Expected at least one workspace fixture.');
 if(typeof createStore!=='function')throw Error('The revision does not export createStore.');
 const ids=new Map(),normalized=[];
 for(const [index,fixture] of fixtures.entries()){
  const id=fixture?.id,edit=fixture?.edit,count=typeof id==='string'?(ids.get(id)??0):0;
  if(typeof id!=='string'||!id||typeof edit!=='function'||count&&!allowDuplicateFixtureIds)
   throw Error(`Invalid workspace fixture at index ${index}: id=${JSON.stringify(id)}, edit=${typeof edit}, duplicate=${count>0}.`);
  ids.set(id,count+1);
  normalized.push(count?{...fixture,id:`${id}#${count+1}`}:fixture);
 }
 return {createStore,fixtures:normalized};
}

async function historicalFixtures(source,root){
 const [{addStructure},{writePaint}]=await Promise.all([source('src/core/model.ts'),source('src/core/appearance.ts')]);
 const fixtures=authoredWorkspaceFixtures(addStructure,writePaint);
 // Historical revisions predate the fixture interface. Discover the persisted
 // trail capability rather than relying on one combined-preview commit ID.
 const channels=await source('src/scene/autoColorChannels.ts');
 if(channels.MOTIF_GLOW_CHANNELS.includes('trailGlow')&&existsSync(join(root,'src/properties/mouseTrailSettings.ts'))){
  const [hierarchy,glow,settings]=await Promise.all([
   source('src/scene/autoColors.ts'),source('src/scene/imageV2Settings.ts'),
   source('src/properties/mouseTrailSettings.ts'),
  ]);
  for(const [index,boundary] of ['min','max'].entries()){
   fixtures.push({id:'mouse-trail-settings-'+boundary,edit:world=>{
    world.settings.mouseTrail={
     enabled:index===1,
     ...Object.fromEntries(Object.entries(settings.MOUSE_TRAIL_LIMITS).map(([key,range])=>[key,range[index]])),
    };
   }});
  }
  for(const route of ['ordinary','motif']){
   fixtures.push({id:'mouse-trail-'+route,edit:world=>{
    const keys=hierarchy.paintHierarchyKeys(route,['trailGlow']);
    hierarchy.setPaintHierarchyActive(world,undefined,keys,true);
    if(!hierarchy.paintLeafActive(world.appearance.imageColors.default,route,'trailGlow'))
     throw Error('The saved trail route was not activated.');
   }});
  }
  fixtures.push({id:'mouse-trail-glow-profile',edit:world=>{
   hierarchy.configureImageColorRule(world,undefined,{},true);
   const rule=world.appearance.imageColors.default;
   const keys=hierarchy.paintHierarchyKeys('ordinary',['trailGlow']);
   rule.imageV2.glowProfiles=glow.editGlowLeaves(rule.imageV2,keys,{spread:60});
   if(rule.imageV2.glowProfiles['ordinary:trailGlow']?.spread!==60)
    throw Error('The saved trail profile was not set.');
  }});
 }

 return fixtures;
}
