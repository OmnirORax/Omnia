import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {builderMessageBodyRange} from '../src/text/builderResponseActions.ts';

const source='**You**\nPrompt first row\nPrompt second row\n\n**Builder**\nReply first row\nReply second row\n\n**You**\nSecond prompt first row\nSecond prompt second row\n\n**Builder**\nSecond reply first row\nSecond reply second row';
test('You message folding range starts at the first content row',()=>{
 const range=builderMessageBodyRange(source,source.indexOf('**You**'));
 assert.deepEqual(range,{from:source.indexOf('Prompt first row'),to:source.indexOf('**Builder**')});
});
test('Builder message folding range starts at its first content row and stops at next role',()=>{
 const from=source.indexOf('**Builder**');
 assert.deepEqual(builderMessageBodyRange(source,from),{from:source.indexOf('Reply first row'),to:source.indexOf('**You**',from)});
});
test('the final Builder message folds through end of document',()=>{
 assert.deepEqual(builderMessageBodyRange(source,source.lastIndexOf('**Builder**')),{from:source.indexOf('Second reply first row'),to:source.length});
});
test('a single long paragraph remains foldable for visual-line clamping',()=>{
 const text='**You**\nA very long single paragraph with no newline';
 assert.deepEqual(builderMessageBodyRange(text,0),{from:8,to:text.length});
});
test('only You and Builder headings are foldable and invalid offsets are ignored',()=>{
 assert.equal(builderMessageBodyRange('**ChatGPT**\nFirst row\nSecond row',0),undefined);
 assert.equal(builderMessageBodyRange(source,-1),undefined);
 assert.equal(builderMessageBodyRange(source,source.length+1),undefined);
});
test('collapsed rendering clamps exactly the first visual row and hides later source lines',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(presentation,/document-message-first-row-collapsed/);
 assert.match(presentation,/document-message-collapsed/);
 assert.match(styles,/\.cm-line\.document-message-first-row-collapsed/);
 assert.match(styles,/white-space:nowrap !important/);
 assert.match(styles,/\.cm-line\.document-message-collapsed \{ display:none !important; \}/);
 assert.match(styles,/button\.document-message-fold[^{]*\{ all:unset !important/);
 assert.match(styles,/border:0 none transparent !important/);
 assert.match(presentation,/button\.style\.setProperty\(name,value,'important'\)/);
});
test('message collapse remains available through the AI UI toggle without a global keyboard shortcut',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 assert.match(editor,/setAllDocumentMessagesCollapsed\(editor,!areAllDocumentMessagesCollapsed\(editor\)\)/);
 assert.doesNotMatch(editor,/Ctrl-Alt-2|event\.altKey&&!event\.metaKey/);
});
test('individual fold controls still invoke their native click callback',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/button\.addEventListener\('click',event=>\{event\.preventDefault\(\);event\.stopPropagation\(\);this\.toggle\(\);\}\)/);
 assert.match(presentation,/setOneMessageCollapsed\.of\(\{from:line\.from,collapsed:!collapsed\}\)/);
});

test('role fold arrow uses the document AC text glyph system',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/cm-image-palette document-message-fold-glyph/);
 assert.match(presentation,/arrow\.textContent=this\.collapsed\?'↑':'↓'/);
 assert.doesNotMatch(presentation,/createElementNS\('http:\/\/www\.w3\.org\/2000\/svg','svg'\).*document-message-fold/);
});

test('collapse arrow is enrolled as a document palette glyph for AC/GPU paint',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const painter=readFileSync(new URL('../src/text/imagePixelPresentation.ts',import.meta.url),'utf8');
 const palette=readFileSync(new URL('../src/text/palettePresentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/cm-image-palette document-message-fold-glyph/);
 assert.match(presentation,/arrow\.textContent=this\.collapsed\?'↑':'↓'/);
 assert.match(painter,/querySelectorAll<HTMLElement>\('\.cm-image-palette'\)/);
 assert.match(palette,/createDocumentGpuGlow/);
 assert.doesNotMatch(presentation,/createElementNS\('http:\/\/www\.w3\.org\/2000\/svg','svg'\).*document-message-fold/);
});

test('You folds use an independent widget while Builder controls stay in the role header after the rendering rollback',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const role= presentation.slice(presentation.indexOf('class ChatRoleWidget'),presentation.indexOf('class MessageFoldWidget'));
 assert.match(role,/this\.role==='Builder'/);
 assert.match(role,/this\.showArrow&&this\.toggle/);
 assert.match(role,/responseActions\?\.\(this\.from,this\.to,view\)/);
 assert.match(presentation,/new ChatRoleWidget\(match\[1\],collapsed,match\[1\]==='Builder'&&hasMultipleRows/);
 assert.match(presentation,/if\(match\[1\]==='You'&&hasMultipleRows\)\{\s*ranges\.push\(Decoration\.widget\(\{widget:new MessageFoldWidget\(match\[1\],collapsed/);
 assert.match(role,/this\.collapsed===other\.collapsed/);
});

test('table block widgets obey message collapse and return on expand',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/function documentRangeIsCollapsed\(/);
 assert.match(presentation,/!documentRangeIsCollapsed\(state,entry\.from,entry\.to\)/);
 assert.match(presentation,/collapseChanged=tr\.effects\.some\(effect=>effect\.is\(setOneMessageCollapsed\)\|\|effect\.is\(setAllMessagesCollapsed\)\)/);
 assert.match(presentation,/if\(refresh\|\|collapseChanged\|\|tr\.docChanged/);
});
test('all non-table rich block decorations in the main renderer check collapsed source ranges',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/if\(isCollapsed\(node\.from,node\.to\)\)return false/);
 assert.match(presentation,/renderedTables\.some\(table=>node\.from>=table\.from&&node\.to<=table\.to\)/);
});

test('role headings and fold arrows are decorated independently of viewport visibleRanges',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 const start=presentation.indexOf('const allRoleLines:{from:number;to:number}[]=[];');
 const visible=presentation.indexOf('for (const visible of view.visibleRanges)',start);
 assert.ok(start>=0&&visible>start);
 assert.ok(presentation.indexOf('new MessageFoldWidget(match[1],collapsed',start)<visible);
});

test('collapse transitions request a CodeMirror layout remeasurement so expanded hidden lines re-enter the viewport',()=>{
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(presentation,/if\(collapseChanged\)update\.view\.requestMeasure\(\)/);
 assert.match(presentation,/const collapseChanged=update\.transactions\.some\(tr=>tr\.effects\.some\(effect=>effect\.is\(setOneMessageCollapsed\)\|\|effect\.is\(setAllMessagesCollapsed\)\)\)/);
});

test('Builder response actions use a branch glyph and borderless native icon buttons',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(editor,/'Branch chat':\[/);
 assert.match(editor,/setIcon\(branch,'Branch chat','Branch chat'\)/);
 assert.doesNotMatch(editor,/branch\.textContent='Branch'/);
 assert.match(styles,/\.cm-builder-response-actions button\.document-chat-icon:hover/);
 assert.match(styles,/border:0!important;border-color:transparent!important/);
 assert.match(styles,/outline:0!important/);
 assert.match(styles,/\.cm-builder-response-actions button\.document-chat-icon:disabled/);
});

// The fold arrow and the response controls intentionally use different reset
// mechanisms: the blanket reset and pseudo-element removal on response
// buttons interfered with native interaction. Test their shared outcome
// without requiring the same CSS shorthand or the order of the rules.
function borderlessRules(styles){
 const arrow=styles.match(/\.document-chat-role button\.document-message-fold,[^{]*\{([^}]+)\}/)?.[1];
 const actions=styles.match(/\.cm-builder-response-actions button\.document-chat-icon,[^{]*\{([^}]+)\}/)?.[1];
 assert.ok(arrow&&actions,'both control rules exist');
 return [arrow,actions].map(rule=>rule.replace(/\s*!important/g,'!important').replace(/;\s*/g,';'));
}
test('response actions and fold arrows suppress the same native and spatial borders',()=>{
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 const [arrow,actions]=borderlessRules(styles);
 assert.match(arrow,/border:0 none transparent!important/);
 assert.match(arrow,/outline:0 none transparent!important/);
 assert.match(actions,/border:0!important/);
 assert.match(actions,/border-color:transparent!important/);
 assert.match(actions,/outline:0!important/);
 for(const rule of [arrow,actions])for(const token of ['border-image:none!important','outline-offset:0!important','box-shadow:none!important','--omnium-spatial-hide-border:transparent!important','--visual-text-border-shadow:none!important','--omnium-spatial-background:transparent!important','display:inline-grid!important'])assert.ok(rule.includes(token),token);
});

test('response action controls explicitly reset their frame without resetting native button behavior',()=>{
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 const [,actions]=borderlessRules(styles);
 for(const token of ['appearance:none!important','-webkit-appearance:none!important','background:transparent!important','color:inherit!important','place-items:center!important','width:1.25em!important','height:1.25em!important','padding:0!important','margin:0!important'])assert.ok(actions.includes(token),token);
 assert.doesNotMatch(actions,/all:unset/);
});

test('response action buttons suppress spatial button border channels without disabling pointer interaction',()=>{
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 const start=styles.indexOf('.cm-builder-response-actions button.document-chat-icon,');
 const end=styles.indexOf('.document-tools .document-chat-icon {',start);
 const block=styles.slice(start,end);
 assert.match(block,/--visual-button-border-base-color:transparent!important/);
 assert.match(block,/--visual-button-border-color:transparent!important/);
 assert.match(block,/--visual-button-border-shadow:none!important/);
 assert.match(block,/pointer-events:auto!important/);
 assert.match(block,/cursor:pointer!important/);
 assert.doesNotMatch(block,/all:unset|::before|::after|content:none/);
});

test('Builder response actions opt out of the global button contour renderer and retain press feedback',()=>{
 const registry=readFileSync(new URL('../src/composer/runtime/appearance/registry.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(registry,/selector: "button:not\(\[data-ui-paint-owner\]\):not\(\.radial-menu button\):not\(\.cm-builder-response-actions button\)"/);
 assert.match(styles,/\.cm-builder-response-actions button\.document-chat-icon:active\s*\{[^}]*transform:scale\(\.88\)!important/s);
 const reset=styles.indexOf('.cm-builder-response-actions button.document-chat-icon,');
 const feedback=styles.indexOf('.cm-builder-response-actions button.document-chat-icon:active {',reset);
 assert.ok(feedback>styles.indexOf('--visual-button-border-color:transparent!important',reset),'active feedback follows the reset');
 assert.match(styles.slice(reset,feedback),/\.cm-builder-response-actions button\.document-chat-icon,\s*\.cm-builder-response-actions button\.document-chat-icon:hover,/);
 assert.match(styles,/\.cm-builder-response-actions button\.document-chat-icon\s*\{[^}]*pointer-events:auto!important/s);
});

test('Builder response actions show success and failure glyphs and restore their original icons',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(editor,/'Action succeeded':\[/);
 assert.match(editor,/'Action failed':\[/);
 assert.match(editor,/showResponseActionResult\(button:HTMLButtonElement,label:string,success:boolean,identity:string,view:EditorView\)/);
 assert.match(editor,/responseActionFeedback\.set\(identity,state\)/);
 assert.match(editor,/row\.dataset\.responseIdentity!==identity/);
 assert.match(editor,/retryBuilder\(response\.from\)\.then\(success=>showResponseActionResult/);
 assert.match(editor,/readBuilderAloud\(builderDocumentId/);
 assert.match(editor,/branchBuilderResponse\(builderDocumentId/);
 assert.match(styles,/\.document-chat-icon\.action-success/);
 assert.match(styles,/\.document-chat-icon\.action-failure/);
 assert.match(styles,/\.cm-builder-response-actions button\.document-chat-icon:active/);
});

test('Builder response action widgets are mounted inline beside the message fold arrow, not at the response footer',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 const presentation=readFileSync(new URL('../src/text/presentation.ts',import.meta.url),'utf8');
 assert.match(editor,/responseActions:\(from,_to,responseView\)=>/);
 assert.match(editor,/\.toDOM\(responseView\)/);
 assert.match(editor,/new BuilderResponseFooter\(from,response\.to,builderResponseIdentity/);
 assert.match(presentation,/document-message-header-actions/);
 assert.match(presentation,/header\.append\(actions\)/);
 assert.match(presentation,/new MessageFoldWidget\(match\[1\],collapsed/);
 assert.doesNotMatch(editor,/Decoration\.widget\(\{widget:new BuilderResponseFooter/);
});
test('Builder response action feedback survives widget DOM replacement for its full display interval',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 assert.match(editor,/const responseActionFeedback=new Map<string,ResponseActionFeedback>\(\)/);
 assert.match(editor,/row\.dataset\.responseIdentity=this\.identity/);
 assert.match(editor,/responseActionFeedback\.get\(this\.identity\)/);
 assert.match(editor,/expiresAt>Date\.now\(\)/);
 assert.match(editor,/for\(const row of view\.dom\.querySelectorAll<HTMLElement>\('\.cm-builder-response-actions'\)\)/);
});

test('Builder response actions are excluded from both global button background and contour renderers',()=>{
 const registry=readFileSync(new URL('../src/composer/runtime/appearance/registry.ts',import.meta.url),'utf8');
 const background=registry.match(/part\("ui\.buttons\.background",[\s\S]*?\n\}\);/)?.[0]??'';
 const contour=registry.match(/part\("ui\.buttons\.contour",[\s\S]*?\n\}\);/)?.[0]??'';
 assert.match(background,/not\(\.cm-builder-response-actions button\)/);
 assert.match(contour,/not\(\.cm-builder-response-actions button\)/);
});

test('Builder response actions use the same document chat-role paint path as Builder and You icons',()=>{
 const editor=readFileSync(new URL('../src/text/editor.ts',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
 const registry=readFileSync(new URL('../src/composer/runtime/appearance/registry.ts',import.meta.url),'utf8');
 assert.match(editor,/classList\.add\('document-chat-icon','document-chat-role'\)/);
 assert.match(styles,/\.cm-builder-response-actions button\.document-chat-role\s*\{/);
 assert.match(styles,/\.cm-builder-response-actions button\.document-chat-role:disabled\s*\{[^}]*opacity:1!important/s);
 assert.match(styles,/\.cm-builder-response-actions button\.document-chat-role svg\s*\{[^}]*stroke:currentColor!important/s);
 assert.doesNotMatch(registry,/not\(\.cm-builder-response-actions button\)/);
});
