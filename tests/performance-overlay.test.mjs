import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createPerformanceOverlay } from '../src/ui/performanceOverlay.ts';

function harness() {
  const pending = new Map();
  const bars = [];
  let nextId = 0;
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    defaultView: {
      requestAnimationFrame(callback) {
        pending.set(nextId, callback);
        return nextId++;
      },
      cancelAnimationFrame(id) { pending.delete(id); },
    },
  });
  const context = {
    clearRect() { bars.length = 0; },
    fillRect(...bar) { bars.push(bar); },
  };
  const canvas = { width: 360, height: 64, getContext: () => context };
  const readouts = Array.from({ length: 6 }, () => ({ textContent: '—' }));
  const reset = {};
  const pause = { textContent: 'Pause' };
  const elements = new Map([
    ['canvas', canvas],
    ['[data-reset]', reset],
    ['[data-pause]', pause],
    ...['fps', 'average', 'p50', 'p95', 'p99', 'max'].map((name, index) => [`[data-${name}]`, readouts[index]]),
  ]);
  const root = { hidden: true, ownerDocument: document, querySelector: key => elements.get(key) };
  return {
    overlay: createPerformanceOverlay(root),
    pending,
    bars,
    values: () => readouts.map(readout => readout.textContent),
    reset: () => reset.onclick(),
    togglePause: () => pause.onclick(),
    pauseLabel: () => pause.textContent,
    tick(time) {
      assert.equal(pending.size, 1);
      const [[id, callback]] = pending;
      pending.delete(id);
      callback(time);
    },
    setHidden(hidden) {
      document.hidden = hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

test('samples actual rAF intervals and scales the whole graph to the rolling maximum', () => {
  const { overlay, bars, values, tick } = harness();
  overlay.setEnabled(true);
  tick(0);
  tick(10);
  tick(20);
  tick(60);
  tick(3080);
  assert.deepEqual(values(), ['1.30', '770.0', '25.0', '3020.0', '3020.0', '3020.0']);
  assert.equal(bars.length, 4);
  assert.equal(bars.at(-1)[3], 64);
  assert.ok(bars.at(-2)[3] < 2);

  for (let i = 1; i <= 20; i++) tick(3080 + i * 20);
  assert.deepEqual(values().slice(2), ['20.0', '40.0', '3020.0', '3020.0']);

  for (let i = 21; i <= 100; i++) tick(3080 + i * 20);
  assert.deepEqual(values().slice(2), ['20.0', '20.0', '40.0', '3020.0']);

  for (let i = 101; i <= 180; i++) tick(3080 + i * 20);
  assert.deepEqual(values(), ['50.00', '20.0', '20.0', '20.0', '20.0', '20.0']);
  assert.equal(bars.length, 180);
  assert.ok(bars.every(bar => bar[3] === 64));
});

test('does no sampling while off or hidden and excludes time spent in a hidden tab', () => {
  const { overlay, pending, values, tick, setHidden } = harness();
  assert.equal(pending.size, 0);
  overlay.setEnabled(true);
  overlay.setEnabled(true);
  tick(100);
  tick(120);
  setHidden(true);
  assert.equal(pending.size, 0);
  setHidden(false);
  tick(60_000);
  tick(60_020);
  assert.deepEqual(values(), ['50.00', '20.0', '20.0', '20.0', '20.0', '20.0']);
  overlay.setEnabled(false);
  assert.equal(pending.size, 0);
  assert.deepEqual(values(), Array(6).fill('—'));
  setHidden(true);
  setHidden(false);
  assert.equal(pending.size, 0);
  overlay.setEnabled(true);
  tick(70_000);
  tick(70_040);
  assert.deepEqual(values(), ['25.00', '40.0', '40.0', '40.0', '40.0', '40.0']);
});

test('pause publishes pending samples and freezes them until resumed or reset', () => {
  const { overlay, pending, bars, values, tick, togglePause, pauseLabel, reset, setHidden } = harness();
  overlay.setEnabled(true);
  tick(0);
  tick(20);
  tick(60);
  assert.equal(values()[0], '50.00');
  togglePause();
  assert.equal(pauseLabel(), 'Resume');
  assert.equal(pending.size, 0);
  assert.deepEqual(values(), ['33.33', '30.0', '30.0', '40.0', '40.0', '40.0']);
  assert.equal(bars.length, 2);
  setHidden(true);
  setHidden(false);
  assert.equal(pending.size, 0);
  togglePause();
  tick(1000);
  tick(1030);
  assert.deepEqual(values(), ['33.33', '30.0', '30.0', '40.0', '40.0', '40.0']);
  assert.equal(bars.length, 3);

  togglePause();
  reset();
  assert.equal(pauseLabel(), 'Resume');
  assert.equal(pending.size, 0);
  assert.equal(bars.length, 0);
  assert.deepEqual(values(), Array(6).fill('—'));
  togglePause();
  tick(2000);
  tick(2025);
  assert.deepEqual(values(), ['40.00', '25.0', '25.0', '25.0', '25.0', '25.0']);
  reset();
  tick(2050);
  tick(2070);
  assert.deepEqual(values(), ['50.00', '20.0', '20.0', '20.0', '20.0', '20.0']);
});


test('performance overlay has no panel or graph background', async () => {
  const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');
  const panel = css.match(/#performance-overlay\\s*\\{([^}]+)\\}/)?.[1] ?? '';
  const graph = css.match(/#performance-overlay canvas\\s*\\{([^}]+)\\}/)?.[1] ?? '';
  assert.match(panel, /background:\\s*transparent/);
  assert.match(panel, /border:\\s*0/);
  assert.match(panel, /padding:\\s*0/);
  assert.match(graph, /background:\\s*transparent/);
});
