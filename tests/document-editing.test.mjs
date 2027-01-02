import {EditorView} from '@codemirror/view';
import {documentUnderline} from '../src/text/underline.ts';
import {rememberCorrectionTarget,correctLastSelection,documentAutocorrect,setAutocorrect,readAutocorrect} from '../src/text/autocorrect.ts';
import {markdownHTML} from '../src/text/markdown.ts';
import {syntaxTree} from '@codemirror/language';
import {documentBrackets} from '../src/text/brackets.ts';
import {insertBracket,deleteBracketPair} from '@codemirror/autocomplete';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, EditorSelection } from '@codemirror/state';
import { history, undo, redo } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { Strikethrough, TaskList } from '@lezer/markdown';
import { fromSource, toSource, glyphField, glyphHistory, sliceSource, sourceTransaction, sourceRefreshSpec } from '../src/text/source.ts';
import { wrap, heading, list, moveLines, deleteLines, deleteParagraph, capitalizeSentence, uppercaseSelection, codeBlock, singleCursor } from '../src/text/commands.ts';

const glyph={glyph:'{"born":1,"at":[0,0,0]}',word:'shape'};
function editor(content, ranges=[[0,0]]) {
 const source=toSource({version:1,content});
 let state=EditorState.create({doc:source.text,selection:EditorSelection.create(ranges.map(([a,h])=>EditorSelection.range(a,h))),extensions:[EditorState.allowMultipleSelections.of(true),glyphField.init(()=>source.glyphs),glyphHistory,history(),documentBrackets,documentAutocorrect,markdown({extensions:[Strikethrough,TaskList,documentUnderline]})]});
 return {get state(){return state},dispatch(tr){state=tr.state},run(command){return command(this)},select(ranges){state=state.update({selection:EditorSelection.create(ranges.map(([a,h])=>EditorSelection.range(a,h)))}).state},text(){return fromSource(sliceSource(state))}};
}
test('existing mixed documents and literal object-replacement characters round-trip unchanged',()=>{
 const text={version:1,content:['# Heading\n**bold** \ufffc ',glyph,'\n- [ ] item']};
 assert.deepEqual(fromSource(toSource(text)),text);
});
test('multiple cursors insert together and undo/redo preserve each cursor and glyph',()=>{
 const e=editor(['abc ',glyph,' def'],[[0,0],[6,6]]);
 e.dispatch(e.state.update(e.state.replaceSelection('!')));
 assert.equal(e.state.doc.toString(),'!abc \ufffc !def');
 assert.deepEqual(e.text().content,['!abc ',glyph,' !def']);
 e.run(undo);assert.deepEqual(e.text().content,['abc ',glyph,' def']);assert.equal(e.state.selection.ranges.length,2);
 e.run(redo);assert.deepEqual(e.text().content,['!abc ',glyph,' !def']);
});
test('deleting a glyph and undoing restores its exact reference metadata',()=>{
 const e=editor(['a',glyph,'b'],[[1,2]]);e.dispatch(e.state.update(e.state.replaceSelection('')));
 assert.deepEqual(e.text().content,['ab']);e.run(undo);assert.deepEqual(e.text().content,['a',glyph,'b']);
});
test('formatting each selection is one undo step, toggles off, and preserves glyphs',()=>{
 const e=editor(['one ',glyph,' two'],[[0,3],[4,5]]);e.run(wrap('**'));
 assert.deepEqual(e.text().content,['**one** **',glyph,'** two']);
 e.run(wrap('**'));assert.deepEqual(e.text().content,['one ',glyph,' two']);
 e.run(undo);assert.deepEqual(e.text().content,['**one** **',glyph,'** two']);
 e.run(undo);assert.deepEqual(e.text().content,['one ',glyph,' two']);
});
test('moving selected lines carries glyphs and undo preserves their references',()=>{
 const e=editor(['top\n',glyph,' middle\nbottom'],[[4,4]]);e.run(moveLines(-1));
 assert.deepEqual(e.text().content,[glyph,' middle\ntop\nbottom']);assert.equal(e.state.selection.main.head,0);
 e.run(undo);assert.deepEqual(e.text().content,['top\n',glyph,' middle\nbottom']);
 e.run(moveLines(1));assert.deepEqual(e.text().content,['top\nbottom\n',glyph,' middle']);
});
test('separate selected lines move together without losing either cursor',()=>{
 const e=editor(['a\nb\nc\nd'],[[0,0],[4,4]]);e.run(moveLines(1));assert.equal(e.state.doc.toString(),'b\na\nd\nc');assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[2,6]);
});
test('headings apply once per selected line and remove to paragraph',()=>{
 const e=editor(['one\ntwo'],[[0,1],[2,2],[4,7]]);e.run(heading(6));assert.equal(e.state.doc.toString(),'###### one\n###### two');
 e.run(heading(0));assert.equal(e.state.doc.toString(),'one\ntwo');
});
test('list commands toggle and cycle bullets, numbers and checklists',()=>{
 const e=editor(['one\ntwo'],[[0,7]]);
 for(const expected of ['- one\n- two','1. one\n2. two','- [ ] one\n- [ ] two','one\ntwo']){e.run(list('cycle'));assert.equal(e.state.doc.toString(),expected);}
 e.run(list('bullet'));e.run(list('bullet'));assert.equal(e.state.doc.toString(),'one\ntwo');
});
test('paragraph deletion merges overlapping cursor scopes and leaves other paragraphs',()=>{
 const e=editor(['first\nline\n\nsecond\n\nthird'],[[1,1],[8,8]]);e.run(deleteParagraph);assert.equal(e.state.doc.toString(),'\nsecond\n\nthird');
 e.run(undo);assert.equal(e.state.doc.toString(),'first\nline\n\nsecond\n\nthird');
 const blank=editor(['a\n\nb'],[[2,2]]);blank.run(deleteParagraph);assert.equal(blank.state.doc.toString(),'a\nb');
});
test('sentence capitalization and fenced code preserve glyphs',()=>{
 const e=editor(['hello. world ',glyph],[[0,14]]);e.run(capitalizeSentence);assert.deepEqual(e.text().content,['Hello. World ',glyph]);
 e.run(codeBlock);assert.deepEqual(e.text().content,['```\nHello. World ',glyph,'\n```']);
});
test('rich clipboard insertion at multiple cursors gives independent glyph occurrences and undo',()=>{
 const e=editor(['a\nb'],[[0,0],[2,2]]),insert=toSource({version:1,content:[glyph]});
 e.dispatch(sourceTransaction(e.state,e.state.selection.ranges.map(r=>({from:r.from,to:r.to,insert}))));
 assert.deepEqual(e.text().content,[glyph,'a\n',glyph,'b']);e.run(undo);assert.deepEqual(e.text().content,['a\nb']);e.run(redo);assert.deepEqual(e.text().content,[glyph,'a\n',glyph,'b']);
});
test('Markdown Enter continues list entries for all cursors',()=>{
 const e=editor(['- one\n- two'],[[5,5],[11,11]]);const enter=markdownKeymap.find(k=>k.key==='Enter');e.run(enter.run);
 assert.equal(e.state.doc.toString(),'- one\n- \n- two\n- ');assert.equal(e.state.selection.ranges.length,2);
});
test('Escape simplifies multiple cursors before asking to close the document',()=>{
 const e=editor(['abcd'],[[0,0],[3,3]]);assert.equal(e.run(singleCursor),true);assert.equal(e.state.selection.ranges.length,1);assert.equal(e.run(singleCursor),false);
});
test('moving a full-line selection to the document end keeps selection in bounds',()=>{
 const e=editor(['a\nb\nc'],[[2,4]]);e.run(moveLines(1));assert.equal(e.state.doc.toString(),'a\nc\nb');assert.deepEqual([e.state.selection.main.from,e.state.selection.main.to],[4,5]);
});
test('grouped native typing undo/redo maps references across all constituent changes',()=>{
 const e=editor(['a',glyph,'b']);
 for(let i=0;i<3;i++)e.dispatch(e.state.update({changes:{from:0,insert:'!'},userEvent:'input.type'}));
 assert.deepEqual(e.text().content,['!!!a',glyph,'b']);e.run(undo);assert.deepEqual(e.text().content,['a',glyph,'b']);e.run(redo);assert.deepEqual(e.text().content,['!!!a',glyph,'b']);
});
test('grouped deletion and a preceding edit restore the removed glyph exactly',()=>{
 const e=editor(['a',glyph,'b']);
 e.dispatch(e.state.update({changes:{from:1,to:2},userEvent:'delete.backward'}));
 e.dispatch(e.state.update({changes:{from:0,to:1},userEvent:'delete.backward'}));
 assert.deepEqual(e.text().content,['b']);e.run(undo);assert.deepEqual(e.text().content,['a',glyph,'b']);e.run(redo);assert.deepEqual(e.text().content,['b']);
});
test('Alt-double-click adds whole words without discarding earlier ranges',async()=>{
 const {addWordSelection}=await import('../src/text/mouse.ts');
 const e=editor(['one two three'],[[0,3]]), baseline=e.state.selection;
 const selected=addWordSelection(e.state,baseline,5);
 assert.deepEqual(selected.ranges.map(r=>[r.from,r.to]),[[0,3],[4,7]]);
 assert.deepEqual(addWordSelection(e.state,baseline,5,10).ranges.map(r=>[r.from,r.to]),[[0,3],[4,13]]);
 const full=editor(['one two three'],[[0,3],[4,7]]),before=full.state.selection;
 full.select([[0,3]]);
 assert.deepEqual(addWordSelection(full.state,before,5).ranges.map(r=>[r.from,r.to]),[[0,3],[4,7]]);
});

test('line deletion preserves adjoining lines in the same paragraph and supports multiple cursors',()=>{
 const e=editor(['first\nsecond\nthird\nfourth'],[[7,7],[14,14]]);e.run(deleteLines);assert.equal(e.state.doc.toString(),'first\nfourth');e.run(undo);assert.equal(e.state.doc.toString(),'first\nsecond\nthird\nfourth');
 const last=editor(['first\nlast'],[[7,7]]);last.run(deleteLines);assert.equal(last.state.doc.toString(),'first');
 const boundary=editor(['one\ntwo\nthree'],[[0,4]]);boundary.run(deleteLines);assert.equal(boundary.state.doc.toString(),'two\nthree');
});

test('bold and italic expand cursors and partial word selections, merging duplicate word targets',()=>{
 for(const mark of ['**','*']){
  for(const selection of [[[3,3]],[[2,5]],[[5,2]],[[1,1],[4,4]]]){
   const e=editor(['example'],selection);e.run(wrap(mark));assert.equal(e.state.doc.toString(),mark+'example'+mark);
   e.run(wrap(mark));assert.equal(e.state.doc.toString(),'example');
   e.run(undo);assert.equal(e.state.doc.toString(),mark+'example'+mark);
  }
 }
 const multiple=editor(['one two'],[[1,1],[5,5]]);multiple.run(wrap('**'));assert.equal(multiple.state.doc.toString(),'**one** **two**');
 const phrase=editor(['one two'],[[1,5]]);phrase.run(wrap('*'));assert.equal(phrase.state.doc.toString(),'o*ne t*wo');
 const blank=editor(['one  two'],[[4,4]]);blank.run(wrap('**'));assert.equal(blank.state.doc.toString(),'one **** two');
 const code=editor(['example'],[[3,3]]);code.run(wrap('`'));assert.equal(code.state.doc.toString(),'exa``mple');
});

test('external undo refresh preserves cursor location and does not request a scroll to the top',()=>{
 const before='first\nsecond\nthird edited\nlast',e=editor([before],[[23,23],[28,28]]);
 const next=toSource({version:1,content:['first\nsecond\nthird\nlast']});
 const spec=sourceRefreshSpec(e.state,next),tr=e.state.update(spec);
 assert.equal(tr.scrollIntoView,false);e.dispatch(tr);
 assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[18,21]);
 assert.equal(e.state.doc.toString(),next.text);
 const glyphDoc=editor(['a',glyph,'b'],[[2,2]]),replacement={...glyph,word:'updated'};
 glyphDoc.dispatch(glyphDoc.state.update(sourceRefreshSpec(glyphDoc.state,toSource({version:1,content:['a',replacement,'b']}))));
 assert.equal(glyphDoc.state.selection.main.head,2);assert.deepEqual(glyphDoc.text().content,['a',replacement,'b']);
});

test('Ctrl+3 capitalizes every selected row and text after periods and colons',()=>{
 const text='  first: next. again\n\tsecond:more. done\nuntouched';
 const e=editor([text],[[0,text.indexOf('\nuntouched')]]);e.run(capitalizeSentence);
 assert.equal(e.state.doc.toString(),'  First: Next. Again\n\tSecond:More. Done\nuntouched');
 e.run(undo);assert.equal(e.state.doc.toString(),text);
 const row=editor(['leave me\n  change: this. too'],[[10,10]]);row.run(capitalizeSentence);
 assert.equal(row.state.doc.toString(),'leave me\n  Change: This. Too');
 const multi=editor(['one: two\nthree. four'],[[0,8],[9,20]]);multi.run(capitalizeSentence);
 assert.equal(multi.state.doc.toString(),'One: Two\nThree. Four');
});

test('document parentheses and square brackets pair, skip closers and delete as pairs for every cursor',()=>{
 for(const [open,close] of [['(',')'],['[',']']]){
  const e=editor(['a\nb'],[[1,1],[3,3]]);e.dispatch(insertBracket(e.state,open));
  assert.equal(e.state.doc.toString(),'a'+open+close+'\nb'+open+close);
  assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[2,6]);
  e.run(deleteBracketPair);assert.equal(e.state.doc.toString(),'a\nb');
  e.dispatch(insertBracket(e.state,open));e.dispatch(insertBracket(e.state,close));
  assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[3,7]);
  const selected=editor(['word'],[[0,4]]);selected.dispatch(insertBracket(selected.state,open));
  assert.equal(selected.state.doc.toString(),open+'word'+close);
 }
});

test('Ctrl+3 uses the whole current row at every caret position and deduplicates multiple carets',()=>{
 const text='first example: next. again';
 for(let at=0;at<=text.length;at++){
  const e=editor([text],[[at,at]]);e.run(capitalizeSentence);
  assert.equal(e.state.doc.toString(),'First example: Next. Again');assert.equal(e.state.selection.main.head,at);
  e.run(undo);assert.equal(e.state.doc.toString(),text);
 }
 const multi=editor(['one two three\nfour: five'],[[1,1],[5,5],[11,11],[18,18]]);multi.run(capitalizeSentence);
 assert.equal(multi.state.doc.toString(),'One two three\nFour: Five');
 const selected=editor(['first example here'],[[6,13]]);selected.run(capitalizeSentence);assert.equal(selected.state.doc.toString(),'first Example here');
});


test('Ctrl+3 recognizes bullet, task and numbered prefixes',()=>{
 const text='- alpha. next\n  + beta\n* [ ] task\n1. numbered';
 const e=editor([text],[[0,text.length]]);e.run(capitalizeSentence);
 assert.equal(e.state.doc.toString(),'- Alpha. Next\n  + Beta\n* [ ] Task\n1. Numbered');
 e.run(undo);assert.equal(e.state.doc.toString(),text);
});
test('bold at a caret inside a phrase removes its enclosing markers',()=>{
 for(const at of [4,5,6,8]){
  const e=editor(['**abc edf**'],[[at,at]]);e.run(wrap('**'));
  assert.equal(e.state.doc.toString(),'abc edf');e.run(undo);assert.equal(e.state.doc.toString(),'**abc edf**');
 }
 const code=editor(['`**abc edf**`'],[[6,6]]);code.run(wrap('**'));
 assert.notEqual(code.state.doc.toString(),'`abc edf`');
});

test('list and heading prefixes place collapsed carets after the marker and preserve undo',()=>{
 for(const [command,offset] of [[list('bullet'),2],[list('numbered'),3],[heading(2),3]]){
  const e=editor(['one\ntwo'],[[0,0],[4,4]]);e.run(command);
  assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[offset,4+2*offset]);
  e.run(undo);assert.equal(e.state.doc.toString(),'one\ntwo');assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[0,4]);
 }
 const e=editor(['- item'],[[0,0]]);e.run(list('numbered'));assert.equal(e.state.selection.main.head,3);
 e.run(list('numbered'));assert.equal(e.state.doc.toString(),'item');assert.equal(e.state.selection.main.head,0);
});


test('Ctrl+4 uppercases only highlighted text and keeps glyphs, selection direction and undo',()=>{
 const e=editor(['straße ',glyph,' mixed untouched'],[[14,0]]);e.run(uppercaseSelection);
 assert.deepEqual(e.text().content,['STRASSE ',glyph,' MIXED untouched']);
 assert.deepEqual([e.state.selection.main.anchor,e.state.selection.main.head],[15,0]);
 e.run(undo);assert.deepEqual(e.text().content,['straße ',glyph,' mixed untouched']);
 e.run(redo);assert.deepEqual(e.text().content,['STRASSE ',glyph,' MIXED untouched']);
 const multi=editor(['one two three'],[[0,3],[8,13]]);multi.run(uppercaseSelection);assert.equal(multi.state.doc.toString(),'ONE two THREE');
 const cursor=editor(['leave alone'],[[3,3]]);cursor.run(uppercaseSelection);assert.equal(cursor.state.doc.toString(),'LEAVE alone');assert.equal(cursor.state.selection.main.head,3);
});

test('Ctrl+3 skips leading signs, punctuation and checkbox markers while preserving symbols',()=>{
 const text='= decompose to separated components\n→ expand the structure\n> **quoted sentence**\n• [x] finished. \"next\"\n12) numbered: → next';
 const e=editor([text],[[0,text.length]]);e.run(capitalizeSentence);
 assert.equal(e.state.doc.toString(),'= Decompose to separated components\n→ Expand the structure\n> **Quoted sentence**\n• [x] Finished. \"Next\"\n12) Numbered: → Next');
 e.run(undo);assert.equal(e.state.doc.toString(),text);
});
test('Ctrl+4 resolves words at multiple carets, deduplicates targets and maps Unicode expansion',()=>{
 const e=editor(['straße second'],[[3,3],[5,5],[10,10]]);e.run(uppercaseSelection);
 assert.equal(e.state.doc.toString(),'STRASSE SECOND');assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[3,6,11]);
 e.run(undo);assert.equal(e.state.doc.toString(),'straße second');assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[3,5,10]);
 const blank=editor(['  '],[[1,1]]);blank.run(uppercaseSelection);assert.equal(blank.state.doc.toString(),'  ');
});

test('Ctrl+3 lowercases existing capitals after sentence starts and preserves glyphs, prefixes and undo',()=>{
 const original='kjhdsfkjahafd HUH aoisdfjaoijdf';
 for(const selection of [[[0,original.length]],[[5,5]]]){const e=editor([original],selection);e.run(capitalizeSentence);assert.equal(e.state.doc.toString(),'Kjhdsfkjahafd huh aoisdfjaoijdf');e.run(undo);assert.equal(e.state.doc.toString(),original);}
 const text='- [X] HELLO NASA. NEXT: LOUD! AGAIN? YES\n  + MIXED Case ',e=editor([text,glyph,' KEEP ME'],[[0,text.length+9]]);e.run(capitalizeSentence);
 assert.deepEqual(e.text().content,['- [X] Hello nasa. Next: Loud! Again? Yes\n  + Mixed case ',glyph,' keep me']);e.run(undo);assert.deepEqual(e.text().content,[text,glyph,' KEEP ME']);
 const partial=editor(['LEAVE ME / CHANGE THIS / ALSO LEAVE'],[[11,22]]);partial.run(capitalizeSentence);assert.equal(partial.state.doc.toString(),'LEAVE ME / Change this / ALSO LEAVE');
});
test('Ctrl+3 merges a row caret with a partial selection and handles Unicode case expansion',()=>{
 const e=editor(['ßETA ΟΣ UPPER'],[[0,2],[8,8]]);e.run(capitalizeSentence);assert.equal(e.state.doc.toString(),'SSeta ος upper');e.run(undo);assert.equal(e.state.doc.toString(),'ßETA ΟΣ UPPER');
});

test('typed delimiters wrap selected rows, glyphs and reverse selections through the shared bracket owner',()=>{
 const pairs=[['(',')'],['[',']'],['{','}'],['<','>'],['"','"'],["'","'"],['`','`'],['*','*'],['_','_'],['~','~'],['$','$'],['“','”'],['‘','’'],['«','»'],['‹','›'],['「','」'],['【','】'],['（','）'],['⟨','⟩']];
 const text='sdofijafsdoij aisodfjapoijfd\nnext row';
 for(const [open,close] of pairs)for(const reverse of [false,true]){
  const e=editor([text,' ',glyph],reverse?[[text.length+2,0]]:[[0,text.length+2]]),before=e.text(),from=e.state.selection.main.from,to=e.state.selection.main.to;
  const transaction=insertBracket(e.state,open);assert.ok(transaction,open);e.dispatch(transaction);
  assert.deepEqual(e.text().content,[open+text+' ',glyph,close]);assert.equal(e.state.selection.main.from,from+open.length);assert.equal(e.state.selection.main.to,to+open.length);assert.equal(e.state.selection.main.anchor>e.state.selection.main.head,reverse);
  e.dispatch(insertBracket(e.state,open));assert.deepEqual(e.text().content,[open+open+text+' ',glyph,close+close]);
  e.run(undo);assert.deepEqual(e.text(),before);
 }
});
test('delimiter wrapping works at multiple selections without changing unselected text or ordinary marker typing',()=>{
 const e=editor(['one and two'],[[0,3],[8,11]]);e.dispatch(insertBracket(e.state,'*'));assert.equal(e.state.doc.toString(),'*one* and *two*');assert.deepEqual(e.state.selection.ranges.map(r=>e.state.sliceDoc(r.from,r.to)),['one','two']);
 e.dispatch(insertBracket(e.state,'*'));assert.equal(e.state.doc.toString(),'**one** and **two**');
 for(const marker of ['*','_','~','"',"'",'`','$','{','<']){const caret=editor(['word'],[[2,2]]);assert.equal(insertBracket(caret.state,marker),null);}
});

test('underline toggles on a phrase, preserves glyphs and nests with bold',()=>{
 const e=editor(['**one** ',glyph],[[9,0]]),toggle=wrap('<u>','</u>');
 e.run(toggle);
 assert.equal(e.state.doc.toString(),'<u>**one** \ufffc</u>');
 assert.match(syntaxTree(e.state).toString(),/Underline\(UnderlineMark,StrongEmphasis/);
 assert.match(markdownHTML(e.text(),()=>''),/<u .*class="document-underline"><strong /);
 e.run(toggle);assert.deepEqual(e.text().content,['**one** ',glyph]);
 e.run(undo);e.select([[5,5]]);e.run(toggle);
 assert.deepEqual(e.text().content,['**one** ',glyph]);
 assert.doesNotMatch(syntaxTree(editor(['`<u>code</u>`']).state).toString(),/Underline/);
});
test('autocorrect is opt-in, case aware, undoable and confined to typed prose',()=>{
 const values=new Map(),storage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}});
 function type(text,userEvent='input.type',at=text.length){
  const e=editor([text],[[at,at]]);
  e.dispatch(e.state.update({changes:{from:at,insert:' '},selection:{anchor:at+1},userEvent}));
  return e;
 }
 try{
  assert.equal(readAutocorrect(),false);
  assert.equal(type('teh').state.doc.toString(),'teh ');
  setAutocorrect(true);assert.equal(readAutocorrect(),true);
  const e=type('Didnt');assert.equal(e.state.doc.toString(),"Didn't ");
  assert.equal(e.state.selection.main.head,7);
  e.run(undo);assert.equal(e.state.doc.toString(),'Didnt');
  for(const event of ['input.paste','input.type.compose','input'])assert.equal(type('teh',event).state.doc.toString(),'teh ');
  for(const text of ['https://teh','TEH','a_teh','```js\nteh'])assert.equal(type(text).state.doc.toString(),text+' ');
  assert.equal(type('`teh`','input.type',4).state.doc.toString(),'`teh `');
 }finally{
  setAutocorrect(false);
  if(storage)Object.defineProperty(globalThis,'localStorage',storage);else delete globalThis.localStorage;
 }
});
test('bold excludes surrounding whitespace from its markers in either direction',()=>{
 for(const range of [[0,5],[5,0]]){
  const e=editor([' one two'],[range]);
  e.run(wrap('**'));assert.equal(e.state.doc.toString(),' **one** two');
  assert.match(syntaxTree(e.state).toString(),/StrongEmphasis/);
  e.run(wrap('**'));assert.equal(e.state.doc.toString(),' one two');
 }
});

function focusForCorrection(e){
 Object.assign(e,{dom:{isConnected:true,getClientRects:()=>[{}]},contentDOM:{isContentEditable:true},focus(){}});
 rememberCorrectionTarget(e);
 return e;
}
test('selection correction works with typing correction off and preserves markup and glyphs in one undo',async()=>{
 const content=['**Teh** didnt ',glyph,' adn `teh` [teh](https://teh.com)\n\n```\nteh\n```'];
 const e=focusForCorrection(editor(content));
 e.select([[e.state.doc.length,0]]);
 assert.equal(await correctLastSelection(),'Corrected 3 words.');
 assert.deepEqual(e.text().content,['**The** didn\'t ',glyph,' and `teh` [teh](https://teh.com)\n\n```\nteh\n```']);
 assert.equal(e.state.selection.main.anchor,e.state.doc.length);
 assert.equal(e.state.selection.main.head,0);
 assert.equal(await correctLastSelection(),'No corrections found.');
 e.run(undo);assert.deepEqual(e.text().content,content);
});
test('only whole words in the last focused editable selection are corrected',async()=>{
 const first=focusForCorrection(editor(['teh'],[[0,3]]));
 const e=focusForCorrection(editor(['ateh teh adn teh'],[[1,4],[5,8],[13,16]]));
 await correctLastSelection();
 assert.equal(first.state.doc.toString(),'teh');
 assert.equal(e.state.doc.toString(),'ateh the adn the');
 e.select([[9,9]]);assert.match(await correctLastSelection(),/Select text/);
 e.select([[9,12]]);e.contentDOM.isContentEditable=false;
 assert.match(await correctLastSelection(),/read-only/);
 e.dom.isConnected=false;assert.match(await correctLastSelection(),/Select text/);
 assert.equal(e.state.doc.toString(),'ateh the adn the');
});

test('offline correction handles missing letters, swapped keys and regional spelling in both paths',async()=>{
 const source='tsting autocorrec wurking atocorrect worjing freind color colour toggled Omnium `speling`';
 const e=focusForCorrection(editor([source],[[0,source.length]]));
 assert.equal(await correctLastSelection(),'Corrected 6 words.');
 assert.equal(e.state.doc.toString(),'testing autocorrect working autocorrect working friend color colour toggled Omnium `speling`');
 e.run(undo);assert.equal(e.state.doc.toString(),source);
 setAutocorrect(true);
 try{
  for(const [word,gold] of [['speling','spelling'],['crteinaly','certainly']]){
   const typed=focusForCorrection(editor([word],[[word.length,word.length]]));
   const dispatch=typed.dispatch;
   typed.dispatch=spec=>{
    const tr=spec.startState?spec:typed.state.update(spec);
    dispatch(tr);
    for(const listener of typed.state.facet(EditorView.updateListener))listener({view:typed,transactions:[tr]});
   };
   const type=letter=>typed.dispatch({changes:{from:typed.state.doc.length,insert:letter},userEvent:'input.type'});
   type(' ');type('a');
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(typed.state.doc.toString(),gold+' a');
   typed.run(undo);assert.equal(typed.state.doc.toString(),word+' a');
   typed.select([[0,typed.state.doc.length]]);
   assert.equal(await correctLastSelection(),'Corrected 1 word.');
   assert.equal(typed.state.doc.toString(),gold+' a');
  }
 }finally{setAutocorrect(false);}
});
