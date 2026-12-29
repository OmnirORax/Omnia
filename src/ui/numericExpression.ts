/** Bounded arithmetic input; no evaluation of executable code. */
export function parseNumericExpression(source:string):number {
 if(source.length>256)return NaN;
 const input=source.replace(/,/g,'.').replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-');
 let i=0;
 const space=()=>{while(i<input.length&&/\s/.test(input[i]))i++;};
 const atom=():number=>{space();const ch=input[i];if(ch==='+'||ch==='-'){i++;return (ch==='-'?-1:1)*atom();}if(ch==='('){i++;const v=sum();space();if(input[i++]!==')')return NaN;return v;}const match=/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(input.slice(i));if(!match)return NaN;i+=match[0].length;return Number(match[0]);};
 const product=():number=>{let v=atom();while(true){space();const op=input[i];if(op!=='*'&&op!=='/')return v;i++;const rhs=atom();v=op==='*'?v*rhs:v/rhs;}};
 const sum=():number=>{let v=product();while(true){space();const op=input[i];if(op!=='+'&&op!=='-')return v;i++;const rhs=product();v=op==='+'?v+rhs:v-rhs;}};
 const value=sum();space();return i===input.length&&Number.isFinite(value)?value:NaN;
}
