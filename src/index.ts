import { getHostWorkbenchSettings } from './services/hostContext';
import { HostLauncher } from './services/hostLauncher';
import { WorkbenchShellController } from './services/workbenchShellController';

let shellController: WorkbenchShellController | null = null;

function getShellController(): WorkbenchShellController {
  if (!shellController) {
    shellController = new WorkbenchShellController({
      loadRuntime: () => import('./workbenchMount'),
      isEnabled: () => getHostWorkbenchSettings().enabled,
    });
  }
  return shellController;
}

async function openWorkbench(): Promise<void> {
  return getShellController().open();
}

async function closeWorkbench(): Promise<void> {
  if (!shellController) {
    return;
  }
  return shellController.close();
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
