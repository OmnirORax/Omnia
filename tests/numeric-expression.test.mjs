import test from 'node:test';
import assert from 'node:assert/strict';
import {parseNumericExpression as parse} from '../src/ui/numericExpression.ts';
test('numeric expressions preserve arithmetic precedence and reject invalid input',()=>{for(const [input,value] of [['1+1/5',1.2],['1/6',1/6],['1-1/2',.5],['(1+2)*3',9],['1e-3',.001],['-2/-4',.5]])assert.equal(parse(input),value);for(const input of ['','1/0','1+','(2','2abc','Math.random()','1'.repeat(257)])assert.ok(Number.isNaN(parse(input)));});
