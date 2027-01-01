import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuilderTitles} from '../src/text/builderTitles.ts';

test('world captions track each pairing without changing node names',()=>{
  const titles=createBuilderTitles(),updates=[];
  titles.subscribe(ids=>updates.push(ids));
  titles.set('a','First');
  titles.set('a','First');
  titles.set('b','Other');
  assert.equal(titles.caption('a','Node'),'Node\nFirst');
  assert.equal(titles.caption('b',''),'Other');
  titles.set('a','Renamed');
  assert.equal(titles.caption('a','Node !'),'Node !\nRenamed');
  titles.set('a','');
  assert.equal(titles.caption('a','Node'),'Node');
  assert.deepEqual(updates,[['a'],['b'],['a'],['a']]);
  titles.clear();
  assert.equal(titles.caption('b','Node'),'Node');
  assert.deepEqual(updates.at(-1),['b']);
});
