import {acInkMaterial} from '../src/properties/acSourceInk.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeRipples} from '../src/scene/rippleSettings.ts';

test('click and movement activation are independent, with click available by default',()=>{
 const defaults=normalizeRipples(undefined);
 assert.equal(defaults.click.enabled,true);
 assert.equal(defaults.movement.enabled,false);
 const explicit=normalizeRipples({movement:{enabled:true},click:{enabled:false}});
 assert.equal(explicit.movement.enabled,true);
 assert.equal(explicit.click.enabled,false);
 assert.deepEqual(normalizeRipples(explicit),explicit);
});
test('wave counts and timings remain bounded on imported settings',()=>{
 const r=normalizeRipples({click:{waves:500,life:0,speed:Infinity}});
 assert.equal(r.click.waves,5);
 assert.equal(r.click.life,.15);
 assert.equal(r.click.speed,340);
});

test('both ripple presets preserve subpixel wave widths and clamp at .1 px',()=>{
 const r=normalizeRipples({movement:{width:0},click:{width:.3}});
 assert.equal(r.movement.width,.1);assert.equal(r.click.width,.3);
 assert.deepEqual(normalizeRipples(r),r);
});


import {ripplePaint} from '../src/scene/ripplePaint.ts';
import {emptyWorld,validateWorld} from '../src/core/model.ts';
import {setPaintHierarchyActive,paintHierarchyKeys,paintLeafActive} from '../src/scene/autoColors.ts';
test('ripple motif ink is independent of trail, uses a uniform resolved color and retains ripple geometry',()=>{
 const world=emptyWorld(),ac=paintHierarchyKeys('ordinary',['ripple']),m=paintHierarchyKeys('motif',['ripple']);
 const rule=()=>world.appearance.imageColors.default;
 const palette={version:2,mode:'text',colors:['#34abef'],motifMapping:true,motifChannels:['ripple'],paintTuning:{'motif:ripple':{brightness:.6,transparency:.25}}};
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys('motif',['trailGlow']),true);
 assert.equal(paintLeafActive(rule(),'motif','ripple'),false);
 assert.equal(ripplePaint(rule(),palette).color,undefined);
 setPaintHierarchyActive(world,undefined,m,true);
 assert.deepEqual(ripplePaint(rule(),palette),{color:'#34abef',brightness:.6,transparency:.25});
 setPaintHierarchyActive(world,undefined,ac,true);
 assert.equal(paintLeafActive(rule(),'motif','trailGlow'),true);
 assert.deepEqual(ripplePaint(rule(),palette),{color:undefined,brightness:1,transparency:0});
 setPaintHierarchyActive(world,undefined,ac,false);
 assert.equal(paintLeafActive(rule(),'ordinary','ripple'),false);
 validateWorld(JSON.parse(JSON.stringify(world)));
});


test('ripple pattern source follows its underlined carrier and overrides motif color mapping',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('motif',['ripple']);
 setPaintHierarchyActive(world,undefined,keys,true);
 const rule=world.appearance.imageColors.default;rule.paintLocks=[];
 const palette={version:2,mode:'text',colors:['#34abef'],motifMapping:true,motifChannels:['ripple'],centerImagePixels:true,pixelMotifs:{image:'source',size:[.2,.2],patches:[{source:[0,0,.2,.2],x:0,y:0,scale:1}]}};
 const selected=ripplePaint(rule,palette);
 assert.equal(selected.color,undefined,'the selected pattern replaces the motif uniform color');
 assert.equal(selected.patternPalette,palette);
 rule.paintLocks=['motif:ripple'];
 const locked=ripplePaint(rule,palette);
 assert.equal(locked.patternPalette,undefined,'a locked ripple carrier does not receive the pattern');
 assert.equal(locked.color,'#34abef','the existing motif source remains unchanged when pattern application is locked');
});

test('ripple material follows the selected source without changing the ripple geometry or other profiles',()=>{
 const world=emptyWorld(),keys=paintHierarchyKeys('ordinary',['ripple']);
 setPaintHierarchyActive(world,undefined,keys,true);
 const material={...acInkMaterial(),saturation:.2,edgeHueGap:.3};
 const palette={version:2,mode:'text',colors:['#34abef'],paintTuning:{'ordinary:ripple':{brightness:.6,transparency:.25,material}}};
 assert.deepEqual(ripplePaint(world.appearance.imageColors.default,palette),{color:undefined,brightness:.6,transparency:.25,material});
 setPaintHierarchyActive(world,undefined,paintHierarchyKeys('motif',['ripple']),true);
 assert.deepEqual(ripplePaint(world.appearance.imageColors.default,{...palette,motifMapping:true,motifChannels:['ripple']}),{color:'#34abef',brightness:1,transparency:0});
});
