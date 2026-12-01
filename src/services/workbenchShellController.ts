import { notifyHost } from './hostContext';

export const WORKBENCH_MOUNT_ID = 'st_cw_root';

export interface MountedWorkbenchHandle {
  dispose: () => Promise<void>;
}

export interface MountWorkbenchOptions {
  container: HTMLElement;
  onClose: () => void;
  doc?: Document;
}

export interface WorkbenchRuntimeModule {
  mountWorkbench: (options: MountWorkbenchOptions) => MountedWorkbenchHandle;
}

export interface WorkbenchShellControllerDeps {
  loadRuntime: () => Promise<WorkbenchRuntimeModule>;
  doc?: Document;
  isEnabled?: () => boolean;
  onLoadError?: (message: string, error: unknown) => void;
}

/**
 * Thin launcher shell orchestrator that owns open / loading / closing state and
 * the mount container node without importing Vue, stores, styles, or feature code.
 *
 * Lifecycle invariants:
 * - Single in-flight dynamic load (concurrent opens share one promise, never double-mount).
 * - Load failures are never cached; shell resets cleanly to closed so the next click retries.
 * - Close or disable during an in-flight load cancels mount cleanly with zero DOM/style residue.
 * - Disable when never loaded never triggers any runtime import.
 */
export class WorkbenchShellController {
  private readonly loadRuntimeFn: () => Promise<WorkbenchRuntimeModule>;
  private readonly doc: Document;
  private readonly isEnabledFn: () => boolean;
  private readonly onLoadErrorFn: (message: string, error: unknown) => void;

  private cachedModule: WorkbenchRuntimeModule | null = null;
  private activeHandle: MountedWorkbenchHandle | null = null;
  private activeMountEl: HTMLElement | null = null;
  private loadingPromise: Promise<void> | null = null;
  private closingPromise: Promise<void> | null = null;
  private cancelEpoch = 0;

  constructor(deps: WorkbenchShellControllerDeps) {
    this.loadRuntimeFn = deps.loadRuntime;
    this.doc = deps.doc ?? document;
    this.isEnabledFn = deps.isEnabled ?? (() => true);
    this.onLoadErrorFn =
      deps.onLoadError ??
      ((message: string) => {
        notifyHost('error', message);
      });
  }

  public isOpen(): boolean {
    return this.activeHandle !== null;
  }

  public isLoading(): boolean {
    return this.loadingPromise !== null;
  }

  public isClosing(): boolean {
    return this.closingPromise !== null;
  }

  public async open(): Promise<void> {
    if (this.closingPromise) {
      await this.closingPromise;
    }

    if (!this.isEnabledFn()) {
      return;
    }

    if (this.activeHandle) {
      return;
    }

    if (this.loadingPromise) {
      return this.loadingPromise;
    }

    const startEpoch = this.cancelEpoch;

    const loadTask = (async () => {
      let runtimeModule = this.cachedModule;

      if (!runtimeModule) {
        try {
          const loaded = await this.loadRuntimeFn();
          if (!loaded || typeof loaded.mountWorkbench !== 'function') {
            throw new Error('工作台模块缺少 mountWorkbench 入口');
          }
          this.cachedModule = loaded;
          runtimeModule = loaded;
        } catch (err) {
          // Never cache load errors; only notify if not cancelled mid-load.
          if (this.cancelEpoch === startEpoch && this.isEnabledFn()) {
            const detail = err instanceof Error ? err.message : String(err);
            this.onLoadErrorFn(
              `写卡工作台模块加载失败（如刚更新扩展请刷新页面后重试）：${detail}`,
              err,
            );
          }
          return;
        }
      }

      // If closed or disabled while loading, abort mount cleanly with zero DOM/style side effects.
      if (this.cancelEpoch !== startEpoch || !this.isEnabledFn()) {
        return;
      }

      const mountEl = this.doc.createElement('div');
      mountEl.id = WORKBENCH_MOUNT_ID;
      this.doc.body.appendChild(mountEl);

      try {
        const handle = runtimeModule.mountWorkbench({
          container: mountEl,
          doc: this.doc,
          onClose: () => {
            void this.close();
          },
        });
        this.activeMountEl = mountEl;
        this.activeHandle = handle;
      } catch (err) {
        mountEl.remove();
        this.activeMountEl = null;
        this.activeHandle = null;
        const detail = err instanceof Error ? err.message : String(err);
        this.onLoadErrorFn(`写卡工作台挂载失败：${detail}`, err);
        return;
      }

      // Guard against synchronous cancel triggered inside mountWorkbench.
      if (this.cancelEpoch !== startEpoch || !this.isEnabledFn()) {
        await this.teardownMountedInstance();
      }
    })();

    const wrappedLoad = loadTask.finally(() => {
      if (this.loadingPromise === wrappedLoad) {
        this.loadingPromise = null;
      }
    });

    this.loadingPromise = wrappedLoad;
    return wrappedLoad;
  }

  private async teardownMountedInstance(): Promise<void> {
    const handleToDispose = this.activeHandle;
    const mountElToRemove = this.activeMountEl;

    this.activeHandle = null;
    this.activeMountEl = null;

    try {
      if (handleToDispose) {
        await handleToDispose.dispose();
      }
    } finally {
      if (mountElToRemove) {
        mountElToRemove.remove();
      }
    }
  }

  public async close(): Promise<void> {
    // Synchronously invalidate any in-flight open/load.
    this.cancelEpoch += 1;

    if (this.closingPromise) {
      return this.closingPromise;
    }

    const closeTask = (async () => {
      if (this.loadingPromise) {
        try {
          await this.loadingPromise;
        } catch {
          // Load errors are handled on the open path.
        }
      }
      await this.teardownMountedInstance();
    })();

    const wrappedClose = closeTask.finally(() => {
      if (this.closingPromise === wrappedClose) {
        this.closingPromise = null;
      }
    });

    this.closingPromise = wrappedClose;
    return wrappedClose;
  }
}
