import { createApp, h, type App } from 'vue';
import './ui/styles/workbench.css';
import { HostLauncher } from './services/hostLauncher';
import { createWorkbenchStore, type WorkbenchStore } from './state/workbenchStore';
import WorkbenchApp from './ui/WorkbenchApp.vue';

const WORKBENCH_MOUNT_ID = 'st_cw_root';

let activeApp: App<Element> | null = null;
let activeStore: WorkbenchStore | null = null;
let activeMountEl: HTMLElement | null = null;
let closingPromise: Promise<void> | null = null;

async function closeWorkbench(): Promise<void> {
  if (closingPromise) {
    return closingPromise;
  }

  closingPromise = (async () => {
    const storeToDispose = activeStore;
    const appToUnmount = activeApp;
    const mountElToRemove = activeMountEl;

    activeStore = null;
    activeApp = null;
    activeMountEl = null;

    if (storeToDispose) {
      await storeToDispose.dispose();
    }
    if (appToUnmount) {
      appToUnmount.unmount();
    }
    if (mountElToRemove) {
      mountElToRemove.remove();
    }
  })();

  try {
    await closingPromise;
  } finally {
    closingPromise = null;
  }
}

async function openWorkbench(): Promise<void> {
  if (closingPromise) {
    await closingPromise;
  }
  if (activeApp) {
    return;
  }

  const mountEl = document.createElement('div');
  mountEl.id = WORKBENCH_MOUNT_ID;
  document.body.appendChild(mountEl);

  const store = createWorkbenchStore();
  const app = createApp({
    name: 'STCardWorkbenchRoot',
    render: () =>
      h(WorkbenchApp, {
        store,
        onClose: () => {
          void closeWorkbench();
        },
      }),
  });

  activeMountEl = mountEl;
  activeStore = store;
  activeApp = app;

  app.mount(mountEl);
  await store.initialize();
}

const launcher = new HostLauncher({
  onOpenRequested: () => {
    void openWorkbench();
  },
  onDisableRequested: () => closeWorkbench(),
});

if (typeof document !== 'undefined') {
  launcher.init();
}

export { openWorkbench, closeWorkbench, launcher };
