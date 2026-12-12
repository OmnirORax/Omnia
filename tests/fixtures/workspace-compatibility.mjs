import {addStructure} from '../../src/core/model.ts';
import {writePaint} from '../../src/core/appearance.ts';
import {authoredWorkspaceFixtures} from './workspace-appearance.mjs';

import {emptyUILayout} from '../../src/composer/runtime/ui/layout.ts';
import {editHierarchicalPreset} from './workspace-ac-preset.mjs';

export const workspaceFixtures=[...authoredWorkspaceFixtures(addStructure,writePaint),{id:'hierarchical-ac-preset',edit:world=>{editHierarchicalPreset(world);}},{id:'workspace-session',edit:world=>{
 world.session={version:1,views:{state:{menu:null,windows:{doc:{kind:'document',instance:7,args:[{born:1,at:[0,0,0]}]},composer:{kind:'composer',instance:8,args:[{born:2,at:[1,0,0]}]}}},poses:{7:'left: 42px; top: 80px;'}},layout:{...emptyUILayout(),hideNames:true},details:{'window:8/composer-panel':{kind:'presets'}},shortcuts:{Omnium:{'world:5':'5'}},selection:[]};
}}];
