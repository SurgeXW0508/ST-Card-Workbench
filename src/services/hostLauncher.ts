import type { SillyTavernContext } from '@/types';
import {
  getHostContext,
  getHostWorkbenchSettings,
  updateHostWorkbenchSettings,
} from './hostContext';

export const WAND_CONTAINER_ID = 'st_cw_wand_container';
export const WAND_BUTTON_ID = 'st_cw_open_menu_item';
export const SETTINGS_DRAWER_ID = 'st_cw_settings_drawer';
export const SETTINGS_ENABLE_CHECKBOX_ID = 'st_cw_enabled_toggle';
export const SETTINGS_OPEN_BUTTON_ID = 'st_cw_settings_open_btn';

export interface HostLauncherCallbacks {
  onOpenRequested: () => void;
  onDisableRequested: () => void | Promise<void>;
}

export interface HostLauncherDeps {
  doc?: Document;
  getContext?: () => SillyTavernContext | null;
  version?: string;
  maxFallbackAttempts?: number;
  fallbackIntervalMs?: number;
}

export class HostLauncher {
  private readonly doc: Document;
  private readonly getContextFn: () => SillyTavernContext | null;
  private readonly callbacks: HostLauncherCallbacks;
  private readonly version: string;
  private readonly maxFallbackAttempts: number;
  private readonly fallbackIntervalMs: number;

  private appReadyHandler: (() => void) | null = null;
  private appReadyEventName: string | null = null;
  private fallbackTimer: ReturnType<typeof setInterval> | null = null;
  private fallbackAttempts = 0;

  private wandClickHandler: ((ev: Event) => void) | null = null;
  private wandKeydownHandler: ((ev: KeyboardEvent) => void) | null = null;
  private settingsToggleHandler: ((ev: Event) => void) | null = null;
  private settingsOpenHandler: ((ev: Event) => void) | null = null;

  private mounted = false;

  constructor(callbacks: HostLauncherCallbacks, deps: HostLauncherDeps = {}) {
    this.callbacks = callbacks;
    this.doc = deps.doc ?? document;
    this.getContextFn = deps.getContext ?? getHostContext;
    this.version = deps.version ?? (typeof __CW_VERSION__ !== 'undefined' ? __CW_VERSION__ : '0.1.0');
    this.maxFallbackAttempts = deps.maxFallbackAttempts ?? 20;
    this.fallbackIntervalMs = deps.fallbackIntervalMs ?? 250;
  }

  public init(): void {
    const context = this.getContextFn();
    const eventSource = context?.eventSource;
    const appReadyEvent = context?.eventTypes?.APP_READY ?? context?.event_types?.APP_READY ?? 'app_ready';

    if (this.tryMountHostControls()) {
      return;
    }

    if (eventSource && typeof eventSource.on === 'function') {
      this.appReadyEventName = appReadyEvent;
      this.appReadyHandler = () => {
        this.clearAppReadyListener();
        this.tryMountHostControls();
      };
      eventSource.on(appReadyEvent, this.appReadyHandler);
    }

    // Bounded fallback for cases where APP_READY fired before this extension loaded.
    this.fallbackAttempts = 0;
    this.fallbackTimer = setInterval(() => {
      this.fallbackAttempts += 1;
      if (this.tryMountHostControls() || this.fallbackAttempts >= this.maxFallbackAttempts) {
        this.clearFallbackTimer();
        this.clearAppReadyListener();
      }
    }, this.fallbackIntervalMs);
  }

  public tryMountHostControls(): boolean {
    const menuEl = this.doc.getElementById('extensionsMenu');
    const settingsRoot = this.doc.getElementById('extensions_settings2');

    if (!menuEl && !settingsRoot) {
      return false;
    }

    const hostSettings = getHostWorkbenchSettings(this.getContextFn());

    if (settingsRoot) {
      this.mountSettingsPanel(settingsRoot, hostSettings.enabled);
    }

    if (menuEl) {
      if (hostSettings.enabled) {
        this.mountWandItem(menuEl);
      } else {
        this.unmountWandItem();
      }
    }

    // Complete bootstrap once both hosts are mounted (or at least menuEl is ready).
    if (menuEl && settingsRoot) {
      this.mounted = true;
      this.clearAppReadyListener();
      this.clearFallbackTimer();
      return true;
    }

    return false;
  }

  public mountWandItem(menuEl?: HTMLElement | null): void {
    const targetMenu = menuEl ?? this.doc.getElementById('extensionsMenu');
    if (!targetMenu) return;

    this.unmountWandItem();

    const container = this.doc.createElement('div');
    container.id = WAND_CONTAINER_ID;
    container.className = 'extension_container';

    const item = this.doc.createElement('div');
    item.id = WAND_BUTTON_ID;
    item.className = 'list-group-item flex-container flexGap5';
    item.setAttribute('role', 'button');
    item.tabIndex = 0;

    const icon = this.doc.createElement('div');
    icon.className = 'fa-solid fa-compass-drafting extensionsMenuExtensionButton';

    const label = this.doc.createElement('span');
    label.textContent = '写卡工作台';

    item.appendChild(icon);
    item.appendChild(label);
    container.appendChild(item);

    this.wandClickHandler = () => {
      this.callbacks.onOpenRequested();
    };
    this.wandKeydownHandler = (ev: KeyboardEvent) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        this.callbacks.onOpenRequested();
      }
    };

    item.addEventListener('click', this.wandClickHandler);
    item.addEventListener('keydown', this.wandKeydownHandler);
    targetMenu.appendChild(container);

    // Ensure the magic-wand button is visible even when no other extension added items.
    const wandBtn = this.doc.getElementById('extensionsMenuButton');
    if (wandBtn) {
      const currentDisplay = wandBtn.style.display;
      if (!currentDisplay || currentDisplay === 'none') {
        wandBtn.style.display = 'flex';
      }
    }
  }

  public unmountWandItem(): void {
    const existingItem = this.doc.getElementById(WAND_BUTTON_ID);
    if (existingItem) {
      if (this.wandClickHandler) {
        existingItem.removeEventListener('click', this.wandClickHandler);
      }
      if (this.wandKeydownHandler) {
        existingItem.removeEventListener('keydown', this.wandKeydownHandler);
      }
    }
    this.wandClickHandler = null;
    this.wandKeydownHandler = null;

    const existingContainer = this.doc.getElementById(WAND_CONTAINER_ID);
    existingContainer?.remove();
  }

  private mountSettingsPanel(settingsRoot: HTMLElement, initialEnabled: boolean): void {
    if (this.doc.getElementById(SETTINGS_DRAWER_ID)) {
      this.syncSettingsControls(initialEnabled);
      return;
    }

    const drawer = this.doc.createElement('div');
    drawer.id = SETTINGS_DRAWER_ID;
    drawer.className = 'inline-drawer';

    const header = this.doc.createElement('div');
    header.className = 'inline-drawer-toggle inline-drawer-header';

    const title = this.doc.createElement('b');
    title.textContent = '写卡工作台 (Card Workbench)';

    const icon = this.doc.createElement('div');
    icon.className = 'inline-drawer-icon fa-solid fa-circle-chevron-down down';

    header.appendChild(title);
    header.appendChild(icon);

    const content = this.doc.createElement('div');
    content.className = 'inline-drawer-content';

    const toggleLabel = this.doc.createElement('label');
    toggleLabel.className = 'checkbox_label';
    toggleLabel.setAttribute('for', SETTINGS_ENABLE_CHECKBOX_ID);

    const checkbox = this.doc.createElement('input');
    checkbox.id = SETTINGS_ENABLE_CHECKBOX_ID;
    checkbox.type = 'checkbox';
    checkbox.checked = initialEnabled;

    const toggleText = this.doc.createElement('span');
    toggleText.textContent = '启用写卡工作台';

    toggleLabel.appendChild(checkbox);
    toggleLabel.appendChild(toggleText);

    const actionsRow = this.doc.createElement('div');
    actionsRow.className = 'flex-container flexGap5 marginTopBot5';

    const openBtn = this.doc.createElement('button');
    openBtn.id = SETTINGS_OPEN_BUTTON_ID;
    openBtn.type = 'button';
    openBtn.className = 'menu_button menu_button_icon';
    openBtn.disabled = !initialEnabled;

    const openBtnIcon = this.doc.createElement('i');
    openBtnIcon.className = 'fa-solid fa-compass-drafting';
    const openBtnText = this.doc.createElement('span');
    openBtnText.textContent = '打开写卡工作台';
    openBtn.appendChild(openBtnIcon);
    openBtn.appendChild(openBtnText);

    actionsRow.appendChild(openBtn);

    const meta = this.doc.createElement('small');
    meta.style.opacity = '0.75';
    meta.textContent = `v${this.version} · 关闭或禁用时保持零后台驻留`;

    content.appendChild(toggleLabel);
    content.appendChild(actionsRow);
    content.appendChild(meta);

    drawer.appendChild(header);
    drawer.appendChild(content);

    // Note: SillyTavern attaches delegated click handlers to `.inline-drawer-toggle`,
    // so we avoid adding duplicate toggle logic when SillyTavern handles it; if running
    // outside jQuery delegation in isolated tests, keep content visible by default.
    this.settingsToggleHandler = () => {
      const enabled = checkbox.checked;
      updateHostWorkbenchSettings({ enabled }, this.getContextFn());
      this.syncSettingsControls(enabled);

      if (enabled) {
        this.mountWandItem();
      } else {
        this.unmountWandItem();
        void this.callbacks.onDisableRequested();
      }
    };

    this.settingsOpenHandler = () => {
      const current = getHostWorkbenchSettings(this.getContextFn());
      if (!current.enabled) return;
      this.callbacks.onOpenRequested();
    };

    checkbox.addEventListener('change', this.settingsToggleHandler);
    openBtn.addEventListener('click', this.settingsOpenHandler);
    settingsRoot.appendChild(drawer);
  }

  private syncSettingsControls(enabled: boolean): void {
    const checkbox = this.doc.getElementById(SETTINGS_ENABLE_CHECKBOX_ID) as HTMLInputElement | null;
    if (checkbox) {
      checkbox.checked = enabled;
    }
    const openBtn = this.doc.getElementById(SETTINGS_OPEN_BUTTON_ID) as HTMLButtonElement | null;
    if (openBtn) {
      openBtn.disabled = !enabled;
    }
  }

  private clearAppReadyListener(): void {
    if (this.appReadyHandler && this.appReadyEventName) {
      const eventSource = this.getContextFn()?.eventSource;
      eventSource?.removeListener(this.appReadyEventName, this.appReadyHandler);
    }
    this.appReadyHandler = null;
    this.appReadyEventName = null;
  }

  private clearFallbackTimer(): void {
    if (this.fallbackTimer !== null) {
      clearInterval(this.fallbackTimer);
      this.fallbackTimer = null;
    }
  }

  public isMounted(): boolean {
    return this.mounted;
  }

  public dispose(): void {
    this.clearAppReadyListener();
    this.clearFallbackTimer();
    this.unmountWandItem();

    const checkbox = this.doc.getElementById(SETTINGS_ENABLE_CHECKBOX_ID);
    if (checkbox && this.settingsToggleHandler) {
      checkbox.removeEventListener('change', this.settingsToggleHandler);
    }
    const openBtn = this.doc.getElementById(SETTINGS_OPEN_BUTTON_ID);
    if (openBtn && this.settingsOpenHandler) {
      openBtn.removeEventListener('click', this.settingsOpenHandler);
    }
    this.settingsToggleHandler = null;
    this.settingsOpenHandler = null;

    this.doc.getElementById(SETTINGS_DRAWER_ID)?.remove();
    this.mounted = false;
  }
}
