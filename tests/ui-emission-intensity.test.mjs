import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_V3_GLOW,DEFAULT_UI_EMISSION,activeUiEmission,activeV3Glow,validV3Glow,normalizedV3Glow,V3_MIN_STOPS,V3_MAX_STOPS} from '../src/properties/uiEmission.ts';
test('the original stop range and source intensity survive the rollback',()=>{
 assert.deepEqual(normalizedV3Glow(DEFAULT_V3_GLOW),DEFAULT_V3_GLOW);
 for(const stops of [V3_MIN_STOPS,0,3,V3_MAX_STOPS]){
  const saved={...DEFAULT_V3_GLOW,stops};
  assert.deepEqual(normalizedV3Glow(saved),saved);
  assert.equal(2**normalizedV3Glow(saved).stops,2**stops);
 }
});
test('dynamic-range experiment saves are readable and normalized to the old range',()=>{
 for(const [gain,stops] of [[0,V3_MIN_STOPS],[.125,-3],[1,0],[8,3],[2**80,V3_MAX_STOPS]]){
  const saved={...DEFAULT_V3_GLOW,gain};
  assert.ok(validV3Glow(saved));
  const result=activeV3Glow({...DEFAULT_UI_EMISSION,enabled:true,glow:saved});
  assert.equal(result.stops,stops);
  assert.equal('gain' in result,false);
 }
});
test('restored fill and background controls retain their original settings',()=>{
 const old={...DEFAULT_UI_EMISSION,enabled:true,fillGain:1.75,fillOffset:.5,backgroundOffset:.25};
 const p=activeUiEmission({uiEmission:old});
 assert.equal(p.fillGain,1.75);assert.equal(p.fillOffset,.5);assert.equal(p.backgroundOffset,.25);
});
