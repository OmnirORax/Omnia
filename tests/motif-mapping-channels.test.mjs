import test from 'node:test';
import {normalizeImageColorRule} from '../src/core/compatibility/imageColors.ts';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {AUTO_COLOR_CHANNELS,MOTIF_GLOW_CHANNELS,isNativePaintLeaf,motifAutoChannel} from '../src/scene/autoColorChannels.ts';
import {configureImageColorRule,configureMotifMapping,motifMappingEnabled,motifMappingChannel,ruleAuto,setMotifMappingChannel,setAutoColorChannel,selectedPaintRouteValues,setSelectedPaintRoute,paintHierarchyKeys,paintLeafActive,paintLeafLocked,setPaintHierarchyActive,setPaintHierarchyLocked,setPaintCarrierLocked,unlockedPaintKeys,unlockedPaintCarrierKeys,ruleAutoGlow} from '../src/scene/autoColors.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW} from '../src/properties/uiEmission.ts';
import {imageV2Palette,motifMapped,motifGlowSettings,effectiveMotifGlow,validImageV2Settings,editGlowProfiles,motifGlowProfile,editGlowLeaves,glowLeafProfile,editPaintTuning,paintLeafTuning,effectivePaintTuning,DEFAULT_PAINT_TUNING} from '../src/scene/imageV2Settings.ts';
const rule=world=>world.appearance?.imageColors?.default;
const mapped=world=>AUTO_COLOR_CHANNELS.filter(channel=>motifMappingChannel(rule(world),channel));
const automatic=world=>AUTO_COLOR_CHANNELS.filter(channel=>ruleAuto(rule(world),channel));

test('carrier lock migration keeps preset-capture projections aligned with the canonical AC carrier',()=>{
 const world=emptyWorld();configureImageColorRule(world,undefined,{},true);
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys(),false);
 const motifText=paintHierarchyKeys('motif',['text']);
 setPaintHierarchyActive(world,undefined,motifText,true);
 setPaintHierarchyLocked(world,undefined,motifText,false,true);
 assert.deepEqual(unlockedPaintKeys(rule(world)),motifText,'legacy route APIs retain their source-specific projection');
 const carrierText=paintHierarchyKeys('ordinary',['text']);
 setPaintCarrierLocked(world,undefined,carrierText,false,true);
 assert.equal(rule(world).enabled,true);
 assert.equal(motifMappingEnabled(rule(world)),false);
 assert.deepEqual(rule(world).acChannels,['text']);
 assert.deepEqual(unlockedPaintCarrierKeys(rule(world)),carrierText,'canonical AC exposes one editable key per carrier');
});

test('each motif channel can activate mapping exclusively from off using AC',()=>{
 for(const channel of AUTO_COLOR_CHANNELS){
  const world=emptyWorld();
  setMotifMappingChannel(world,undefined,channel,true);
  assert.equal(motifMappingEnabled(rule(world)),true);
  assert.deepEqual(mapped(world),[channel]);
  assert.deepEqual(automatic(world),[channel]);
  assert.equal(rule(world).imageV2.uiEmission.enabled,true);
 }
});
test('motif channel switching preserves active AC and restores raw inheritance',()=>{
 const world=emptyWorld();
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,fillGain:1.6};
 configureImageColorRule(world,undefined,{uiEmission},true);
 setMotifMappingChannel(world,undefined,'background',true);
 assert.deepEqual(mapped(world),['background']);
 assert.deepEqual(automatic(world),AUTO_COLOR_CHANNELS);
 setMotifMappingChannel(world,undefined,'text',true);
 assert.deepEqual(mapped(world),['text','background']);
 configureMotifMapping(world,undefined,{},false);
 assert.deepEqual(mapped(world),[]);
 assert.deepEqual(automatic(world),AUTO_COLOR_CHANNELS);
 assert.deepEqual(rule(world).imageV2.uiEmission,uiEmission);
 configureMotifMapping(world,undefined,{},true);
 assert.deepEqual(mapped(world),['text','background']);
 assert.equal(motifMapped(imageV2Palette(rule(world).imageV2),'text'),true);
 assert.equal(motifMapped(imageV2Palette(rule(world).imageV2),'textGlow'),false);
});
test('pattern selection is independent of motif classification',()=>{
 const world=emptyWorld();
 configureMotifMapping(world,undefined,{centerImagePixels:true,motifFit:true});
 assert.equal(motifMappingEnabled(rule(world)),false);
 const p=imageV2Palette(rule(world).imageV2);
 assert.equal(p.centerImagePixels,true);assert.equal(p.motifFit,true);
 assert.equal(p.uiEmission.enabled,true);
});

test('window backgrounds independently select the ordinary or motif source, like other surfaces',()=>{
 const palette={version:2,mode:'text',colors:['#ff0000','#00ff00'],weights:[.1,.9],dominantColor:'#0000ff',motifMapping:true};
 assert.equal(motifMapped({...palette,motifChannels:['border']},'background'),false);
 assert.equal(motifMapped({...palette,motifChannels:['background']},'background'),true);
 assert.equal(motifMapped({...palette,motifMapping:false,motifChannels:['background']},'background'),false);
});

test('legacy glow mapping expands to independent source routes without changing AC participation',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{motifMapping:true,motifChannels:['text','textGlow']},true);
 const palette=()=>imageV2Palette(rule(world).imageV2);
 for(const channel of ['glyphGlow','borderGlow','nodeGlow','binderGlow'])assert.ok(motifMapped(palette(),channel));
 assert.equal(motifMapped(palette(),'checkbox'),false);
 setMotifMappingChannel(world,undefined,'borderGlow',false);
 assert.equal(motifMapped(palette(),'borderGlow'),false);
 for(const channel of ['glyphGlow','nodeGlow','binderGlow'])assert.ok(motifMapped(palette(),channel));
 assert.equal(ruleAuto(rule(world),'textGlow'),true);
 setMotifMappingChannel(world,undefined,'checkbox',true);
 setMotifMappingChannel(world,undefined,'text',false);
 assert.equal(motifMapped(palette(),'checkbox'),true);
 assert.equal(motifMapped(palette(),'text'),false);
});
test('checkbox mapping can be activated independently of automatic text',()=>{
 const world=emptyWorld();
 setMotifMappingChannel(world,undefined,'checkbox',true);
 assert.ok(motifMappingChannel(rule(world),'checkbox'));
 assert.equal(ruleAuto(rule(world),'text'),false);
 assert.equal(motifMappingChannel(rule(world),'text'),false);
});

test('motif glow intensity and spread are independent of unmapped AC and preserve existing settings',()=>{
 const uiEmission={...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,stops:2,uniform:1,spread:30}};
 const legacy={uiEmission,motifMapping:true,motifChannels:['glyphGlow']};
 const old=imageV2Palette(legacy),base=effectiveMotifGlow(old,'textGlow');
 assert.deepEqual(motifGlowSettings(old),{stops:2,uniform:1,spread:30});
 const motifGlow={stops:5,uniform:3,spread:80};
 const next={...legacy,motifGlow};
 const p=imageV2Palette(next);
 assert.ok(validImageV2Settings(next));
 assert.deepEqual(effectiveMotifGlow(p,'textGlow'),{...base,...motifGlow,textureSpread:30});
 assert.deepEqual(effectiveMotifGlow(p,'borderGlow'),base);
 assert.deepEqual(effectiveMotifGlow(p,'textGlow',false),base);
 assert.deepEqual(effectiveMotifGlow({...p,motifMapping:false},'textGlow'),base);
 const changed={...p,uiEmission:{...uiEmission,glow:{...uiEmission.glow,stops:8,uniform:7,spread:4}}};
 const g=effectiveMotifGlow(changed,'textGlow');
 assert.deepEqual([g.stops,g.uniform,g.spread,g.textureSpread],[5,3,80,4]);
 assert.equal(effectiveMotifGlow(changed,'borderGlow').stops,8);
 assert.deepEqual(motifGlowSettings(JSON.parse(JSON.stringify(p))),motifGlow);
 for(const invalid of [{...motifGlow,spread:181},{...motifGlow,uniform:-1},{...motifGlow,stops:23},{spread:20},null])
  assert.equal(validImageV2Settings({...next,motifGlow:invalid}),false);
});

test('shared glow editor isolates unselected motif settings and edits both profiles by delta',()=>{
 const base={...DEFAULT_AC_GLOW,spread:30,stops:2,textAccumulationLimit:4};
 const settings={motifMapping:true,motifChannels:['nodeGlow','glyphGlow'],uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:base},motifGlow:{stops:5,uniform:3,spread:80}};
 const ordinary=editGlowProfiles(settings,{ordinary:true,motif:false},{textAccumulationLimit:null,distribution:.5,stops:8});
 assert.equal(ordinary.glow.textAccumulationLimit,null);assert.equal(ordinary.motifGlow.textAccumulationLimit,4);assert.equal(ordinary.motifGlow.distribution,-1);
 assert.equal(ordinary.motifGlow.stops,5);assert.ok(validImageV2Settings({...settings,motifGlow:ordinary.motifGlow}));
 const next={...settings,uiEmission:{...settings.uiEmission,glow:ordinary.glow},motifGlow:ordinary.motifGlow};
 assert.equal(effectiveMotifGlow(next,'nodeGlow').textAccumulationLimit,4);
 const motif=editGlowProfiles(next,{ordinary:false,motif:true},{textAccumulationLimit:null,highlight:.7});
 assert.equal(motif.glow.highlight,base.highlight);assert.equal(motif.motifGlow.highlight,.7);
 const both=editGlowProfiles(next,{ordinary:true,motif:true},g=>({uniform:g.uniform+1}));
 assert.equal(both.glow.uniform,base.uniform+1);assert.equal(both.motifGlow.uniform,4);
 assert.equal(motifGlowProfile({...next,motifGlow:JSON.parse(JSON.stringify(motif.motifGlow))}).textAccumulationLimit,null);
});

test('accumulation capture is evaluated separately for selected profiles',()=>{
 const settings={motifMapping:true,uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,spread:10}},motifGlow:{stops:0,uniform:0,spread:40}};
 const edited=editGlowProfiles(settings,{ordinary:true,motif:true},g=>({textAccumulationLimit:g.spread*g.spread}));
 assert.equal(edited.glow.textAccumulationLimit,100);assert.equal(edited.motifGlow.textAccumulationLimit,1600);
});

test('shared paint routing preserves motif assignments when the AC gate is paused',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{},true);
 for(const channel of ['background','icon',...MOTIF_GLOW_CHANNELS])setMotifMappingChannel(world,undefined,channel,true);
 for(const channel of ['background','icon','textGlow']){
  setAutoColorChannel(world,undefined,channel,false);
  assert.equal(ruleAuto(rule(world),channel),false);
  setAutoColorChannel(world,undefined,channel,true);
  assert.equal(ruleAuto(rule(world),channel),true);
 }
 for(const channel of ['background','icon',...MOTIF_GLOW_CHANNELS]){
  assert.equal(motifMappingChannel(rule(world),channel),true);
  assert.equal(ruleAuto(rule(world),motifAutoChannel(channel)),true);
 }
 assert.equal(motifAutoChannel('checkbox'),undefined);
});

test('one destination toggle edits only selected routing consumers',()=>{
 const world=emptyWorld(),ac={ordinary:true,motif:false},motif={ordinary:false,motif:true},both={ordinary:true,motif:true};
 configureImageColorRule(world,undefined,{},true);
 setSelectedPaintRoute(world,undefined,motif,'background',true);
 assert.deepEqual(selectedPaintRouteValues(rule(world),both,'background'),[true,true]);
 setSelectedPaintRoute(world,undefined,motif,'background',false);
 assert.deepEqual(selectedPaintRouteValues(rule(world),both,'background'),[true,false]);
 setSelectedPaintRoute(world,undefined,both,'icon',false);
 assert.deepEqual(selectedPaintRouteValues(rule(world),both,'icon'),[false,false]);
 setSelectedPaintRoute(world,undefined,both,'icon',true);
 assert.deepEqual(selectedPaintRouteValues(rule(world),both,'icon'),[true,true]);
 setSelectedPaintRoute(world,undefined,ac,'icon',false);
 assert.deepEqual(selectedPaintRouteValues(rule(world),both,'icon'),[false,true]);
 setSelectedPaintRoute(world,undefined,motif,'nodeGlow',true);
 assert.deepEqual(selectedPaintRouteValues(rule(world),both,'nodeGlow'),[true]);
 assert.deepEqual(selectedPaintRouteValues(rule(world),ac,'nodeGlow'),[]);
 assert.equal(selectedPaintRouteValues(rule(world),both,'textGlow').length,1+MOTIF_GLOW_CHANNELS.length);
 assert.equal(selectedPaintRouteValues(rule(world),ac,'checkbox').length,0);
});
test('selected routing can activate motifs from off without enrolling unrelated paint',()=>{
 const world=emptyWorld(),both={ordinary:true,motif:true};
 setSelectedPaintRoute(world,undefined,both,'background',true);
 assert.deepEqual(automatic(world),['background']);
 assert.deepEqual(mapped(world),['background']);
 setSelectedPaintRoute(world,undefined,both,'enabled',false);
 assert.deepEqual(selectedPaintRouteValues(rule(world),both,'enabled'),[false,false]);
 setSelectedPaintRoute(world,undefined,both,'enabled',true);
 assert.deepEqual(selectedPaintRouteValues(rule(world),both,'enabled'),[true,true]);
 assert.deepEqual(automatic(world),['background']);
 assert.deepEqual(mapped(world),['background']);
});

test('hierarchy activation transfers ownership without changing edit locks',()=>{
 const world=emptyWorld(),ac=paintHierarchyKeys('ordinary',['nodeGlow']),motif=paintHierarchyKeys('motif',['nodeGlow']);
 setPaintHierarchyActive(world,undefined,ac,true);
 assert.equal(paintLeafActive(rule(world),'ordinary','nodeGlow'),true);
 assert.equal(paintLeafActive(rule(world),'motif','nodeGlow'),false);
 assert.equal(paintLeafLocked(rule(world),'ordinary','nodeGlow'),true);
 setPaintHierarchyLocked(world,undefined,ac,false);
 setPaintHierarchyActive(world,undefined,motif,true);
 assert.equal(paintLeafActive(rule(world),'ordinary','nodeGlow'),false);
 setPaintHierarchyActive(world,undefined,ac,false);
 assert.equal(paintLeafActive(rule(world),'motif','nodeGlow'),true);
 assert.equal(paintLeafLocked(rule(world),'ordinary','nodeGlow'),false);
 assert.equal(ruleAutoGlow(rule(world),'nodeGlow'),true);
 assert.equal(ruleAutoGlow(rule(world),'binderGlow'),false);
 setPaintHierarchyActive(world,undefined,motif,false);
 assert.equal(rule(world).enabled,false);
 assert.equal(paintLeafLocked(rule(world),'ordinary','nodeGlow'),false);
});
test('retained glow overrides apply only to unlocked leaves, including inactive leaves',()=>{
 const world=emptyWorld(),node=paintHierarchyKeys('ordinary',['nodeGlow']),border=paintHierarchyKeys('ordinary',['borderGlow']);
 setPaintHierarchyActive(world,undefined,node,true);
 setPaintHierarchyLocked(world,undefined,node,false);
 const settings=rule(world).imageV2;
 const profiles=editGlowLeaves(settings,node,{stops:4,spread:60});
 const edited={...settings,glowProfiles:profiles};
 assert.equal(glowLeafProfile(edited,'ordinary','nodeGlow').stops,4);
 assert.equal(glowLeafProfile(edited,'ordinary','borderGlow').stops,DEFAULT_AC_GLOW.stops);
 assert.equal(glowLeafProfile(edited,'motif','nodeGlow').stops,4);
 assert.equal(effectiveMotifGlow(imageV2Palette(edited),'nodeGlow').spread,60);
 assert.ok(validImageV2Settings(edited));
 rule(world).imageV2=edited;
 setPaintHierarchyActive(world,undefined,node,false);
 setPaintHierarchyActive(world,undefined,border,true);
 assert.equal(rule(world).imageV2.glowProfiles.nodeGlow.spread,60);
 setPaintHierarchyActive(world,undefined,node,true);
 assert.equal(effectiveMotifGlow(imageV2Palette(rule(world).imageV2),'nodeGlow').spread,60);
});

 test('compact grouped targets change paint and glow together, with independent source state',()=>{
 const world=emptyWorld(),leaves=['border','borderGlow'],ac=paintHierarchyKeys('ordinary',leaves),motif=paintHierarchyKeys('motif',leaves);
 setPaintHierarchyActive(world,undefined,ac,true);
 assert.ok(leaves.every(l=>paintLeafActive(rule(world),'ordinary',l)));
 assert.ok(ruleAuto(rule(world),'border'));assert.ok(ruleAutoGlow(rule(world),'borderGlow'));
 setPaintHierarchyLocked(world,undefined,ac,false);
 setPaintHierarchyActive(world,undefined,motif,true);
 assert.ok(leaves.every(l=>paintLeafActive(rule(world),'motif',l)));
 setPaintHierarchyActive(world,undefined,ac,false);
 assert.ok(ruleAuto(rule(world),'border'));assert.ok(ruleAutoGlow(rule(world),'borderGlow'));
 assert.ok(leaves.every(l=>!paintLeafLocked(rule(world),'ordinary',l)));
 setPaintHierarchyActive(world,undefined,motif,false);
 assert.equal(ruleAuto(rule(world),'border'),false);assert.equal(ruleAutoGlow(rule(world),'borderGlow'),false);
});
test('ordinary checkbox paint participates independently from text and motif paint',()=>{
 const world=emptyWorld(),ac=paintHierarchyKeys('ordinary',['checkbox']),m=paintHierarchyKeys('motif',['checkbox']);
 assert.equal(ac.length,1);
 setPaintHierarchyActive(world,undefined,ac,true);
 assert.ok(paintLeafActive(rule(world),'ordinary','checkbox'));
 assert.equal(ruleAuto(rule(world),'text'),false);assert.equal(paintLeafActive(rule(world),'motif','checkbox'),false);
 setPaintHierarchyActive(world,undefined,m,true);
 setPaintHierarchyActive(world,undefined,ac,false);
 assert.ok(paintLeafActive(rule(world),'motif','checkbox'));
 assert.equal(paintLeafActive(rule(world),'ordinary','checkbox'),false);
});

test('paint tuning follows independent source and target locks, with neutral defaults',()=>{
 const world=emptyWorld(),ac=paintHierarchyKeys('ordinary',['background','button']),m=paintHierarchyKeys('motif',['background']);
 setPaintHierarchyActive(world,undefined,ac,true);setPaintHierarchyActive(world,undefined,m,true);
 setPaintHierarchyLocked(world,undefined,ac,true);setPaintHierarchyLocked(world,undefined,m,false);
 const settings=rule(world).imageV2;
 const paintTuning=editPaintTuning(settings,m,{brightness:.5,transparency:.3});
 const edited={...settings,paintTuning};
 assert.ok(validImageV2Settings(edited));
 assert.deepEqual(paintLeafTuning(edited,'ordinary','background'),DEFAULT_PAINT_TUNING);
 assert.deepEqual(effectivePaintTuning(imageV2Palette(edited),'background'),{brightness:.5,transparency:.3});
 assert.deepEqual(effectivePaintTuning(imageV2Palette(edited),'button'),DEFAULT_PAINT_TUNING);
 assert.deepEqual(effectivePaintTuning(imageV2Palette(edited),'background',false),DEFAULT_PAINT_TUNING);
 assert.deepEqual(editPaintTuning(edited,m,DEFAULT_PAINT_TUNING),{});
});

test('button contours and window contours retain independent activation and tuning',()=>{
 const world=emptyWorld(),win=paintHierarchyKeys('ordinary',['border','borderGlow']),btn=paintHierarchyKeys('ordinary',['buttonBorder','buttonBorderGlow']);
 setPaintHierarchyActive(world,undefined,win,true);setPaintHierarchyActive(world,undefined,btn,true);
 setPaintHierarchyLocked(world,undefined,win,true);setPaintHierarchyLocked(world,undefined,btn,false);
 setPaintHierarchyActive(world,undefined,win,false);
 assert.equal(ruleAuto(rule(world),'border'),false);assert.equal(ruleAutoGlow(rule(world),'borderGlow'),false);
 assert.ok(ruleAuto(rule(world),'buttonBorder'));assert.ok(ruleAutoGlow(rule(world),'buttonBorderGlow'));
 assert.ok(btn.every(k=>{const [s,l]=k.split(':');return !paintLeafLocked(rule(world),s,l);}));
 const settings=rule(world).imageV2,edited={...settings,glowProfiles:editGlowLeaves(settings,['ordinary:buttonBorderGlow'],{spread:40}),paintTuning:editPaintTuning(settings,['ordinary:buttonBorder'],{brightness:.5})};
 assert.ok(validImageV2Settings(edited));assert.equal(glowLeafProfile(edited,'ordinary','buttonBorderGlow').spread,40);assert.equal(glowLeafProfile(edited,'ordinary','borderGlow').spread,DEFAULT_AC_GLOW.spread);assert.equal(paintLeafTuning(edited,'ordinary','buttonBorder').brightness,.5);assert.equal(paintLeafTuning(edited,'ordinary','border').brightness,1);
});

test('legacy shared contour state migrates once into both independent targets',()=>{
 const previous={enabled:true,manual:['text'],acChannels:['border','borderGlow'],paintLocks:['ordinary:border'],imageV2:{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true},motifMapping:true,motifChannels:['border','borderGlow'],paintTuning:{'ordinary:border':{brightness:.5,transparency:.3}},glowProfiles:{'motif:borderGlow':{...DEFAULT_AC_GLOW,spread:42}}}};
 normalizeImageColorRule(previous);
 assert.ok(previous.acChannels.includes('buttonBorder'));assert.ok(previous.acChannels.includes('buttonBorderGlow'));assert.ok(previous.paintLocks.includes('ordinary:buttonBorder'));
 assert.ok(previous.imageV2.motifChannels.includes('buttonBorder'));assert.ok(previous.imageV2.motifChannels.includes('buttonBorderGlow'));
 assert.deepEqual(previous.imageV2.paintTuning['ordinary:buttonBorder'],previous.imageV2.paintTuning['ordinary:border']);
 assert.equal(previous.imageV2.glowProfiles['motif:buttonBorderGlow'].spread,42);
 const migrated=structuredClone(previous);normalizeImageColorRule(previous);assert.deepEqual(previous,migrated);
});

test('every wallpaper paint leaf transfers AC/M ownership both ways while retaining profiles and locks',()=>{
 const world=emptyWorld(),all=paintHierarchyKeys('ordinary').filter(key=>!isNativePaintLeaf(key.split(':')[1]));
 for(const key of all){
  const leaf=key.split(':')[1],ac=[key],m=paintHierarchyKeys('motif',[leaf]);
  setPaintHierarchyActive(world,undefined,ac,true);
  setPaintHierarchyLocked(world,undefined,ac,false);
  setPaintHierarchyActive(world,undefined,m,true);
  assert.equal(paintLeafActive(rule(world),'ordinary',leaf),false,leaf);
  assert.equal(paintLeafActive(rule(world),'motif',leaf),true,leaf);
  setPaintHierarchyActive(world,undefined,ac,true);
  assert.equal(paintLeafActive(rule(world),'ordinary',leaf),true,leaf);
  assert.equal(paintLeafActive(rule(world),'motif',leaf),false,leaf);
  assert.equal(paintLeafLocked(rule(world),'ordinary',leaf),false,leaf);
 }
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys('motif'),true);
 assert.ok(all.every(k=>!paintLeafActive(rule(world),'ordinary',k.split(':')[1])));
 setPaintHierarchyActive(world,undefined,all,true);
 assert.ok(all.every(k=>paintLeafActive(rule(world),'ordinary',k.split(':')[1])&&!paintLeafActive(rule(world),'motif',k.split(':')[1])));
});

test('native slider text remains ordinary-only and never transfers to motif ownership',()=>{
 const world=emptyWorld(),native=paintHierarchyKeys('ordinary').filter(key=>isNativePaintLeaf(key.split(':')[1]));
 assert.deepEqual(native,['ordinary:sliderText','ordinary:sliderTextGlow']);
 for(const key of native){
  const leaf=key.split(':')[1];
  setPaintHierarchyActive(world,undefined,[key],true);
  assert.equal(paintLeafActive(rule(world),'ordinary',leaf),true,leaf);
  assert.equal(paintLeafActive(rule(world),'motif',leaf),false,leaf);
  assert.deepEqual(paintHierarchyKeys('motif',[leaf]),[]);
  setPaintHierarchyActive(world,undefined,paintHierarchyKeys('motif',[leaf]),true);
  assert.equal(paintLeafActive(rule(world),'ordinary',leaf),true,leaf);
  assert.equal(paintLeafActive(rule(world),'motif',leaf),false,leaf);
 }
});

test('previous overlapping assignments expose the actual M owner and transfer in one AC activation',()=>{
 const world=emptyWorld();configureImageColorRule(world,undefined,{motifMapping:true,motifChannels:['background']},true);
 rule(world).acChannels=['background','button'];
 assert.equal(paintLeafActive(rule(world),'ordinary','background'),false);
 assert.equal(paintLeafActive(rule(world),'motif','background'),true);
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys('ordinary',['background']),true);
 assert.equal(paintLeafActive(rule(world),'ordinary','background'),true);
 assert.equal(paintLeafActive(rule(world),'motif','background'),false);
 assert.equal(paintLeafActive(rule(world),'ordinary','button'),true);
});

test('text contour is opt-in and transfers AC/M ownership independently of text fill',()=>{
 const world=emptyWorld();
 configureImageColorRule(world,undefined,{},true);
 assert.equal(paintLeafActive(rule(world),'ordinary','textContour'),false);
 assert.equal(paintLeafActive(rule(world),'motif','textContour'),false);
 const ordinary=paintHierarchyKeys('ordinary',['textContour']),motif=paintHierarchyKeys('motif',['textContour']);
 setPaintHierarchyActive(world,undefined,ordinary,true);
 assert.equal(paintLeafActive(rule(world),'ordinary','textContour'),true);
 assert.equal(ruleAuto(rule(world),'text'),true);
 setPaintHierarchyActive(world,undefined,motif,true);
 assert.equal(paintLeafActive(rule(world),'ordinary','textContour'),false);
 assert.equal(paintLeafActive(rule(world),'motif','textContour'),true);
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys('ordinary',['text']),false);
 assert.equal(ruleAuto(rule(world),'text'),false);
 assert.equal(paintLeafActive(rule(world),'motif','textContour'),true);
 setPaintHierarchyActive(world,undefined,motif,false);
 assert.equal(paintLeafActive(rule(world),'motif','textContour'),false);
});
