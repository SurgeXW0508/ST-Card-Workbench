import { describe, expect, it, vi } from 'vitest';
import type { SillyTavernContext, SillyTavernEventSource, TavernHelperGlobal } from '@/types';
import {
  HostPresetSync,
  OAI_PRESET_CHANGED_AFTER_EVENT,
} from '@/services/hostPresetSync';

function createMockEventBus() {
  const map = new Map<string, Set<(...args: unknown[]) => void>>();
  const eventSource: SillyTavernEventSource = {
    on(event, fn) {
      if (!map.has(event)) map.set(event, new Set());
      map.get(event)!.add(fn);
    },
    removeListener(event, fn) {
      map.get(event)?.delete(fn);
    },
  };
  return {
    eventSource,
    emit(event: string) {
      for (const fn of Array.from(map.get(event) ?? [])) {
        fn();
      }
    },
    count(event: string): number {
      return map.get(event)?.size ?? 0;
    },
    allEvents(): string[] {
      return Array.from(map.keys()).filter((k) => (map.get(k)?.size ?? 0) > 0);
    },
  };
}

describe('HostPresetSync (read-only projection & single-event subscription)', () => {
  it('subscribes exclusively to oai_preset_changed_after and removes listener on dispose', () => {
    const bus = createMockEventBus();
    const ctx: SillyTavernContext = {
      eventSource: bus.eventSource,
      eventTypes: { OAI_PRESET_CHANGED_AFTER: 'oai_preset_changed_after' },
    };

    const sync = new HostPresetSync({ getContext: () => ctx, getTavernHelper: () => null });
    const onChanged = vi.fn();

    sync.subscribe(onChanged);
    // Calling subscribe again must remain a single subscription (idempotent)
    sync.subscribe(onChanged);

    expect(bus.allEvents()).toEqual([OAI_PRESET_CHANGED_AFTER_EVENT]);
    expect(bus.count(OAI_PRESET_CHANGED_AFTER_EVENT)).toBe(1);
    expect(bus.count('preset_changed')).toBe(0);

    bus.emit(OAI_PRESET_CHANGED_AFTER_EVENT);
    expect(onChanged).toHaveBeenCalledTimes(1);

    sync.dispose();
    expect(bus.count(OAI_PRESET_CHANGED_AFTER_EVENT)).toBe(0);
    bus.emit(OAI_PRESET_CHANGED_AFTER_EVENT);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('returns frozen read-only snapshots keyed by loaded preset name and reports missing named presets without reusing stale snapshots', () => {
    let available = ['Preset-Alpha', 'Preset-Beta'];
    const rawPreset = {
      prompts: [
        { id: 'main', name: 'Main', enabled: true, role: 'system' as const, content: 'ORIGINAL' },
      ],
    };

    const helper: TavernHelperGlobal = {
      getPresetNames: () => available,
      getLoadedPresetName: () => 'Preset-Alpha',
      getPreset: (target) => {
        if (target === 'in_use' || target === 'Preset-Alpha') return rawPreset;
        return null;
      },
    };

    const sync = new HostPresetSync({ getTavernHelper: () => helper });

    const inUse = sync.refreshSnapshot('in_use');
    expect(inUse.helperAvailable).toBe(true);
    expect(inUse.resolvedPresetName).toBe('Preset-Alpha');
    expect(inUse.missingNamedPreset).toBeNull();
    expect(inUse.snapshot).not.toBeNull();
    expect(Object.isFrozen(inUse.snapshot)).toBe(true);
    expect(Object.isFrozen(inUse.snapshot!.prompts)).toBe(true);

    // External mutation does not alter frozen snapshot
    rawPreset.prompts[0].content = 'MUTATED';
    expect(inUse.snapshot!.prompts[0].content).toBe('ORIGINAL');

    // Named preset deleted -> snapshot cleared to null and missingNamedPreset populated
    available = ['Preset-Alpha'];
    const missing = sync.refreshSnapshot('named', 'Preset-Deleted');
    expect(missing.snapshot).toBeNull();
    expect(missing.missingNamedPreset).toBe('Preset-Deleted');
  });

  it('degrades gracefully when TavernHelper is absent without throwing', () => {
    const sync = new HostPresetSync({ getTavernHelper: () => null });
    expect(sync.isPresetReaderAvailable()).toBe(false);
    const res = sync.refreshSnapshot('in_use');
    expect(res.helperAvailable).toBe(false);
    expect(res.snapshot).toBeNull();
    expect(res.missingNamedPreset).toBeNull();
  });
});
