// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BoundAssetState,
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  StagingDiffItem,
} from '@/types';
import { deepClone, DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import {
  composePreviewScene,
  composeVirtualPreviewAsset,
  formatPreviewDiagnosticsForChat,
  isFrontendHtmlBlock,
} from '@/domain/previewSceneComposer';
import {
  buildSandboxSrcdoc,
  escapeJsonForInlineScript,
  SANDBOX_BRIDGE_PROTOCOL,
  SANDBOX_IFRAME_POLICY,
  SandboxBridgeController,
} from '@/domain/sandboxRuntimeProvider';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import type { WorkbenchStorageProvider } from '@/services/storage/types';
import { createWorkbenchStore } from '@/state/workbenchStore';
import SandboxPreviewPane from '@/ui/components/SandboxPreviewPane.vue';

function createMemoryStorage(): WorkbenchStorageProvider {
  const files = new Map<string, string>();
  return {
    mode: 'server_files',
    async loadJson<T>(fileName: string): Promise<T | null> {
      const raw = files.get(fileName);
      return raw ? (JSON.parse(raw) as T) : null;
    },
    async saveJson<T>(fileName: string, data: T): Promise<void> {
      files.set(fileName, JSON.stringify(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return Array.from(files.keys());
    },
  };
}

async function flushUi(rounds = 5): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await nextTick();
    await new Promise((r) => setTimeout(r, 10));
  }
}

function makeAliceCard(): RawCharacterCard {
  return {
    avatar: 'Alice.png',
    name: 'Alice',
    description: 'Alice runs an apothecary.',
    first_mes: 'Hello traveler!\n<StatusPlaceHolderImpl/>',
    data: {
      name: 'Alice',
      description: 'Alice runs an apothecary.',
      first_mes: 'Hello traveler!\n<StatusPlaceHolderImpl/>',
      alternate_greetings: [],
      extensions: {
        world: 'Alice_WB',
        regex_scripts: [
          {
            id: 'rx_status',
            scriptName: '[界面] 状态栏',
            findRegex: '/<StatusPlaceHolderImpl\\/>/g',
            replaceString: '<div class="status-box">好感: {{get_message_variable::stat_data.好感度}}</div>',
            trimStrings: [],
            placement: [2],
            disabled: false,
            markdownOnly: true,
            promptOnly: false,
            runOnEdit: false,
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
          },
        ],
        tavern_helper: {
          scripts: [
            {
              type: 'script',
              id: 'sc_schema',
              name: '变量结构',
              enabled: true,
              content: [
                'export const Schema = z.object({',
                '  好感度: z.coerce.number().min(0).max(100).default(40).describe("关系值"),',
                '  地点: z.string().default("工坊"),',
                '});',
                '$(() => { registerMvuSchema(Schema); });',
              ].join('\n'),
            },
          ],
          variables: {},
        },
      },
    },
  };
}

describe('Phase 3 Isolated Sandbox Preview, Overlay Composition & Bridge Security', () => {
  let mountEl: HTMLElement;

  beforeEach(() => {
    mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
  });

  afterEach(() => {
    mountEl.remove();
    vi.restoreAllMocks();
  });

  it('strictly escapes </script> in inline JSON and builds allow-scripts-only srcdoc', () => {
    const escaped = escapeJsonForInlineScript({ xss: '</script><script>alert(1)</script>' });
    expect(escaped).not.toContain('</script>');
    expect(escaped).toContain('\\u003c/script\\u003e');

    expect(SANDBOX_IFRAME_POLICY).toBe('allow-scripts');

    const srcdoc = buildSandboxSrcdoc({
      segments: [
        {
          kind: 'frontend_block',
          index: 0,
          html: '<!DOCTYPE html><html><body><div id="hud">OK</div></body></html>',
        },
      ],
      initialVariables: { title: '</script><img src=x>' },
      sessionToken: 'tok_test_123',
      allowExternalCdn: false,
    });
    expect(srcdoc).toContain('\\u003c/script\\u003e');
    expect(srcdoc).not.toContain('testingcf.jsdelivr.net/npm/jquery');
    expect(srcdoc).toContain('getAllVariables');
    expect(srcdoc).toContain('window.Mvu');
  });

  it('composes dual-mode inline macro HTML and ```html frontend blocks, overlays staged Diff without disk writes, and previews worldbook EJS', () => {
    const baseAsset: BoundAssetState = {
      avatar: 'Alice.png',
      primaryWorldbookName: 'Alice_WB',
      primaryWorldbookStatus: 'loaded',
      cardFingerprint: 'fp_c',
      worldbookFingerprint: 'fp_w',
      loadedAt: 1000,
      externalModified: false,
      card: makeAliceCard(),
      worldbook: {
        entries: {
          '0': {
            uid: 0,
            key: [],
            keysecondary: [],
            comment: 'EJS Dynamic Entry',
            content: "<%_ if (getvar('stat_data.好感度') >= 50) { _%>亲密阶段<%_ } else { _%>普通阶段<%_ } _%>",
            constant: true,
            selective: false,
            selectiveLogic: 0,
            order: 100,
            position: 4,
            disable: false,
            excludeRecursion: false,
            preventRecursion: false,
            delayUntilRecursion: 0,
            depth: 1,
            role: 0,
            scanDepth: null,
          },
        },
      },
    };

    const now = Date.now();
    // Staged Diff updates regex into a TavernHelper ```html frontend block AND raises default 好感度 to 75
    const stagedDiff: StagingDiffItem[] = [
      {
        id: 'diff_rx_frontend',
        targetAvatar: 'Alice.png',
        op: {
          kind: 'regex_update',
          id: 'rx_status',
          patch: {
            replaceString:
              '```html\n<!DOCTYPE html><html><head><style>body{color:#fff}</style></head><body><div id="panel">Frontend Panel</div></body></html>\n```',
          },
          expectedBefore: {},
        },
        summary: '升级为前端界面状态栏',
        selected: true,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'diff_schema_default',
        targetAvatar: 'Alice.png',
        op: {
          kind: 'card_script_update',
          id: 'sc_schema',
          patch: {},
          contentEdit: { mode: 'anchor', find: '.default(40)', replace: '.default(75)' },
          expectedBefore: {},
        },
        summary: '提高默认好感度至 75',
        selected: true,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
    ];

    // 1. Inline mode without staged diff
    const baseVirtual = composeVirtualPreviewAsset(baseAsset, {
      overlayStagedDiff: false,
      stagedDiffItems: stagedDiff,
    });
    const inlineScene = composePreviewScene({
      virtualAsset: baseVirtual.virtualAsset,
      mvuState: baseVirtual.mvuState,
      sampleMessage: '测试正文\n<StatusPlaceHolderImpl/>',
      mockStatData: { 好感度: 40, 地点: '工坊' },
      worldbookPreviewUid: 0,
    });
    expect(inlineScene.mode).toBe('inline');
    expect(inlineScene.processedText).toContain('好感: 40');
    expect(inlineScene.ejsEntryOutput).toBe('普通阶段');

    // 2. Staged Diff overlay (zero mutation on baseAsset!) -> frontend block mode + Schema default 75
    const overlaid = composeVirtualPreviewAsset(baseAsset, {
      overlayStagedDiff: true,
      stagedDiffItems: stagedDiff,
    });
    expect(overlaid.overlaidDiffCount).toBe(2);
    // Original asset untouched
    expect(baseAsset.card.data!.extensions!.regex_scripts![0].replaceString).toContain('status-box');

    const frontendScene = composePreviewScene({
      virtualAsset: overlaid.virtualAsset,
      mvuState: overlaid.mvuState,
      sampleMessage: '测试正文\n<StatusPlaceHolderImpl/>',
      mockStatData: { 好感度: 75, 地点: '工坊' },
      worldbookPreviewUid: 0,
    });
    expect(frontendScene.mode).toBe('mixed');
    expect(frontendScene.segments.some((s) => s.kind === 'frontend_block')).toBe(true);
    expect(frontendScene.ejsEntryOutput).toBe('亲密阶段');
    expect(isFrontendHtmlBlock('<!DOCTYPE html><html><body>Hi</body></html>')).toBe(true);
    expect(isFrontendHtmlBlock('<div>plain snippet</div>')).toBe(false);
  });

  it('validates event.source + session token in SandboxBridgeController, syncs reverse vars:update, and disposes cleanly', () => {
    const fakeIframeWin = { postMessage: vi.fn() } as unknown as Window;
    const otherWin = {} as unknown as Window;
    const onVarsUpdate = vi.fn();
    const onRuntimeError = vi.fn();
    const onUndefinedVarRead = vi.fn();
    const onExt = vi.fn();

    const controller = new SandboxBridgeController(() => fakeIframeWin, 'secret_tok', {
      onVarsUpdate,
      onRuntimeError,
      onUndefinedVarRead,
    });
    controller.registerExtensionHandler('ext:slash', onExt);

    // Reject wrong event.source
    expect(
      controller.handleWindowMessage({
        source: otherWin,
        data: {
          protocol: SANDBOX_BRIDGE_PROTOCOL,
          token: 'secret_tok',
          namespace: 'vars',
          action: 'vars:update',
          payload: { stat_data: { 好感度: 99 } },
        },
      } as unknown as MessageEvent),
    ).toBe(false);
    expect(onVarsUpdate).not.toHaveBeenCalled();

    // Reject wrong token
    expect(
      controller.handleWindowMessage({
        source: fakeIframeWin,
        data: {
          protocol: SANDBOX_BRIDGE_PROTOCOL,
          token: 'wrong_tok',
          namespace: 'vars',
          action: 'vars:update',
          payload: { stat_data: { 好感度: 99 } },
        },
      } as unknown as MessageEvent),
    ).toBe(false);

    // Accept valid vars:update, diag:error, diag:undefined_var, and extension action
    expect(
      controller.handleWindowMessage({
        source: fakeIframeWin,
        data: {
          protocol: SANDBOX_BRIDGE_PROTOCOL,
          token: 'secret_tok',
          namespace: 'vars',
          action: 'vars:update',
          payload: { stat_data: { 好感度: 88 } },
        },
      } as unknown as MessageEvent),
    ).toBe(true);
    expect(onVarsUpdate).toHaveBeenCalledWith({ 好感度: 88 });

    controller.handleWindowMessage({
      source: fakeIframeWin,
      data: {
        protocol: SANDBOX_BRIDGE_PROTOCOL,
        token: 'secret_tok',
        namespace: 'diagnostics',
        action: 'diag:error',
        payload: { message: 'TypeError: cannot read property foo' },
      },
    } as unknown as MessageEvent);
    expect(onRuntimeError).toHaveBeenCalledWith('TypeError: cannot read property foo');

    controller.handleWindowMessage({
      source: fakeIframeWin,
      data: {
        protocol: SANDBOX_BRIDGE_PROTOCOL,
        token: 'secret_tok',
        namespace: 'diagnostics',
        action: 'diag:undefined_var',
        payload: { path: 'stat_data.缺失字段' },
      },
    } as unknown as MessageEvent);
    expect(onUndefinedVarRead).toHaveBeenCalledWith('stat_data.缺失字段');

    controller.handleWindowMessage({
      source: fakeIframeWin,
      data: {
        protocol: SANDBOX_BRIDGE_PROTOCOL,
        token: 'secret_tok',
        namespace: 'extensions',
        action: 'ext:slash',
        payload: { cmd: '/echo hi' },
      },
    } as unknown as MessageEvent);
    expect(onExt).toHaveBeenCalledWith({ cmd: '/echo hi' });

    // Dispose blocks subsequent messages
    controller.dispose();
    expect(
      controller.handleWindowMessage({
        source: fakeIframeWin,
        data: {
          protocol: SANDBOX_BRIDGE_PROTOCOL,
          token: 'secret_tok',
          namespace: 'vars',
          action: 'vars:update',
          payload: { stat_data: { 好感度: 1 } },
        },
      } as unknown as MessageEvent),
    ).toBe(false);
    expect(onVarsUpdate).toHaveBeenCalledTimes(1);
  });

  it('mounts SandboxPreviewPane with strict sandbox="allow-scripts", custom WxH px viewport, reverse variable sync + Zod validation, and one-click AI diagnostic feedback', async () => {
    const diskCards = new Map<string, RawCharacterCard>([['Alice.png', makeAliceCard()]]);
    const diskWbs = new Map<string, RawWorldbookData>([['Alice_WB', { entries: {} }]]);
    const writeCalls: string[] = [];

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      getWorldInfoNames: () => ['Alice_WB'],
      updateWorldInfoList: vi.fn(async () => undefined),
      saveWorldInfo: vi.fn(async () => {
        writeCalls.push('saveWorldInfo');
      }),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.includes('/api/characters/get')) {
        return new Response(JSON.stringify(deepClone(diskCards.get(String(body.avatar_url))!)), { status: 200 });
      }
      if (url.includes('/api/worldinfo/get')) {
        return new Response(JSON.stringify(deepClone(diskWbs.get(String(body.name))!)), { status: 200 });
      }
      if (url.includes('/api/settings/get')) {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      writeCalls.push(url);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const store = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: new HostAssetBridge({ getContext: () => context, fetchImpl }),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png');

    // Stage a pending regex diff without applying it to disk
    const now = Date.now();
    store.stageDiffItems([
      {
        id: 'diff_preview_1',
        targetAvatar: 'Alice.png',
        op: {
          kind: 'regex_update',
          id: 'rx_status',
          patch: { replaceString: '<div class="preview-v2">新版状态栏 好感={{get_message_variable::stat_data.好感度}}</div>' },
          expectedBefore: {},
        },
        summary: '预览新版状态栏',
        selected: true,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const emittedFeedback: string[] = [];
    const app = createApp(SandboxPreviewPane, {
      store,
      onInsertToChat: (text: string) => emittedFeedback.push(text),
    });
    app.mount(mountEl);
    await flushUi();

    // 1. Strict sandbox="allow-scripts" invariant (NO allow-same-origin!)
    const iframe = mountEl.querySelector('iframe.st-cw-sandbox-iframe') as HTMLIFrameElement | null;
    expect(iframe).not.toBeNull();
    expect(iframe!.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe!.getAttribute('sandbox')).not.toContain('allow-same-origin');

    // 2. Staged diff overlaid in srcdoc with ZERO disk writes
    const srcdoc = iframe!.getAttribute('srcdoc') ?? '';
    expect(srcdoc).toContain('新版状态栏 好感=40');
    expect(writeCalls).toHaveLength(0);

    // 3. Custom W x H px viewport input updates frame dimensions
    const widthInput = mountEl.querySelector('input[aria-label="自定义视口宽度"]') as HTMLInputElement;
    const heightInput = mountEl.querySelector('input[aria-label="自定义视口高度"]') as HTMLInputElement;
    widthInput.value = '480';
    widthInput.dispatchEvent(new Event('input'));
    heightInput.value = '720';
    heightInput.dispatchEvent(new Event('input'));
    await flushUi();

    const frame = mountEl.querySelector('.st-cw-viewport-frame') as HTMLElement;
    expect(frame.style.width).toBe('480px');
    expect(frame.style.height).toBe('720px');

    // 4. One-click diagnostic feedback assembly
    const feedbackPrompt = formatPreviewDiagnosticsForChat({
      viewportLabel: '自定义尺寸',
      viewportWidth: 480,
      viewportHeight: 720,
      overlaidDiffCount: 1,
      overlaidDraftCount: 0,
      diagnostics: [],
      runtimeErrors: ['ReferenceError: foo is not defined'],
      undefinedPaths: ['stat_data.不存在路径'],
      userNote: '请放大字体',
    });
    expect(feedbackPrompt).toContain('480px × 720px');
    expect(feedbackPrompt).toContain('ReferenceError: foo is not defined');
    expect(feedbackPrompt).toContain('stat_data.不存在路径');
    expect(feedbackPrompt).toContain('请放大字体');

    const insertBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('填入对话微调'),
    );
    expect(insertBtn).toBeTruthy();
    insertBtn!.click();
    await flushUi();
    expect(emittedFeedback).toHaveLength(1);
    expect(emittedFeedback[0]).toContain('480px × 720px');

    app.unmount();
    await store.dispose();
  });

  it('exposes initial Mock variables on frame 1 via both Mvu.getMvuData().stat_data and getVariables().stat_data without waiting for a second postMessage', () => {
    const runFirstFrameSrcdoc = (initialVariables: Record<string, unknown>) => {
      const srcdoc = buildSandboxSrcdoc({
        segments: [
          {
            kind: 'frontend_block',
            index: 0,
            html: [
              '<!DOCTYPE html><html><head></head><body>',
              '<div id="val"></div>',
              '<script>',
              'window.__firstFrameRead = {',
              '  fromMvu: window.Mvu.getMvuData().stat_data.好感度,',
              '  fromGetVars: window.getVariables().stat_data.好感度,',
              '  fromDisplay: window.getAllVariables().display_data.好感度,',
              '};',
              '</script>',
              '</body></html>',
            ].join('\n'),
          },
        ],
        initialVariables,
        sessionToken: 'tok_frame1_test',
        allowExternalCdn: false,
      });

      const doc = new DOMParser().parseFromString(srcdoc, 'text/html');
      const scripts = Array.from(doc.querySelectorAll('script')).map((s) => s.textContent ?? '');
      expect(scripts.length).toBeGreaterThanOrEqual(2);

      const sandboxWin: Record<string, unknown> = {
        parent: { postMessage: vi.fn() },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        document: doc,
      };
      sandboxWin.window = sandboxWin;
      sandboxWin.self = sandboxWin;

      // Execute injected runtime stub followed synchronously by inline frontend script (no postMessage!)
      for (const code of scripts) {
        const fn = new Function('window', 'document', 'self', code);
        fn(sandboxWin, doc, sandboxWin);
      }

      return sandboxWin.__firstFrameRead as {
        fromMvu: unknown;
        fromGetVars: unknown;
        fromDisplay: unknown;
      };
    };

    // Case 1: Wrapped `{ stat_data: { 好感度: 40 } }` (how SandboxPreviewPane calls buildSandboxSrcdoc)
    const wrappedRes = runFirstFrameSrcdoc({ stat_data: { 好感度: 40 } });
    expect(wrappedRes.fromMvu).toBe(40);
    expect(wrappedRes.fromGetVars).toBe(40);
    expect(wrappedRes.fromDisplay).toBe(40);

    // Case 2: Bare `{ 好感度: 40 }` normalized defensively inside runtime stub on frame 1
    const bareRes = runFirstFrameSrcdoc({ 好感度: 40 });
    expect(bareRes.fromMvu).toBe(40);
    expect(bareRes.fromGetVars).toBe(40);
    expect(bareRes.fromDisplay).toBe(40);
  });

  it('injects strict offline CSP at the top of <head> when allowExternalCdn is false and opens https: when true in both frontend and inline/mixed modes', () => {
    const frontendSegments = [
      {
        kind: 'frontend_block' as const,
        index: 0,
        html: '<!DOCTYPE html><html><head><title>HUD</title><link rel="stylesheet" href="https://example.invalid/a.css"></head><body><div>OK</div></body></html>',
      },
    ];
    const mixedSegments = [
      { kind: 'inline_html' as const, html: '<p>正文</p>' },
      {
        kind: 'frontend_block' as const,
        index: 0,
        html: '<!DOCTYPE html><html><body><img src="https://example.invalid/pic.png" /></body></html>',
      },
    ];

    for (const segments of [frontendSegments, mixedSegments]) {
      const offlineDoc = buildSandboxSrcdoc({
        segments,
        initialVariables: { stat_data: { 好感度: 40 } },
        sessionToken: 'tok_csp_off',
        allowExternalCdn: false,
      });

      const headMatchOff = offlineDoc.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
      expect(headMatchOff).not.toBeNull();
      const headInnerOff = headMatchOff![1].trimStart();
      // CSP meta MUST be the very first element inside <head>
      expect(headInnerOff.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
      const cspMetaOff = headInnerOff.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i);
      expect(cspMetaOff).not.toBeNull();
      expect(cspMetaOff![1]).toContain("default-src 'none'");
      expect(cspMetaOff![1]).toContain("connect-src 'none'");
      expect(cspMetaOff![1]).toContain("frame-src 'none'");
      expect(cspMetaOff![1]).toContain("form-action 'none'");
      expect(cspMetaOff![1]).not.toContain('https:');

      const cdnDoc = buildSandboxSrcdoc({
        segments,
        initialVariables: { stat_data: { 好感度: 40 } },
        sessionToken: 'tok_csp_on',
        allowExternalCdn: true,
        cdnHost: 'testingcf.jsdelivr.net',
      });
      const headMatchOn = cdnDoc.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
      expect(headMatchOn).not.toBeNull();
      const headInnerOn = headMatchOn![1].trimStart();
      expect(headInnerOn.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
      const cspMetaOn = headInnerOn.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i);
      expect(cspMetaOn).not.toBeNull();
      expect(cspMetaOn![1]).toContain('https:');
      expect(cspMetaOn![1]).toContain("frame-src 'none'");
      expect(cspMetaOn![1]).toContain("form-action 'none'");
    }
  });

  it('blocks stale WB_A pending Diff and unsaved WB_A worldbook drafts from overlaying onto rebound WB_B in composeVirtualPreviewAsset', () => {
    const wbBCard = makeAliceCard();
    wbBCard.data!.extensions!.world = 'WB_B';
    const wbBAsset: BoundAssetState = {
      avatar: 'Alice.png',
      primaryWorldbookName: 'WB_B',
      primaryWorldbookStatus: 'loaded',
      cardFingerprint: 'fp_c',
      worldbookFingerprint: 'fp_wb_b',
      loadedAt: 2000,
      externalModified: false,
      card: wbBCard,
      worldbook: {
        entries: {
          '0': {
            uid: 0,
            key: ['wb_b'],
            keysecondary: [],
            comment: 'WB_B Original Entry',
            content: 'WB_B clean content',
            constant: true,
            selective: false,
            selectiveLogic: 0,
            order: 100,
            position: 0,
            disable: false,
            excludeRecursion: false,
            preventRecursion: false,
            delayUntilRecursion: 0,
            depth: 4,
            role: 0,
            scanDepth: null,
          },
        },
      },
    };

    const now = Date.now();
    const staleWbADiff: StagingDiffItem = {
      id: 'diff_stale_wb_a',
      targetAvatar: 'Alice.png',
      op: {
        kind: 'worldbook_add',
        worldbookName: 'WB_A',
        fields: {
          comment: 'Leaked WB_A Diff Entry',
          content: 'Should never appear in WB_B',
        },
      },
      summary: '向 WB_A 新增条目',
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    const baseDraftForm = {
      comment: 'Leaked WB_A Draft Entry',
      content: 'Unsaved WB_A content',
      constant: true,
      disable: false,
      keyText: '',
      keysecondaryText: '',
      selective: false,
      selectiveLogic: 0,
      position: 0,
      depth: 4,
      role: 0,
      order: 100,
      scanDepthText: '',
      excludeRecursion: false,
      preventRecursion: false,
      delayUntilRecursionText: '0',
      stickyText: '',
      cooldownText: '',
      delayText: '',
    };

    // Case 1: Stale WB_A pending Diff + unsaved `'new'` WB_A draft
    const resNewDraft = composeVirtualPreviewAsset(wbBAsset, {
      overlayStagedDiff: true,
      stagedDiffItems: [staleWbADiff],
      overlayUnsavedDraft: true,
      unsavedDraft: {
        wbOwnerName: 'WB_A',
        editingWbUid: 'new',
        wbDraftForm: baseDraftForm,
      },
    });

    const entries1 = Object.values(resNewDraft.virtualAsset.worldbook!.entries);
    expect(entries1).toHaveLength(1);
    expect(entries1[0].comment).toBe('WB_B Original Entry');
    expect(entries1[0].content).toBe('WB_B clean content');
    expect(resNewDraft.overlaidDiffCount).toBe(0);
    expect(resNewDraft.overlaidDraftCount).toBe(0);
    expect(resNewDraft.overlayWarnings.some((w) => w.includes('WB_A') && w.includes('WB_B'))).toBe(true);
    expect(resNewDraft.overlayWarnings.length).toBeGreaterThanOrEqual(2);

    // Case 2: Unsaved numeric uid=0 edit draft belonging to WB_A must not overwrite WB_B uid=0
    const resEditDraft = composeVirtualPreviewAsset(wbBAsset, {
      overlayStagedDiff: false,
      overlayUnsavedDraft: true,
      unsavedDraft: {
        wbOwnerName: 'WB_A',
        editingWbUid: 0,
        wbBaselineEntry: deepClone(wbBAsset.worldbook!.entries['0']),
        wbInitialForm: { ...baseDraftForm, comment: 'WB_A Old Title', content: 'WB_A Old Body' },
        wbDraftForm: { ...baseDraftForm, comment: 'WB_A Edited Title', content: 'WB_A Edited Body' },
      },
    });

    const entries2 = Object.values(resEditDraft.virtualAsset.worldbook!.entries);
    expect(entries2).toHaveLength(1);
    expect(entries2[0].comment).toBe('WB_B Original Entry');
    expect(entries2[0].content).toBe('WB_B clean content');
    expect(resEditDraft.overlaidDraftCount).toBe(0);
    expect(resEditDraft.overlayWarnings.some((w) => w.includes('WB_A') && w.includes('WB_B'))).toBe(true);
  });

  it('guarantees byte-0 workbench-owned <head> and CSP ahead of spoofed <!-- <head> --> comments, leading external tags, and <script> "<head>" literals', () => {
    const attackCases = [
      {
        label: 'spoofed comment head + leading external img',
        html: '<!-- <head> --><img src="https://example.invalid/x.png"><html><head></head><body>Hi</body></html>',
        firstTemplateTag: '<img src="https://example.invalid/x.png">',
      },
      {
        label: 'leading external script before html',
        html: '<script src="https://example.invalid/x.js"></script><html><head></head><body>Hi</body></html>',
        firstTemplateTag: '<script src="https://example.invalid/x.js">',
      },
    ];

    for (const tc of attackCases) {
      const srcdoc = buildSandboxSrcdoc({
        segments: [{ kind: 'frontend_block', index: 0, html: tc.html }],
        initialVariables: { stat_data: { 好感度: 40 } },
        sessionToken: 'tok_byte0_csp',
        allowExternalCdn: false,
      });

      // Must start at byte 0 with workbench-owned <!DOCTYPE html>\n<html>\n<head>\n<meta http-equiv="Content-Security-Policy"
      expect(
        srcdoc.startsWith('<!DOCTYPE html>\n<html>\n<head>\n<meta http-equiv="Content-Security-Policy"'),
      ).toBe(true);

      const cspIdx = srcdoc.indexOf('<meta http-equiv="Content-Security-Policy"');
      const templateTagIdx = srcdoc.indexOf(tc.firstTemplateTag);
      expect(cspIdx).toBeGreaterThan(0);
      expect(templateTagIdx).toBeGreaterThan(cspIdx);

      // Parse via DOMParser: CSP meta MUST be inside real <head> (first child), NOT inside a comment
      const doc = new DOMParser().parseFromString(srcdoc, 'text/html');
      const headCsp = doc.head.querySelector('meta[http-equiv="Content-Security-Policy"]');
      expect(headCsp).not.toBeNull();
      expect(doc.head.firstElementChild).toBe(headCsp);
      const policy = headCsp!.getAttribute('content') ?? '';
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("connect-src 'none'");
      expect(policy).not.toContain('https:');
    }

    // Preserve `"<head>"` string literals inside <script> AND preserve safe <html> attrs while dropping unsafe handlers
    const scriptLiteralHtml =
      '<!DOCTYPE html><html lang="zh-CN" class="hud" onclick="evil()"><body><script>const marker = "<head>"; window.__m = marker;</script></body></html>';
    const literalDoc = buildSandboxSrcdoc({
      segments: [{ kind: 'frontend_block', index: 0, html: scriptLiteralHtml }],
      initialVariables: { stat_data: { 好感度: 40 } },
      sessionToken: 'tok_script_literal',
      allowExternalCdn: false,
    });
    expect(
      literalDoc.startsWith(
        '<!DOCTYPE html>\n<html lang="zh-CN" class="hud">\n<head>\n<meta http-equiv="Content-Security-Policy"',
      ),
    ).toBe(true);
    expect(literalDoc).not.toContain('onclick="evil()"');
    expect(literalDoc).toContain('const marker = "<head>"; window.__m = marker;');

    // Mixed mode must likewise avoid global regexes that corrupt `"<head>"` inside <script>
    const mixedDoc = buildSandboxSrcdoc({
      segments: [
        { kind: 'inline_html', html: '<p>正文段落</p>' },
        { kind: 'frontend_block', index: 0, html: scriptLiteralHtml },
      ],
      initialVariables: { stat_data: { 好感度: 40 } },
      sessionToken: 'tok_mixed_literal',
      allowExternalCdn: false,
    });
    expect(mixedDoc).toContain('const marker = "<head>"; window.__m = marker;');
  });
});
