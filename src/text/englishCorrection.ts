// SCOWL via wordlist-english 1.2.1. See public/wordlist-english-license.txt.
// English tiers 10/20 suggest corrections, 35/40 and US/UK 10–40 protect valid spellings.
import vocabulary from './englishWords.json' with {type:'json'};

const {frequent,common,recognized}=vocabulary;
const words=new Map<string,number>();
for(const word of recognized)words.set(word,0);
for(const word of common)words.set(word,1);
for(const word of [...frequent,'autocorrect','autocorrected','autocorrecting','bolded','unbold','underline','underlined'])words.set(word,2);
const alphabet='abcdefghijklmnopqrstuvwxyz';
const keys=new Map<string,number>();
for(const [row,letters] of ['qwertyuiop','asdfghjkl','zxcvbnm'].entries()){
  for(const [col,letter] of [...letters].entries())keys.set(letter,20*row+col+row*.4);
}
function adjacent(a:string,b:string){
  const gap=Math.abs(keys.get(a)!-keys.get(b)!);
  return gap===1||Math.abs(gap-20)<1;
}
const cache=new Map<string,string|undefined>();

// Prefer adjacent transpositions and missed letters. Require an unambiguous winner.
export function englishCorrection(word:string){
  if(word.length<5||word.length>18||words.has(word))return;
  if(cache.has(word))return cache.get(word);
  if(word.endsWith('ed')&&(words.has(word.slice(0,-1))||words.has(word.slice(0,-2))))return;
  let score=0,best:string|undefined;
  function consider(candidate:string,quality:number){
    const rank=words.get(candidate);
    if(!rank)return;
    const value=rank*3+quality;
    if(value>score){best=candidate;score=value;}
    else if(value===score&&candidate!==best)best=undefined;
  }
  for(let i=0;i<=word.length;i++){
    const left=word.slice(0,i),right=word.slice(i),rest=right.slice(1);
    if(right){
      consider(left+rest,right[0]===right[1]?3:1);
      if(right.length>1)consider(left+right[1]+right[0]+right.slice(2),3);
    }
    for(const letter of alphabet){
      consider(left+letter+right,2);
      if(i&&right){
        if(adjacent(letter,right[0]))consider(left+letter+rest,2);
        else if('aeiou'.includes(letter)&&'aeiou'.includes(right[0]))consider(left+letter+rest,1);
      }
    }
  }
  if(cache.size>=1024)cache.clear();
  cache.set(word,best);
  return best;
}
