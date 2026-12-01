import { createApp, h } from 'vue';
import workbenchCssText from './ui/styles/workbench.css?inline';
import type {
  MountedWorkbenchHandle,
  MountWorkbenchOptions,
} from './services/workbenchShellController';
import { createWorkbenchStore } from './state/workbenchStore';
import WorkbenchApp from './ui/WorkbenchApp.vue';

export const WORKBENCH_STYLE_ID = 'st_cw_styles';

function ensureWorkbenchStyles(doc: Document): void {
  const existing = doc.getElementById(WORKBENCH_STYLE_ID);
  if (existing) {
    return;
  }
  const styleEl = doc.createElement('style');
  styleEl.id = WORKBENCH_STYLE_ID;
  styleEl.textContent = workbenchCssText;
  (doc.head ?? doc.documentElement).appendChild(styleEl);
}

function removeWorkbenchStyles(doc: Document): void {
  doc.getElementById(WORKBENCH_STYLE_ID)?.remove();
}

/**
 * Narrow runtime mount contract dynamically imported by the thin launcher shell
 * only on the user's first open click. Encapsulates Vue app, store, and style lifecycle.
 */
export function mountWorkbench(options: MountWorkbenchOptions): MountedWorkbenchHandle {
  const { container, onClose } = options;
  const doc = options.doc ?? container.ownerDocument ?? document;

  ensureWorkbenchStyles(doc);

  const store = createWorkbenchStore();
  const app = createApp({
    name: 'STCardWorkbenchRoot',
    render: () =>
      h(WorkbenchApp, {
        store,
        onClose,
      }),
  });

  app.mount(container);
  void store.initialize();

  let disposePromise: Promise<void> | null = null;

  return {
    dispose(): Promise<void> {
      if (disposePromise) {
        return disposePromise;
      }

      disposePromise = (async () => {
        try {
          await store.dispose();
        } finally {
          app.unmount();
          removeWorkbenchStyles(doc);
        }
      })();

      return disposePromise;
    },
  };
}
