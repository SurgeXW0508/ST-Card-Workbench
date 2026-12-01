// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SillyTavernContext } from '@/types';
import {
  HostLauncher,
  SETTINGS_ENABLE_CHECKBOX_ID,
  WAND_BUTTON_ID,
} from '@/services/hostLauncher';
import {
  WORKBENCH_MOUNT_ID,
  WorkbenchShellController,
  type MountWorkbenchOptions,
  type WorkbenchRuntimeModule,
} from '@/services/workbenchShellController';
import { mountWorkbench, WORKBENCH_STYLE_ID } from '@/workbenchMount';

function createStubRuntime(options?: {
  onMount?: (opts: MountWorkbenchOptions) => void;
  onDispose?: () => void;
}): WorkbenchRuntimeModule {
  return {
    mountWorkbench(opts) {
      const doc = opts.doc ?? document;
      if (!doc.getElementById(WORKBENCH_STYLE_ID)) {
        const style = doc.createElement('style');
        style.id = WORKBENCH_STYLE_ID;
        style.textContent = '.st-cw-overlay { display: flex; }';
        doc.head.appendChild(style);
      }
      const marker = doc.createElement('div');
      marker.className = 'st-cw-stub-body';
      opts.container.appendChild(marker);
      options?.onMount?.(opts);

      return {
        async dispose() {
          options?.onDispose?.();
          doc.getElementById(WORKBENCH_STYLE_ID)?.remove();
        },
      };
    },
  };
}

describe('WorkbenchShellController & Lazy Mount Lifecycle', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <div id="extensionsMenuButton" style="display: none;"></div>
      <div id="extensionsMenu" style="display: none;"></div>
      <div id="extensions_settings2"></div>
    `;
  });

  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('does not load body on launcher init; loads exactly once on first open, reuses on reopen, and never loads on disable-before-open', async () => {
    const loadRuntime = vi.fn(async () => createStubRuntime());
    let enabled = true;

    const shell = new WorkbenchShellController({
      loadRuntime,
      doc: document,
      isEnabled: () => enabled,
    });

    const mockContext: SillyTavernContext = {
      extensionSettings: {},
      saveSettingsDebounced: vi.fn(),
    };

    const launcher = new HostLauncher(
      {
        onOpenRequested: () => {
          void shell.open();
        },
        onDisableRequested: () => {
          enabled = false;
          return shell.close();
        },
      },
      { doc: document, getContext: () => mockContext },
    );

    launcher.init();

    // 1) Startup init must trigger ZERO body load, ZERO mount container, ZERO style node
    expect(loadRuntime).not.toHaveBeenCalled();
    expect(document.getElementById(WORKBENCH_MOUNT_ID)).toBeNull();
    expect(document.getElementById(WORKBENCH_STYLE_ID)).toBeNull();

    // 2) Disabling before ever opening must NEVER trigger dynamic import
    const checkbox = document.getElementById(SETTINGS_ENABLE_CHECKBOX_ID) as HTMLInputElement;
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));
    await Promise.resolve();
    expect(loadRuntime).not.toHaveBeenCalled();

    // Re-enable
    enabled = true;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    expect(document.getElementById(WAND_BUTTON_ID)).not.toBeNull();

    // 3) First open loads body exactly once
    await shell.open();
    expect(loadRuntime).toHaveBeenCalledTimes(1);
    expect(shell.isOpen()).toBe(true);
    expect(document.querySelectorAll(`#${WORKBENCH_MOUNT_ID}`)).toHaveLength(1);
    expect(document.querySelectorAll(`#${WORKBENCH_STYLE_ID}`)).toHaveLength(1);

    // Close completely removes container & style
    await shell.close();
    expect(shell.isOpen()).toBe(false);
    expect(document.getElementById(WORKBENCH_MOUNT_ID)).toBeNull();
    expect(document.getElementById(WORKBENCH_STYLE_ID)).toBeNull();

    // 4) Subsequent open reuses cached module without invoking loadRuntime again
    await shell.open();
    expect(loadRuntime).toHaveBeenCalledTimes(1);
    expect(shell.isOpen()).toBe(true);
    expect(document.querySelectorAll(`#${WORKBENCH_STYLE_ID}`)).toHaveLength(1);

    await shell.close();
    launcher.dispose();
  });

  it('coalesces concurrent open clicks into a single in-flight load and mounts only one instance', async () => {
    let resolveLoad!: (mod: WorkbenchRuntimeModule) => void;
    const mountSpy = vi.fn();

    const loadRuntime = vi.fn(
      () =>
        new Promise<WorkbenchRuntimeModule>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const shell = new WorkbenchShellController({
      loadRuntime,
      doc: document,
    });

    const p1 = shell.open();
    const p2 = shell.open();
    const p3 = shell.open();

    expect(shell.isLoading()).toBe(true);
    expect(loadRuntime).toHaveBeenCalledTimes(1);

    resolveLoad(createStubRuntime({ onMount: mountSpy }));
    await Promise.all([p1, p2, p3]);

    expect(mountSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(`#${WORKBENCH_MOUNT_ID}`)).toHaveLength(1);
    expect(document.querySelectorAll(`#${WORKBENCH_STYLE_ID}`)).toHaveLength(1);

    await shell.close();
  });

  it('recovers cleanly to closed state on dynamic import failure and retries successfully on next click', async () => {
    let shouldFail = true;
    const onLoadError = vi.fn();

    const loadRuntime = vi.fn(async () => {
      if (shouldFail) {
        throw new Error('Failed to fetch dynamically imported module');
      }
      return createStubRuntime();
    });

    const shell = new WorkbenchShellController({
      loadRuntime,
      doc: document,
      onLoadError,
    });

    // First attempt fails -> readable error, closed state, zero DOM/style residue
    await shell.open();
    expect(loadRuntime).toHaveBeenCalledTimes(1);
    expect(onLoadError).toHaveBeenCalledTimes(1);
    expect(onLoadError.mock.calls[0][0]).toContain('加载失败');
    expect(shell.isOpen()).toBe(false);
    expect(shell.isLoading()).toBe(false);
    expect(document.getElementById(WORKBENCH_MOUNT_ID)).toBeNull();
    expect(document.getElementById(WORKBENCH_STYLE_ID)).toBeNull();

    // Second attempt retries (failure was NOT cached) and succeeds
    shouldFail = false;
    await shell.open();
    expect(loadRuntime).toHaveBeenCalledTimes(2);
    expect(shell.isOpen()).toBe(true);
    expect(document.getElementById(WORKBENCH_MOUNT_ID)).not.toBeNull();
    expect(document.getElementById(WORKBENCH_STYLE_ID)).not.toBeNull();

    await shell.close();
  });

  it('leaves zero mount container and zero style node when closed or disabled mid-load', async () => {
    let resolveLoad!: (mod: WorkbenchRuntimeModule) => void;
    const mountSpy = vi.fn();
    let enabled = true;

    const loadRuntime = vi.fn(
      () =>
        new Promise<WorkbenchRuntimeModule>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const shell = new WorkbenchShellController({
      loadRuntime,
      doc: document,
      isEnabled: () => enabled,
    });

    // Case A: close() called mid-load
    const openPromise = shell.open();
    expect(shell.isLoading()).toBe(true);
    const closePromise = shell.close();

    resolveLoad(createStubRuntime({ onMount: mountSpy }));
    await Promise.all([openPromise, closePromise]);

    expect(mountSpy).not.toHaveBeenCalled();
    expect(shell.isOpen()).toBe(false);
    expect(document.getElementById(WORKBENCH_MOUNT_ID)).toBeNull();
    expect(document.getElementById(WORKBENCH_STYLE_ID)).toBeNull();

    // Case B: disabled mid-load on a fresh controller
    const loadRuntime2 = vi.fn(
      () =>
        new Promise<WorkbenchRuntimeModule>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const shell2 = new WorkbenchShellController({
      loadRuntime: loadRuntime2,
      doc: document,
      isEnabled: () => enabled,
    });

    const open2 = shell2.open();
    enabled = false;
    const disableClose = shell2.close();
    resolveLoad(createStubRuntime({ onMount: mountSpy }));
    await Promise.all([open2, disableClose]);

    expect(mountSpy).not.toHaveBeenCalled();
    expect(shell2.isOpen()).toBe(false);
    expect(document.getElementById(WORKBENCH_MOUNT_ID)).toBeNull();
    expect(document.getElementById(WORKBENCH_STYLE_ID)).toBeNull();
  });

  it('injects exactly one style node and cleans up completely across repeated open/close cycles with real mountWorkbench', async () => {
    // Provide clean minimal fetch stub so store.initialize() completes cleanly with 404 (empty)
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => new Response('Not Found', { status: 404 })) as typeof fetch;

    try {
      const loadRuntime = vi.fn(async () => ({ mountWorkbench }));
      const shell = new WorkbenchShellController({
        loadRuntime,
        doc: document,
      });

      for (let cycle = 0; cycle < 3; cycle++) {
        await shell.open();
        expect(document.querySelectorAll(`#${WORKBENCH_MOUNT_ID}`)).toHaveLength(1);
        expect(document.querySelectorAll(`#${WORKBENCH_STYLE_ID}`)).toHaveLength(1);
        expect(document.getElementById(WORKBENCH_STYLE_ID)!.textContent!.length).toBeGreaterThan(100);

        await shell.close();
        expect(document.querySelectorAll(`#${WORKBENCH_MOUNT_ID}`)).toHaveLength(0);
        expect(document.querySelectorAll(`#${WORKBENCH_STYLE_ID}`)).toHaveLength(0);
      }

      expect(loadRuntime).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
