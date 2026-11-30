// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SillyTavernContext, SillyTavernEventSource } from '@/types';
import {
  HostLauncher,
  SETTINGS_DRAWER_ID,
  SETTINGS_ENABLE_CHECKBOX_ID,
  SETTINGS_OPEN_BUTTON_ID,
  WAND_BUTTON_ID,
  WAND_CONTAINER_ID,
} from '@/services/hostLauncher';

describe('HostLauncher (#extensionsMenu & #extensions_settings2 zero-footprint lifecycle)', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div id="extensionsMenuButton" style="display: none;"></div>
      <div id="extensionsMenu" style="display: none;"></div>
      <div id="extensions_settings2"></div>
    `;
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('mounts wand launcher inside #extensionsMenu, unhides #extensionsMenuButton, and handles enable/disable teardown', () => {
    const saveSettingsDebounced = vi.fn();
    const onOpenRequested = vi.fn();
    const onDisableRequested = vi.fn();

    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const eventSource: SillyTavernEventSource = {
      on(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeListener(ev, fn) {
        listeners.get(ev)?.delete(fn);
      },
    };

    const mockContext: SillyTavernContext = {
      eventSource,
      eventTypes: { APP_READY: 'app_ready' },
      extensionSettings: {},
      saveSettingsDebounced,
    };

    const launcher = new HostLauncher(
      { onOpenRequested, onDisableRequested },
      { doc: document, getContext: () => mockContext, version: '0.1.0' },
    );

    launcher.init();

    // Wand launcher exists with required SillyTavern classes and role/tabIndex
    const container = document.getElementById(WAND_CONTAINER_ID);
    const button = document.getElementById(WAND_BUTTON_ID);
    expect(container).not.toBeNull();
    expect(container!.classList.contains('extension_container')).toBe(true);
    expect(button).not.toBeNull();
    expect(button!.getAttribute('role')).toBe('button');
    expect(button!.tabIndex).toBe(0);
    expect(button!.querySelector('.fa-solid.fa-compass-drafting.extensionsMenuExtensionButton')).not.toBeNull();
    expect(button!.textContent).toContain('写卡工作台');

    // Magic-wand host button made visible (`display: flex`)
    const wandBtn = document.getElementById('extensionsMenuButton')!;
    expect(wandBtn.style.display).toBe('flex');

    // Clicking wand launcher invokes onOpenRequested
    button!.click();
    expect(onOpenRequested).toHaveBeenCalledTimes(1);

    // Settings drawer mounted in #extensions_settings2
    expect(document.getElementById(SETTINGS_DRAWER_ID)).not.toBeNull();
    const checkbox = document.getElementById(SETTINGS_ENABLE_CHECKBOX_ID) as HTMLInputElement;
    const settingsOpenBtn = document.getElementById(SETTINGS_OPEN_BUTTON_ID) as HTMLButtonElement;
    expect(checkbox.checked).toBe(true);
    expect(settingsOpenBtn.disabled).toBe(false);

    // Uncheck "启用写卡工作台": removes wand launcher, disables button, triggers onDisableRequested
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));

    expect(document.getElementById(WAND_CONTAINER_ID)).toBeNull();
    expect(settingsOpenBtn.disabled).toBe(true);
    expect(onDisableRequested).toHaveBeenCalledTimes(1);
    expect(mockContext.extensionSettings!.st_card_workbench?.enabled).toBe(false);
    expect(saveSettingsDebounced).toHaveBeenCalled();

    // Re-check restores wand launcher cleanly
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    expect(document.getElementById(WAND_CONTAINER_ID)).not.toBeNull();
    expect(settingsOpenBtn.disabled).toBe(false);

    // Zero stray APP_READY listeners after mount
    expect(listeners.get('app_ready')?.size ?? 0).toBe(0);

    launcher.dispose();
    expect(document.getElementById(WAND_CONTAINER_ID)).toBeNull();
    expect(document.getElementById(SETTINGS_DRAWER_ID)).toBeNull();
  });

  it('does not inject wand launcher when persisted setting has enabled=false', () => {
    const mockContext: SillyTavernContext = {
      extensionSettings: {
        st_card_workbench: { enabled: false },
      },
      saveSettingsDebounced: vi.fn(),
    };

    const launcher = new HostLauncher(
      { onOpenRequested: vi.fn(), onDisableRequested: vi.fn() },
      { doc: document, getContext: () => mockContext },
    );

    launcher.init();

    expect(document.getElementById(WAND_CONTAINER_ID)).toBeNull();
    const checkbox = document.getElementById(SETTINGS_ENABLE_CHECKBOX_ID) as HTMLInputElement;
    const openBtn = document.getElementById(SETTINGS_OPEN_BUTTON_ID) as HTMLButtonElement;
    expect(checkbox.checked).toBe(false);
    expect(openBtn.disabled).toBe(true);

    launcher.dispose();
  });

  it('waits for APP_READY when DOM mounts later and removes listener immediately upon mounting', () => {
    document.body.innerHTML = '';

    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const eventSource: SillyTavernEventSource = {
      on(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeListener(ev, fn) {
        listeners.get(ev)?.delete(fn);
      },
    };

    const mockContext: SillyTavernContext = {
      eventSource,
      event_types: { APP_READY: 'app_ready' },
      extensionSettings: {},
      saveSettingsDebounced: vi.fn(),
    };

    const launcher = new HostLauncher(
      { onOpenRequested: vi.fn(), onDisableRequested: vi.fn() },
      { doc: document, getContext: () => mockContext, fallbackIntervalMs: 5000 },
    );

    launcher.init();
    expect(listeners.get('app_ready')?.size).toBe(1);

    // Simulate SillyTavern rendering DOM and emitting APP_READY
    document.body.innerHTML = `
      <div id="extensionsMenuButton" style="display: none;"></div>
      <div id="extensionsMenu"></div>
      <div id="extensions_settings2"></div>
    `;
    for (const fn of Array.from(listeners.get('app_ready') ?? [])) {
      fn();
    }

    expect(document.getElementById(WAND_CONTAINER_ID)).not.toBeNull();
    expect(document.getElementById(SETTINGS_DRAWER_ID)).not.toBeNull();
    expect(listeners.get('app_ready')?.size ?? 0).toBe(0);

    launcher.dispose();
  });
});
