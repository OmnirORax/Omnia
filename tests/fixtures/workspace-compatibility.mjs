import {addStructure} from '../../src/core/model.ts';
import {writePaint} from '../../src/core/appearance.ts';
import {authoredWorkspaceFixtures} from './workspace-appearance.mjs';

export const workspaceFixtures=authoredWorkspaceFixtures(addStructure,writePaint);
