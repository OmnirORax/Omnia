import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldPresentContour} from '../src/ui/spatialContourSelection.ts';

test('AC contour glow remains eligible without automatic border ink',()=>{
 assert.equal(shouldPresentContour(false,0,false),false);
 assert.equal(shouldPresentContour(false,0,true),true);
 assert.equal(shouldPresentContour(false,1,true),true);
});

test('automatic border ink still requires visible native border alpha unless its AC halo is active',()=>{
 assert.equal(shouldPresentContour(true,0,false),false);
 assert.equal(shouldPresentContour(true,.5,false),true);
 assert.equal(shouldPresentContour(true,0,true),true);
});
