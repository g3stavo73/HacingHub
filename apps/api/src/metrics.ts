type Labels = Record<string, string>;

interface CounterState {
  value: number;
  labels: Labels;
}

const counters = new Map<string, CounterState>();
const histograms = new Map<string, { labels: Labels; values: number[] }>();

function labelKey(name: string, labels: Labels): string {
  const sorted = Object.keys(labels)
    .sort()
    .map((k) => `${k}="${labels[k]}"`)
    .join(',');
  return sorted ? `${name}{${sorted}}` : name;
}

export const metrics = {
  inc(name: string, labels: Labels = {}, amount = 1): void {
    const key = labelKey(name, labels);
    const entry = counters.get(key);
    if (entry) entry.value += amount;
    else counters.set(key, { value: amount, labels: { ...labels, __name: name } });
  },

  observe(name: string, value: number, labels: Labels = {}): void {
    const key = labelKey(name, labels);
    const entry = histograms.get(key);
    if (entry) entry.values.push(value);
    else histograms.set(key, { labels: { ...labels, __name: name }, values: [value] });
  },

  render(): string {
    const lines: string[] = [];
    for (const [key, entry] of counters) {
      const name = entry.labels.__name ?? key;
      const labels = Object.entries(entry.labels)
        .filter(([k]) => k !== '__name')
        .map(([k, v]) => `${k}="${v}"`)
        .join(',');
      lines.push(`${name}${labels ? `{${labels}}` : ''} ${entry.value}`);
    }
    for (const [, entry] of histograms) {
      const name = entry.labels.__name ?? 'histogram';
      const labels = Object.entries(entry.labels)
        .filter(([k]) => k !== '__name')
        .map(([k, v]) => `${k}="${v}"`)
        .join(',');
      const suffix = labels ? `,${labels}` : '';
      const sorted = [...entry.values].sort((a, b) => a - b);
      const sum = sorted.reduce((a, b) => a + b, 0);
      lines.push(`${name}_count{${labels}} ${sorted.length}`);
      lines.push(`${name}_sum{${labels}} ${sum}`);
      for (const q of [0.5, 0.9, 0.99]) {
        const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
        const value = sorted[index] ?? 0;
        lines.push(`${name}{quantile="${q}"${suffix}} ${value}`);
      }
    }
    const memory = process.memoryUsage();
    lines.push(`process_resident_memory_bytes ${memory.rss}`);
    lines.push(`process_heap_used_bytes ${memory.heapUsed}`);
    lines.push(`process_uptime_seconds ${process.uptime()}`);
    return `${lines.join('\n')}\n`;
  },
};
