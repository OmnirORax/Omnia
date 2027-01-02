import type {MarkdownConfig} from '@lezer/markdown';

// Only the literal tag pair is formatting. Never interpret arbitrary HTML.
const delimiter={resolve:'Underline',mark:'UnderlineMark'};
export const documentUnderline:MarkdownConfig={
  defineNodes:['Underline','UnderlineMark'],
  parseInline:[{
    name:'Underline',before:'HTMLTag',
    parse(cx,next,pos){
      if(next!==60)return -1;
      const close=cx.char(pos+1)===47,tag=close?'</u>':'<u>';
      return cx.slice(pos,pos+tag.length)===tag
        ?cx.addDelimiter(delimiter,pos,pos+tag.length,!close,close):-1;
    },
  }],
};
