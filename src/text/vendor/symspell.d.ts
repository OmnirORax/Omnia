export class SymSpell {
  constructor(capacity:number,maxDistance:number,prefixLength:number);
  loadDictionary(corpus:string,termIndex:number,countIndex:number):boolean;
  lookup(input:string,verbosity:number,distance:number):{term:string;count:number;distance:number}[];
}
