import {addStructure} from '../../src/core/model.ts';
import {writePaint} from '../../src/core/appearance.ts';
import {authoredWorkspaceFixtures} from './workspace-appearance.mjs';

import {editHierarchicalPreset} from './workspace-ac-preset.mjs';

export const workspaceFixtures=[...authoredWorkspaceFixtures(addStructure,writePaint),{id:'hierarchical-ac-preset',edit:world=>{editHierarchicalPreset(world);}}];
