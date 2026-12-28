const HISTORY_LENGTH = 180;
const REFRESH_INTERVAL_MS = 200;

export function createPerformanceOverlay(root: HTMLElement) {
  const document = root.ownerDocument;
  const window = document.defaultView!;
  const canvas = root.querySelector('canvas')!;
  const fps = root.querySelector('[data-fps]')!;
  const average = root.querySelector('[data-average]')!;
  const p50 = root.querySelector('[data-p50]')!;
  const p95 = root.querySelector('[data-p95]')!;
  const p99 = root.querySelector('[data-p99]')!;
  const max = root.querySelector('[data-max]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const pauseButton = root.querySelector<HTMLButtonElement>('[data-pause]')!;
  const intervals = new Float64Array(HISTORY_LENGTH);
  const sorted = new Float64Array(HISTORY_LENGTH);
  let context: CanvasRenderingContext2D | null | undefined;
  let frame: number | undefined;
  let previous: number | undefined;
  let lastRefresh = -Infinity;
  let paused = false;
  let cursor = 0;
  let count = 0;

  function refresh() {
    let sum = 0;
    for (let i = 0; i < count; i++) {
      sorted[i] = intervals[i];
      sum += intervals[i];
    }
    sorted.subarray(0, count).sort();
    const midpoint = count >> 1;
    const middle = count % 2 ? sorted[midpoint] : (sorted[midpoint - 1] + sorted[midpoint]) / 2;
    const peak = sorted[count - 1];
    const mean = sum / count;
    fps.textContent = (1000 / mean).toFixed(2);
    average.textContent = mean.toFixed(1);
    p50.textContent = middle.toFixed(1);
    p95.textContent = sorted[Math.ceil(count * 0.95) - 1].toFixed(1);
    p99.textContent = sorted[Math.ceil(count * 0.99) - 1].toFixed(1);
    max.textContent = peak.toFixed(1);

    if (!context) return;
    const { width, height } = canvas;
    const barWidth = width / HISTORY_LENGTH;
    context.clearRect(0, 0, width, height);
    for (let i = 0; i < count; i++) {
      const interval = intervals[(cursor - count + i + HISTORY_LENGTH) % HISTORY_LENGTH];
      const barHeight = Math.max(1, interval / peak * height);
      context.fillRect((HISTORY_LENGTH - count + i) * barWidth, height - barHeight, barWidth, barHeight);
    }
  }

  function sample(timestamp: number) {
    if (previous !== undefined && timestamp > previous) {
      intervals[cursor] = timestamp - previous;
      cursor = (cursor + 1) % HISTORY_LENGTH;
      count = Math.min(count + 1, HISTORY_LENGTH);
      if (timestamp - lastRefresh >= REFRESH_INTERVAL_MS) {
        refresh();
        lastRefresh = timestamp;
      }
    }
    previous = timestamp;
    frame = window.requestAnimationFrame(sample);
  }

  function stop() {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = previous = undefined;
    lastRefresh = -Infinity;
  }

  function syncSampling() {
    if (root.hidden || document.hidden || paused) stop();
    else if (frame === undefined) frame = window.requestAnimationFrame(sample);
  }

  function reset() {
    stop();
    cursor = count = 0;
    for (const readout of [fps, average, p50, p95, p99, max]) readout.textContent = '—';
    context?.clearRect(0, 0, canvas.width, canvas.height);
    syncSampling();
  }

  resetButton.onclick = reset;
  pauseButton.onclick = () => {
    paused = !paused;
    pauseButton.textContent = paused ? 'Resume' : 'Pause';
    syncSampling();
    // Include samples collected since the last scheduled repaint.
    if (paused && count) refresh();
  };

  return {
    enabled: () => !root.hidden,
    setEnabled(enabled: boolean) {
      if (enabled === !root.hidden) return;
      root.hidden = !enabled;
      if (enabled) {
        if (context === undefined) {
          context = canvas.getContext('2d');
          if (context) context.fillStyle = '#b7e792';
        }
        document.addEventListener('visibilitychange', syncSampling);
        syncSampling();
      } else {
        document.removeEventListener('visibilitychange', syncSampling);
        paused = false;
        pauseButton.textContent = 'Pause';
        reset();
      }
    },
  };
}
