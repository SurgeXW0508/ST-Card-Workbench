import { parseHostRegexString } from './worldbookDefaults';

export interface Probe { label: string; pattern: string }
export interface ProbeResult { label: string; problem: string }

// A single worker runs one expression at a time. A timeout destroys the busy worker.
// No card data is interpolated into executable source.
const WORKER_SOURCE = [
  'self.onmessage = ({data}) => {',
  '  try {',
  '    const rx = new RegExp(data.source, data.flags);',
  '    for (const unit of ["a", "1", " ", "ab", "中", "<div>"]) {',
  '      rx.lastIndex = 0;',
  '      rx.test(unit.repeat(1024) + "!");',
  '    }',
  '    self.postMessage(true);',
  '  } catch { self.postMessage(false); }',
  '};',
].join('\n');

export async function probeRegexes(jobs: Probe[], signal: AbortSignal): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  if (!jobs.length || signal.aborted) return results;
  const unavailable = { label: '正则耗时', problem: '当前环境无法启动隔离 Worker，未完成耗时检测。' };
  if (typeof Worker === 'undefined' || typeof URL.createObjectURL !== 'function') return [unavailable];
  let url: string | undefined;
  let worker: Worker | undefined;
  try {
    url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
    for (const { label, pattern } of jobs) {
      if (signal.aborted) break;
      const rx = parseHostRegexString(pattern);
      if (!rx) { results.push({ label, problem: '正则无法编译。' }); continue; }
      const current = worker ??= new Worker(url);
      const status = await new Promise<'ok' | 'cancel' | 'timeout' | 'error' | 'unavailable'>(resolve => {
        const finish = (result: Parameters<typeof resolve>[0]) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          current.onmessage = current.onerror = null;
          if (result !== 'ok') { current.terminate(); worker = undefined; }
          resolve(result);
        };
        const abort = () => finish('cancel');
        const timer = setTimeout(() => finish('timeout'), 1000);
        signal.addEventListener('abort', abort, { once: true });
        current.onmessage = ev => finish(ev.data === true ? 'ok' : 'error');
        current.onerror = () => finish('unavailable');
        try { current.postMessage({ source: rx.source, flags: rx.flags }); }
        catch { finish('unavailable'); }
      });
      if (status === 'unavailable') { results.push(unavailable); break; }
      if (status === 'timeout') results.push({ label, problem: '正则样本超过 1 秒，已终止。请检查嵌套量词与回溯。' });
      if (status === 'error') results.push({ label, problem: '隔离正则匹配失败。' });
    }
  } catch { results.push(unavailable); }
  finally {
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
  }
  return results;
}
