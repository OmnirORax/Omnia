import {SymSpell} from './vendor/symspell.js';
import vocabulary from './englishWords.json' with {type:'json'};

// Ranked SCOWL vocabulary. See public/symspell-license.txt for provenance.
// Less common spellings and project terms are protected but never suggested.
const protectedWords=new Set([...vocabulary.recognized,...(
  'omnium omnia webgl chatgpt github codemirror optimus markdown shader shaders workspace workspaces autocorrected autocorrecting bolded unbold toggled'
).split(' ')]);
const ranked=['autocorrect',...vocabulary.ranked];
const engine=new SymSpell(ranked.length,3,5);
engine.loadDictionary(ranked.map((word,i)=>word+' '+(ranked.length-i)).join('\n'),0,1);

const cache=new Map<string,string|undefined>();
export function englishCorrection(word:string){
  if(word.length<4||word.length>18||protectedWords.has(word))return;
  if(cache.has(word))return cache.get(word);
  // Limit edits on short words. Closest returns minimum-distance suggestions
  // in frequency order. Leave near ties alone instead of guessing.
  const [first,second]=engine.lookup(word,1,word.length<6?1:word.length<9?2:3);
  const rank=(count:number)=>ranked.length-count+1;
  const result=first?.distance&&(!second||rank(second.count)>=rank(first.count)*1.2)?first.term:undefined;
  if(cache.size>=1024)cache.clear();
  cache.set(word,result);
  return result;
}
