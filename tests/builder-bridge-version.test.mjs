import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const manifestPath = 'integrations/chatgpt-web/manifest.json';
const backgroundPath = 'integrations/chatgpt-web/background.mjs';
const pagePath = 'integrations/chatgpt-web/chatgpt-page.js';
const appPath = 'src/text/webBuilder.ts';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

function versionParts(version) {
  assert.match(version, /^\d+(?:\.\d+){0,3}$/, 'Invalid extension version');
  const parts = version.split('.').map(Number);
  while (parts.length < 4) parts.push(0);
  return parts;
}
function compareVersions(a, b) {
  const x = versionParts(a), y = versionParts(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return Math.sign(x[i] - y[i]);
  return 0;
}
function revision(source, constant, required = true) {
  const match = source.match(new RegExp('\\bconst\\s+' + constant + "\\s*=\\s*['\"]([^'\"]+)['\"]"));
  if (required) assert.ok(match, 'Missing bridge revision: ' + constant);
  return match?.[1];
}
function release(readSource, requireRevision = true) {
  return {
    version: JSON.parse(readSource(manifestPath)).version,
    revision: revision(readSource(backgroundPath), 'BRIDGE_REVISION', requireRevision),
  };
}
function assertForward(previous, next) {
  const order = compareVersions(next.version, previous.version);
  assert.ok(order >= 0, 'Builder extension version regressed: ' + previous.version + ' -> ' + next.version);
  if (previous.revision !== next.revision) {
    assert.ok(order > 0, 'Changing the Builder bridge revision requires a newer extension version');
  }
}

test('Builder application, background and page agree on the active bridge release', () => {
  const current = release(read);
  // First release protected by this guard. Never lower the floor when reverting a feature.
  assert.ok(compareVersions(current.version, '0.1.67') >= 0, 'Builder extension release regressed below 0.1.67');
  assert.equal(revision(read(pagePath), 'PAGE_BRIDGE_REVISION'), current.revision);
  assert.equal(revision(read(appPath), 'BUILDER_BRIDGE_REVISION'), current.revision);
});

test('Builder release guard rejects rollback and revision reuse', () => {
  const original = {version: '0.1.67', revision: 'media-v5'};
  assert.throws(() => assertForward(original, {version: '0.1.66', revision: 'widget-v4'}), /regressed/);
  assert.throws(() => assertForward(original, {version: '0.1.67', revision: 'widget-v4'}), /newer extension version/);
  assert.doesNotThrow(() => assertForward({version: '0.1.47'}, original));
  assert.doesNotThrow(() => assertForward(original, {...original}));
  assert.doesNotThrow(() => assertForward(original, {version: '0.2.0', revision: 'v6'}));
  assert.doesNotThrow(() => assertForward({version: '0.1.99', revision: 'v6'}, {version: '0.1.100', revision: 'v7'}));
});

test('Builder release does not regress relative to the preceding branch push', () => {
  const previous = process.env.BUILDER_PREVIOUS_SHA;
  if (!previous || /^0+$/.test(previous)) return; // Local tests or a newly created branch.
  assert.match(previous, /^[a-f0-9]{40}$/i, 'Expected previous push commit SHA');
  // Fail rather than silently bypassing the guard if CI did not fetch its comparison commit.
  execFileSync('git', ['cat-file', '-e', previous + '^{commit}']);
  const manifest = execFileSync('git', ['ls-tree', previous, '--', manifestPath], {encoding: 'utf8'});
  if (!manifest.trim()) return; // The bridge did not exist in this branch's previous revision.
  const readPrevious = path => execFileSync('git', ['show', previous + ':' + path], {encoding: 'utf8'});
  // Older releases predate the explicit revision handshake.
  assertForward(release(readPrevious, false), release(read));
});
