import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_UI_EMISSION,AC_EDGE_THICKNESS,acEdgeThickness,acGlowNeutralFilter,validACGlow,acHueShift,DEFAULT_AC_GLOW} from '../src/properties/uiEmission.ts';
import {acInkMaterial,validACInkMaterial} from '../src/properties/acSourceInk.ts';
import {paintLeafMaterial,paintLeafTuning,paintLeafContourWidth,glowLeafProfile,editGlowResponses,windowContourUsesNativeShadow,windowContourClipMode,windowContourRenderGlow,backgroundPaletteColor,backgroundMaterialColor,backgroundInkMaterial,carrierPickerColorEdit,editInkMaterials,editInkResponses,editPaintTuning,validImageV2Settings} from '../src/scene/imageV2Settings.ts';
import {emptyWorld} from '../src/core/model.ts';
import {configureImageColorRule,paintHierarchyKeys,setPaintHierarchyActive,togglePaintHierarchyEditing} from '../src/scene/autoColors.ts';
import {acEditableMaterialKeys,acReadMaterial,acEditMaterialWorld,acEditContourWidthWorld,acEditNeutralWorld,acResetCarrierResponses} from '../src/scene/acIntensity.ts';
import {validPaletteSettings,validTextPalette} from '../src/properties/textPalette.ts';
import {comboPalette} from '../src/scene/colorCombo.ts';
import {createColorSession} from '../src/ui/colorSession.ts';

test('the first text color limit edit is saved on older Text materials and can be toggled off',()=>{
 const previous={uiEmission:DEFAULT_UI_EMISSION};
 assert.equal(paintLeafMaterial(previous,'ordinary','text').textColorLimit,undefined);
 const limit={enabled:true,saturation:.8,brightness:.6};
 const next={...previous,...editInkResponses(previous,['ordinary:background','ordinary:text'],{textColorLimit:limit})};
 assert.deepEqual(paintLeafMaterial(next,'ordinary','text').textColorLimit,limit);
 assert.equal(paintLeafMaterial(next,'ordinary','background').textColorLimit,undefined);
 assert.ok(validImageV2Settings(next));
 const disabled={...next,...editInkResponses(next,['ordinary:text'],{textColorLimit:{...limit,enabled:false}})};
 assert.deepEqual(paintLeafMaterial(disabled,'ordinary','text').textColorLimit,{...limit,enabled:false});
});

test('material edits capture selected source and leaf only; unrelated sliders preserve the snapshot',()=>{
 const settings={uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7,fillGain:.8,bwCutoff:.17}};
 const base=paintLeafMaterial(settings,'ordinary','text');
 const paintTuning=editInkMaterials(settings,['ordinary:textContour'],{saturation:.2,edgeHueGap:.3});
 const next={...settings,paintTuning};
 assert.deepEqual(paintLeafMaterial(next,'ordinary','text'),base);
 assert.deepEqual(paintLeafMaterial(next,'motif','textContour'),base);
 assert.deepEqual(paintLeafMaterial(next,'ordinary','textContour'),{...base,saturation:.2,edgeHueGap:.3});
 const changed={...next,uiEmission:{...settings.uiEmission,fillGain:2}};
 assert.equal(paintLeafMaterial(changed,'ordinary','textContour').fillGain,.8);
 assert.equal(paintLeafMaterial(changed,'ordinary','text').fillGain,2);
 const faded=editPaintTuning(next,['ordinary:textContour'],{transparency:.5});
 assert.deepEqual(faded['ordinary:textContour'].material,paintTuning['ordinary:textContour'].material);
 assert.ok(validImageV2Settings(next));assert.ok(validPaletteSettings(next));
 assert.ok(validACInkMaterial(acInkMaterial()));
 const {color:_legacyColor,...legacyMaterial}=acInkMaterial();assert.ok(validACInkMaterial(legacyMaterial));
 for(const invalid of [{...base,bwCutoff:1.1},{...base,paleAmount:1},{...base,edgeHueGap:.6},{...base,color:'#12zz56'},{...base,extra:1}]){
  assert.equal(validACInkMaterial(invalid),false);
  assert.equal(validPaletteSettings({paintTuning:{'ordinary:textContour':{brightness:1,transparency:0,material:invalid}}}),false);
 }
});

test('right-click isolation edits one carrier response independently of its coloring rule',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['textContour']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7}},true);
 setPaintHierarchyActive(world,undefined,keys,true);
 togglePaintHierarchyEditing(world,undefined,keys);
 assert.deepEqual(acEditableMaterialKeys(world),keys);
 const before=world.appearance.imageColors.default.imageV2;
 const after=acEditMaterialWorld(world,undefined,['ordinary:text','ordinary:textContour','motif:textContour'],{saturation:.2,fillGain:.4});
 const settings=after.appearance.imageColors.default.imageV2;
 assert.deepEqual(settings.uiEmission,before.uiEmission);
 assert.equal(paintLeafMaterial(settings,'ordinary','text').saturation,.7);
 assert.ok(Math.abs(paintLeafMaterial(settings,'ordinary','textContour').saturation-.2)<1e-12);
 assert.ok(Math.abs(paintLeafMaterial(settings,'motif','textContour').saturation-.2)<1e-12);
 assert.ok(Math.abs(acReadMaterial(after,undefined,keys).fillGain-.4)<1e-12);
 assert.equal(before.paintTuning,undefined);
 togglePaintHierarchyEditing(after,undefined,paintHierarchyKeys('motif',['textContour']));
 const next=acEditMaterialWorld(after,undefined,acEditableMaterialKeys(after),{saturation:.9});
 assert.ok(Math.abs(paintLeafMaterial(next.appearance.imageColors.default.imageV2,'ordinary','textContour').saturation-.9)<1e-12);
 assert.equal(next.appearance.imageColors.default.imageV2.paintTuning,undefined);
 assert.ok(Math.abs(paintLeafMaterial(next.appearance.imageColors.default.imageV2,'motif','textContour').saturation-.9)<1e-12);
});

test('color is an independently editable DOF on the background carrier',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['background']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditMaterialWorld(world,undefined,keys,{color:'#123456'}),settings=next.appearance.imageColors.default.imageV2;
 assert.equal(paintLeafMaterial(settings,'ordinary','background').color,'#123456');
 assert.equal(paintLeafMaterial(settings,'ordinary','background').saturation,.7);
 assert.equal(paintLeafMaterial(settings,'ordinary','text').color,null);
 assert.equal(acReadMaterial(next,undefined,keys).color,'#123456');
 assert.ok(validImageV2Settings(settings));
});

test('contour thickness follows the carrier without changing the legacy text shape',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['textContour']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,edgeThickness:1}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditContourWidthWorld(world,undefined,AC_EDGE_THICKNESS.max),settings=next.appearance.imageColors.default.imageV2;
 assert.equal(acEdgeThickness(settings.uiEmission),1);
 assert.equal(paintLeafContourWidth(settings,'ordinary'),AC_EDGE_THICKNESS.max);
 assert.equal(paintLeafContourWidth(settings,'motif'),AC_EDGE_THICKNESS.max);
 togglePaintHierarchyEditing(next,undefined,paintHierarchyKeys('ordinary',['text']));
 const legacy=acEditContourWidthWorld(next,undefined,AC_EDGE_THICKNESS.min).appearance.imageColors.default.imageV2;
 assert.equal(acEdgeThickness(legacy.uiEmission),AC_EDGE_THICKNESS.min);
 assert.equal(paintLeafContourWidth(legacy,'ordinary'),AC_EDGE_THICKNESS.max);
 assert.equal(paintLeafContourWidth(legacy,'motif'),AC_EDGE_THICKNESS.max);
 assert.ok(validImageV2Settings(legacy));
 assert.equal(validPaletteSettings({paintTuning:{'ordinary:text':{brightness:1,transparency:0,contourWidth:1}}}),false);
});

test('B/W controls route to unlocked ink and emitter profiles without modifying legacy shape',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['text','glyphGlow']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,bwCutoff:.17,neutralEdgesOnly:true}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const next=acEditNeutralWorld(world,undefined,{cutoff:.35,blackOnly:true,exclude:true}),settings=next.appearance.imageColors.default.imageV2;
 const glyph=glowLeafProfile(settings,'ordinary','glyphGlow');
 assert.deepEqual(acGlowNeutralFilter(settings.uiEmission,glyph),{cutoff:.35,blackOnly:true,exclude:true});
 assert.equal(paintLeafMaterial(settings,'ordinary','text').bwCutoff,.35);
 assert.equal(paintLeafMaterial(settings,'ordinary','textContour').bwCutoff,.17);
 assert.equal(glowLeafProfile(settings,'ordinary','borderGlow').neutralFilter,undefined);
 assert.deepEqual(glowLeafProfile(settings,'motif','glyphGlow').neutralFilter,glyph.neutralFilter);
 assert.equal(settings.uiEmission.bwCutoff,.17);assert.equal(settings.uiEmission.neutralEdgesOnly,true);
 assert.ok(validACGlow(glyph));assert.ok(validImageV2Settings(settings));
 assert.equal(validACGlow({...glyph,neutralFilter:{cutoff:1.1,blackOnly:true,exclude:true}}),false);
});

test('first carrier edit captures active legacy values and does not overwrite historical configs',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['textContour']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7},paintTuning:{
  'ordinary:textContour':{brightness:.6,transparency:.1},
  'motif:textContour':{brightness:.3,transparency:.2,material:{...acInkMaterial(),saturation:.4}},
 }},true);
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys('motif',['textContour']),true);
 togglePaintHierarchyEditing(world,undefined,keys);
 const before=world.appearance.imageColors.default.imageV2;
 assert.equal(acReadMaterial(world,undefined,keys).saturation,.4);
 const next=acEditMaterialWorld(world,undefined,keys,{fillGain:.5}),after=next.appearance.imageColors.default.imageV2;
 assert.deepEqual(after.paintTuning,before.paintTuning);
 assert.equal(paintLeafMaterial(after,'ordinary','textContour').saturation,.4);
 assert.equal(paintLeafMaterial(after,'motif','textContour').fillGain,.5);
 assert.equal(after.inkFilters.components.textContour.local.brightness,-.7);
 assert.deepEqual(Object.keys(after.inkFilters.components),['textContour']);
 assert.ok(validImageV2Settings(after));
});

test('reset selected responses preserves chosen colors, locked carrier values and activation',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['background','textContour']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const colored=acEditMaterialWorld(world,undefined,keys,{color:'#234567',brightness:.4,transparency:.5,saturation:1.6,paleAmount:.3});
 const before=colored.appearance.imageColors.default;
 const next=acResetCarrierResponses(colored),after=next.appearance.imageColors.default,settings=after.imageV2;
 for(const leaf of ['background','textContour']){
  assert.deepEqual(paintLeafMaterial(settings,'ordinary',leaf),{...acInkMaterial(),color:'#234567'});
  const tuning=paintLeafTuning(settings,'ordinary',leaf);assert.equal(tuning.brightness,1);assert.equal(tuning.transparency,0);
 }
 assert.equal(paintLeafMaterial(settings,'ordinary','text').saturation,.7);
 assert.deepEqual(after.paintLocks,before.paintLocks);assert.deepEqual(after.acChannels,before.acChannels);
 assert.ok(validImageV2Settings(settings));
});

test('reset preserves the Auto background color choice and its saved manual color',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['background']);
 configureImageColorRule(world,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,saturation:.7}},true);
 setPaintHierarchyActive(world,undefined,keys,true);togglePaintHierarchyEditing(world,undefined,keys);
 const colored=acEditMaterialWorld(world,undefined,keys,{backgroundAutoColor:true,color:'#234567',brightness:.4,transparency:.5,saturation:1.6});
 const next=acResetCarrierResponses(colored),settings=next.appearance.imageColors.default.imageV2;
 assert.deepEqual(paintLeafMaterial(settings,'ordinary','background'),{...acInkMaterial(),color:'#234567',backgroundAutoColor:true});
 const tuning=paintLeafTuning(settings,'ordinary','background');assert.equal(tuning.brightness,1);assert.equal(tuning.transparency,0);
 const manual=acEditMaterialWorld(next,undefined,keys,{backgroundAutoColor:false}).appearance.imageColors.default.imageV2;
 assert.deepEqual(paintLeafMaterial(manual,'ordinary','background'),{...acInkMaterial(),color:'#234567'});
 assert.ok(validImageV2Settings(manual));
});

test('window contour clipping switches only its native presentation and round-trips the setting',()=>{
 const previous={uiEmission:{...DEFAULT_UI_EMISSION,enabled:true}};
 const {profiles,filters}=editGlowResponses(previous,['ordinary:borderGlow'],{clipInterior:true});
 const next={...previous,glowProfiles:profiles,inkFilters:filters};
 assert.ok(validImageV2Settings(next));
 assert.equal(windowContourUsesNativeShadow(previous,true),false);
 assert.equal(windowContourUsesNativeShadow(next,true),true);
 assert.equal(windowContourUsesNativeShadow(next,false),false);
 const spatial=editGlowResponses(next,['ordinary:borderGlow'],{clipInteriorMode:'spatial'});
 const shared={...next,glowProfiles:spatial.profiles,inkFilters:spatial.filters};
 assert.ok(validImageV2Settings(shared));
 assert.equal(windowContourClipMode(shared,true),'spatial');
 assert.equal(windowContourUsesNativeShadow(shared,true),false);
 assert.equal(windowContourClipMode(shared,false),undefined);
 assert.equal(glowLeafProfile(shared,'ordinary','buttonBorderGlow').clipInteriorMode,undefined);
 const native=editGlowResponses(shared,['ordinary:borderGlow'],{clipInteriorMode:'native'});
 assert.equal(windowContourClipMode({...shared,glowProfiles:native.profiles,inkFilters:native.filters},true),'native');
 assert.equal(glowLeafProfile(next,'motif','borderGlow').clipInterior,true);
 assert.equal(glowLeafProfile(next,'ordinary','buttonBorderGlow').clipInterior,undefined);
 assert.equal(validACGlow({...glowLeafProfile(next,'ordinary','borderGlow'),clipInterior:1}),false);
 const off=editGlowResponses(next,['ordinary:borderGlow'],{clipInterior:false});
 assert.equal(windowContourUsesNativeShadow({...next,glowProfiles:off.profiles,inkFilters:off.filters},true),false);
});

test('Auto color picker reads the backdrop without replacing manual color until an explicit edit',()=>{
 const previous={uiEmission:DEFAULT_UI_EMISSION,inkFilters:{shared:{},components:{background:{local:{color:'#123456',backgroundAutoColor:true}}}}};
 const palette={...previous,version:2,mode:'text',colors:['#aa0000'],dominantColor:'#006600'};
 assert.equal(backgroundPaletteColor(palette),'#006600');
 assert.equal(backgroundInkMaterial(palette).color,'#006600');
 assert.equal(paintLeafMaterial(previous,'ordinary','background').color,'#123456');
 assert.equal(backgroundPaletteColor({...palette,dominantColor:'#0000aa'}),'#0000aa');
 const edits=editInkResponses(previous,['ordinary:background'],carrierPickerColorEdit('#123abc',true));
 const next={...previous,...edits};
 assert.equal(!!paintLeafMaterial(next,'ordinary','background').backgroundAutoColor,false);
 assert.equal(backgroundInkMaterial({...palette,...edits}).color,'#123abc');
 assert.equal(paintLeafMaterial(previous,'ordinary','background').backgroundAutoColor,true);
 assert.deepEqual(carrierPickerColorEdit('#123abc',false),{color:'#123abc'});
});

test('adjusting the Auto picker previews manual color, cancel restores Auto, and acceptance commits once',()=>{
 let settings={uiEmission:DEFAULT_UI_EMISSION,inkFilters:{shared:{},components:{background:{local:{color:'#123456',backgroundAutoColor:true}}}}},preview=settings,commits=0;
 const edit=(color)=>({...settings,...editInkResponses(settings,['ordinary:background'],carrierPickerColorEdit(color,!!paintLeafMaterial(settings,'ordinary','background').backgroundAutoColor))});
 const palette={version:2,mode:'text',colors:['#aa0000'],dominantColor:'#006600'};
 const effective=value=>backgroundInkMaterial({...palette,...value}).color;
 const session=createColorSession({value:effective(settings),preview:color=>{preview=edit(color);},commit:color=>{settings=preview=edit(color);commits++;},cancel:()=>{preview=settings;}});
 session.input('#112233');
 assert.equal(effective(preview),'#112233');assert.equal(effective(settings),'#006600');
 session.cancel();
 assert.equal(effective(preview),'#006600');assert.equal(commits,0);
 session.input('#223344');session.accept();
 assert.equal(effective(settings),'#223344');assert.equal(!!paintLeafMaterial(settings,'ordinary','background').backgroundAutoColor,false);assert.equal(commits,1);
});


test('Auto background neutral exclusion uses chromatic source colors, without changing manual color',()=>{
 const settings={inkFilters:{shared:{},components:{background:{local:{color:'#123456',backgroundAutoColor:true}}}}};
 const palette={...settings,version:2,mode:'text',dominantColor:'#aaaaaa',colors:['#cccccc','#111111','#ff0000','#00aa00'],pixelSources:['#cccccc','#eeeeee','#aa0000','#00cc00'],weights:[.6,.2,.05,.15]};
 assert.equal(backgroundInkMaterial(palette).color,'#aaaaaa');
 const edits=editInkResponses(settings,['ordinary:background'],{backgroundAutoExcludeNeutral:true});
 const next={...settings,...edits};
 assert.ok(validImageV2Settings(next));
 assert.equal(backgroundInkMaterial({...palette,...edits}).color,'#00cc00');
 assert.equal(backgroundInkMaterial({...palette,...edits,dominantChromaticColor:'#ddaa11'}).color,'#ddaa11');
 assert.equal(paintLeafMaterial(next,'ordinary','background').color,'#123456');
 const gray={...palette,...edits,colors:['#ffffff','#333333'],pixelSources:undefined,weights:undefined};
 assert.equal(backgroundPaletteColor(gray,true),undefined);
 assert.equal(backgroundInkMaterial(gray).color,'#123456');
 const manual=editInkResponses(next,['ordinary:background'],{backgroundAutoColor:false});
 assert.equal(backgroundInkMaterial({...palette,...manual}).color,'#123456');
 assert.equal(paintLeafMaterial({...next,...manual},'ordinary','background').backgroundAutoExcludeNeutral,true);
});

test('the source-family chromatic dominant survives motif filtering and palette validation',()=>{
 const source={accents:[{color:'#aa2200',weight:.15},{color:'#00aa00',weight:.05}],neutrals:[{color:'#ffffff',weight:.8}]};
 const combo={source,text:'',textGlow:'',textPalette:['#ffffff'],textPixelSources:['#ffffff'],textWeights:[1],textStrength:1};
 const palette=comboPalette(combo);
 assert.equal(palette.dominantColor,'#ffffff');
 assert.equal(palette.dominantChromaticColor,'#aa2200');
 assert.deepEqual(palette.backgroundColorCandidates,['#ffffff','#aa2200','#00aa00']);
 assert.equal(backgroundPaletteColor(palette,true),'#aa2200');
 assert.equal(validTextPalette(palette),true);
});

test('Auto ◐ filters the full raw family ranking by the live B/W cutoff, including tinted dark and white colors',()=>{
 const source={accents:[{color:'#341b14',weight:.55},{color:'#ffe9db',weight:.25},{color:'#3366aa',weight:.1},{color:'#c02030',weight:.05}],neutrals:[{color:'#eeeeee',weight:.05}]};
 const combo={source,text:'',textGlow:'',textPalette:['#ffffff'],textPixelSources:['#ffffff'],textWeights:[1],textStrength:1};
 const settings={inkFilters:{shared:{},components:{background:{local:{color:'#123456',backgroundAutoColor:true,backgroundAutoExcludeNeutral:true}}}}};
 const palette=comboPalette(combo,settings);
 // Previously selected the dark saturated dominant. The 25% default rejects
 // that family and the nearly white tint without changing the motif palette.
 assert.equal(palette.dominantChromaticColor,'#341b14');
 assert.equal(backgroundInkMaterial(palette).color,'#3366aa');
 assert.deepEqual(palette.colors,['#ffffff']);
 const withCutoff=cutoff=>({...palette,...editInkResponses(settings,['ordinary:background'],{bwCutoff:cutoff})});
 assert.equal(backgroundInkMaterial(withCutoff(.15)).color,'#341b14');
 assert.equal(backgroundInkMaterial(withCutoff(.75)).color,'#c02030');
 assert.equal(backgroundInkMaterial(withCutoff(1)).color,'#123456');
 const disabled={...palette,...editInkResponses(settings,['ordinary:background'],{backgroundAutoExcludeNeutral:false})};
 assert.equal(backgroundInkMaterial(disabled).color,'#341b14');
 assert.ok(validTextPalette(palette));
});

test('Auto background Raw hue uses full saturation and brightness after filtering and retains the authored manual color',()=>{
 const settings={inkFilters:{shared:{},components:{background:{local:{color:'#123456',backgroundAutoColor:true}}}}};
 const palette={...settings,version:2,mode:'text',colors:['#302020'],dominantColor:'#302020',backgroundColorCandidates:['#302020','#284044','#75ccdf']};
 const edit=(base,delta)=>({...base,...editInkResponses(base,['ordinary:background'],delta)});
 const raw=edit(palette,{backgroundRawHue:true});
 assert.equal(backgroundInkMaterial(raw).color,'#ff0000');
 assert.ok(validTextPalette(raw));
 const excluded=edit(raw,{backgroundAutoExcludeNeutral:true});
 assert.equal(backgroundInkMaterial(excluded).color,'#00dbff');
 assert.equal(backgroundMaterialColor(excluded,paintLeafMaterial(excluded,'ordinary','background')),'#00dbff');
 assert.equal(backgroundInkMaterial(edit(excluded,{bwCutoff:.5})).color,'#0080ff');
 assert.equal(backgroundInkMaterial(edit(excluded,{backgroundRawHue:false})).color,'#284044');
 const manual=edit(excluded,carrierPickerColorEdit('#abcdef',true));
 assert.equal(backgroundInkMaterial(manual).color,'#0080ff');
 assert.equal(paintLeafMaterial(manual,'ordinary','background').color,'#abcdef');
 assert.equal(backgroundInkMaterial(edit(manual,{backgroundRawHue:false})).color,'#abcdef');
 assert.equal(paintLeafMaterial(manual,'ordinary','background').backgroundRawHue,true);
 assert.equal(backgroundInkMaterial(edit(manual,{backgroundAutoColor:true})).color,'#00dbff');
 assert.equal(paintLeafMaterial(excluded,'ordinary','background').color,'#123456');
 assert.equal(backgroundMaterialColor({...palette,dominantColor:'#888888'},paintLeafMaterial(raw,'ordinary','background')),'#888888');
});

 test('window contour hue offset feeds existing glow rotation without changing the saved profile',()=>{
 const base={...DEFAULT_AC_GLOW,sourceMode:'hueShift',hueShift:.2,hueShiftReverse:true};
 const settings={uiEmission:DEFAULT_UI_EMISSION,paintTuning:editInkMaterials({uiEmission:DEFAULT_UI_EMISSION},['ordinary:border'],{edgeHueGap:.3})};
 const result=windowContourRenderGlow(settings,base);
 assert.ok(Math.abs(acHueShift(result)-.1)<1e-12);
 assert.equal(acHueShift(base),-.2);
 assert.equal(acHueShift(windowContourRenderGlow(settings,{...base,sourceMode:'rgb'})),.3);
 assert.equal(acHueShift(windowContourRenderGlow(settings,{...base,sourceMode:'hue'})),.3);
 assert.equal(windowContourRenderGlow({uiEmission:DEFAULT_UI_EMISSION},base),base);
 assert.ok(validACGlow(base));
});
