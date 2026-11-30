/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}

import type { SillyTavernGlobal, TavernHelperGlobal, ToastrGlobal } from './types/host';

declare global {
  const __CW_VERSION__: string;

  interface Window {
    SillyTavern?: SillyTavernGlobal;
    TavernHelper?: TavernHelperGlobal;
    toastr?: ToastrGlobal;
    $?: (selector: string | Element) => unknown;
  }
}

export {};
