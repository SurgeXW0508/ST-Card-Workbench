// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ChatCompletionContentPart,
  ChatCompletionPayload,
  EphemeralTurnImage,
  PresetSnapshot,
  RawWorldbookData,
  RolePrompt,
  SillyTavernContext,
} from '@/types';
import {
  estimateImageTokens,
  IMAGE_ONLY_PLACEHOLDER_TEXT,
  ingestImageFiles,
  ingestSingleImageFile,
  MAX_ENCODED_IMAGE_BYTES,
  MAX_RAW_IMAGE_BYTES,
  parseImageDimensionsFromHeader,
  type ImageTranscodeAdapter,
} from '@/domain/imageIngest';
import {
  BUILTIN_IMAGE_PROMPT_PROFILE_ID,
  BUILTIN_WORLDBOOK_PROFILE_ID,
} from '@/domain/taskProfiles';
import { AssetTransferService } from '@/services/assetTransferService';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import {
  CHAT_COMPLETION_PROMPT_READY_EVENT,
  createHostHookBridge,
} from '@/services/hostHookBridge';
import { HostPresetSync } from '@/services/hostPresetSync';
import type { WorkbenchStorageProvider } from '@/services/storage';
import { TurnImageCache } from '@/services/turnImageCache';
import { createWorkbenchStore } from '@/state/workbenchStore';
import MessageItem from '@/ui/components/MessageItem.vue';
import PromptPreviewDrawer from '@/ui/components/PromptPreviewDrawer.vue';

function createMemoryStorage(): WorkbenchStorageProvider & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    mode: 'indexeddb',
    files,
    async loadJson<T>(fileName: string): Promise<T | null> {
      const raw = files.get(fileName);
      return raw === undefined ? null : (JSON.parse(raw) as T);
    },
    async saveJson(fileName: string, data: unknown): Promise<void> {
      files.set(fileName, JSON.stringify(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return [...files.keys()];
    },
  };
}

function makeSyntheticPngBytes(width: number, height: number, extraSize = 0): Uint8Array {
  const buf = new Uint8Array(Math.max(33, 33 + extraSize));
  // PNG signature
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length = 13
  buf.set([0x00, 0x00, 0x00, 0x0d], 8);
  // 'IHDR'
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  // Width BE
  buf[16] = (width >>> 24) & 0xff;
  buf[17] = (width >>> 16) & 0xff;
  buf[18] = (width >>> 8) & 0xff;
  buf[19] = width & 0xff;
  // Height BE
  buf[20] = (height >>> 24) & 0xff;
  buf[21] = (height >>> 16) & 0xff;
  buf[22] = (height >>> 8) & 0xff;
  buf[23] = height & 0xff;
  return buf;
}

function makeSyntheticJpegBytes(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // APP0 dummy
    0xff, 0xc0, 0x00, 0x11, 0x08, // SOF0
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9, // EOI
  ]);
}

function makeSyntheticGifBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(14);
  buf.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0); // GIF89a
  buf[6] = width & 0xff;
  buf[7] = (width >> 8) & 0xff;
  buf[8] = height & 0xff;
  buf[9] = (height >> 8) & 0xff;
  return buf;
}

function makeSyntheticWebpVp8xBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  buf.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  buf.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  buf.set([0x56, 0x50, 0x38, 0x58], 12); // VP8X
  const wMinus1 = width - 1;
  const hMinus1 = height - 1;
  buf[24] = wMinus1 & 0xff;
  buf[25] = (wMinus1 >> 8) & 0xff;
  buf[26] = (wMinus1 >> 16) & 0xff;
  buf[27] = hMinus1 & 0xff;
  buf[28] = (hMinus1 >> 8) & 0xff;
  buf[29] = (hMinus1 >> 16) & 0xff;
  return buf;
}

function makeSyntheticImageFile(name: string, bytes: Uint8Array, mime = 'image/png'): File {
  return new File([bytes.slice().buffer as ArrayBuffer], name, { type: mime });
}

const SAMPLE_WEBP_DATA_URL = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

function makeMockTranscoder(
  options: {
    delayMs?: number;
    mimeType?: string;
    dataUrl?: string;
    onCall?: () => void;
  } = {},
): ImageTranscodeAdapter {
  return async ({ targetWidth, targetHeight, signal }) => {
    options.onCall?.();
    if (options.delayMs) {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
          return;
        }
        const timer = setTimeout(resolve, options.delayMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          },
          { once: true },
        );
      });
    }
    if (signal?.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }
    const url = options.dataUrl ?? SAMPLE_WEBP_DATA_URL;
    return {
      dataUrl: url,
      mimeType: options.mimeType ?? 'image/webp',
      width: targetWidth,
      height: targetHeight,
      bytes: 42,
    };
  };
}

function makeEphemeralImage(id: string, name = 'ref.png', width = 1024, height = 768, payloadSize = 200): EphemeralTurnImage {
  const b64Len = Math.ceil((payloadSize * 4) / 3);
  const paddedB64 = 'A'.repeat(b64Len - (b64Len % 4));
  return {
    meta: {
      id,
      fileName: name,
      mimeType: 'image/webp',
      width,
      height,
      bytes: payloadSize,
      estimatedTokens: estimateImageTokens(width, height),
    },
    dataUrl: `data:image/webp;base64,${paddedB64}`,
  };
}

async function flushUi(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await nextTick();
    await new Promise((r) => setTimeout(r, 4));
  }
}

describe('Phase 7C: Single-Turn Ephemeral Multimodal Pipeline, Anchoring & Fail-Closed Hydration', () => {
  const containers: HTMLElement[] = [];

  afterEach(() => {
    while (containers.length > 0) {
      containers.pop()?.remove();
    }
    vi.restoreAllMocks();
  });

  it('validates PNG/JPEG/WebP/GIF headers BEFORE decoding, rejects oversized bombs/bytes, caps count at 4, and immediately aborts in-flight transcodes + revokes ObjectURLs on dispose()', async () => {
    // 1. Header-first binary dimension parsers across all 4 formats
    expect(parseImageDimensionsFromHeader(makeSyntheticPngBytes(1920, 1080))).toEqual({
      format: 'png',
      width: 1920,
      height: 1080,
    });
    expect(parseImageDimensionsFromHeader(makeSyntheticJpegBytes(800, 600))).toEqual({
      format: 'jpeg',
      width: 800,
      height: 600,
    });
    expect(parseImageDimensionsFromHeader(makeSyntheticGifBytes(320, 240))).toEqual({
      format: 'gif',
      width: 320,
      height: 240,
    });
    expect(parseImageDimensionsFromHeader(makeSyntheticWebpVp8xBytes(2048, 1024))).toEqual({
      format: 'webp',
      width: 2048,
      height: 1024,
    });

    // 2. Decompression bomb (9000x9000 = 81MP > 40MP cap) rejected BEFORE transcoder runs!
    const transcodeSpy = vi.fn();
    const bombFile = makeSyntheticImageFile('bomb.png', makeSyntheticPngBytes(9000, 9000));
    await expect(
      ingestSingleImageFile(bombFile, {
        transcodeAdapter: makeMockTranscoder({ onCall: transcodeSpy }),
      }),
    ).rejects.toThrow(/像素总量过大|解码前拦截/);
    expect(transcodeSpy).toHaveBeenCalledTimes(0);

    // 3. Oversized raw byte cap (> 20 MiB) rejected BEFORE reading/decoding!
    const hugeFakeFile = makeSyntheticImageFile('huge.png', makeSyntheticPngBytes(100, 100));
    Object.defineProperty(hugeFakeFile, 'size', { value: MAX_RAW_IMAGE_BYTES + 1 });
    await expect(
      ingestSingleImageFile(hugeFakeFile, {
        transcodeAdapter: makeMockTranscoder({ onCall: transcodeSpy }),
      }),
    ).rejects.toThrow(/原始体积过大/);
    expect(transcodeSpy).toHaveBeenCalledTimes(0);

    // 4. Post-encode format (PNG disallowed to guarantee PNG chunk stripping) & >1.5 MiB byte cap rejected
    const validFile = makeSyntheticImageFile('char.png', makeSyntheticPngBytes(3072, 1536));
    await expect(
      ingestSingleImageFile(validFile, {
        transcodeAdapter: makeMockTranscoder({
          mimeType: 'image/png',
          dataUrl: 'data:image/png;base64,AAAA',
        }),
      }),
    ).rejects.toThrow(/仅允许 WebP 或 JPEG/);

    const hugeB64 = 'A'.repeat(Math.ceil(((MAX_ENCODED_IMAGE_BYTES + 4096) * 4) / 3) + 4);
    const alignedHugeB64 = hugeB64.slice(0, hugeB64.length - (hugeB64.length % 4));
    await expect(
      ingestSingleImageFile(validFile, {
        transcodeAdapter: makeMockTranscoder({
          dataUrl: `data:image/webp;base64,${alignedHugeB64}`,
        }),
      }),
    ).rejects.toThrow(/转码后体积超出单张上限/);

    // 5. Valid 3072x1536 PNG proportionally resized to 1536x768 WebP & capped at max 4 images
    const batchFiles = Array.from({ length: 5 }, (_, i) =>
      makeSyntheticImageFile(`pic_${i}.png`, makeSyntheticPngBytes(3072, 1536)),
    );
    const batchRes = await ingestImageFiles(batchFiles, {
      transcodeAdapter: makeMockTranscoder(),
    });
    expect(batchRes.images).toHaveLength(4);
    expect(batchRes.images[0].meta.width).toBe(1536);
    expect(batchRes.images[0].meta.height).toBe(768);
    expect(batchRes.images[0].meta.mimeType).toBe('image/webp');
    expect(batchRes.errors.some((e) => e.includes('最多附加 4 张'))).toBe(true);

    // 6. Real default Canvas path revokes temporary ObjectURL on AbortSignal cancellation
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const createUrlSpy = vi.fn(() => 'blob:mock-img-url');
    const revokeUrlSpy = vi.fn();
    URL.createObjectURL = createUrlSpy;
    URL.revokeObjectURL = revokeUrlSpy;
    try {
      const abortCtrl = new AbortController();
      const slowFile = makeSyntheticImageFile('slow.png', makeSyntheticPngBytes(800, 600));
      const pendingDefault = ingestSingleImageFile(slowFile, { signal: abortCtrl.signal });
      await new Promise((r) => setTimeout(r, 10));
      abortCtrl.abort();
      await expect(pendingDefault).rejects.toThrow(/已中止/);
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-img-url');
    } finally {
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }

    // 7. Store dispose() immediately aborts in-flight transcode and leaves zero lingering state
    const storage = createMemoryStorage();
    let abortedObserved = false;
    const store = createWorkbenchStore({
      presetSync: new HostPresetSync({ getContext: () => null }),
      storageFactory: () => storage,
      imageTranscodeAdapter: async ({ signal }) => {
        await new Promise<void>((resolve, reject) => {
          signal?.addEventListener('abort', () => {
            abortedObserved = true;
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
          setTimeout(resolve, 5000);
        });
        return { dataUrl: SAMPLE_WEBP_DATA_URL, mimeType: 'image/webp', width: 512, height: 512, bytes: 42 };
      },
    });
    await store.initialize();
    const ingestPromise = store.ingestPendingImages([
      makeSyntheticImageFile('abort_on_dispose.png', makeSyntheticPngBytes(600, 600)),
    ]);
    await new Promise((r) => setTimeout(r, 20));
    await store.dispose();
    await ingestPromise;
    expect(abortedObserved).toBe(true);
    expect(store.pendingImages.value).toHaveLength(0);
  });

  it('enforces TurnImageCache single-turn per thread and global byte cap LRU while protecting generating threads', () => {
    const cache = new TurnImageCache(2500);
    const imgA = makeEphemeralImage('a1', 'a.png', 512, 512, 800);
    const imgB = makeEphemeralImage('b1', 'b.png', 512, 512, 800);
    const imgC = makeEphemeralImage('c1', 'c.png', 512, 512, 800);

    cache.setTurnImages('th_1', 'msg_1', [imgA]);
    cache.setTurnImages('th_2', 'msg_2', [imgB]);
    expect(cache.hasTurnImages('th_1', 'msg_1')).toBe(true);
    expect(cache.hasTurnImages('th_2', 'msg_2')).toBe(true);

    // Protect th_1 (e.g. currently generating) when th_3 pushes cache over global cap -> evicts th_2, keeps th_1 & th_3!
    cache.setTurnImages('th_3', 'msg_3', [imgC], new Set(['th_1']));
    expect(cache.hasTurnImages('th_1', 'msg_1')).toBe(true);
    expect(cache.hasTurnImages('th_2', 'msg_2')).toBe(false);
    expect(cache.hasTurnImages('th_3', 'msg_3')).toBe(true);

    // Replacing th_1 with a newer turn immediately drops msg_1
    cache.setTurnImages('th_1', 'msg_1_next', [makeEphemeralImage('a2', 'a2.png', 256, 256, 300)]);
    expect(cache.hasTurnImages('th_1', 'msg_1')).toBe(false);
    expect(cache.hasTurnImages('th_1', 'msg_1_next')).toBe(true);
  });

  it('handles image-only send, live regen/continue, next-turn drop, accurate single-counted image tokens, and guarantees ZERO Base64 or internal anchors in storage, backups, preview, and DOM', async () => {
    const capturedWirePayloads: Array<{ messages: Array<{ role: string; content: unknown }> }> = [];
    const tokenizedTexts: string[] = [];
    let replyCounter = 0;

    const channel = new ChatCompletionChannel({
      getContext: () =>
        ({
          mainApi: 'openai',
          chatCompletionSettings: {
            openai_max_context: 32000,
            openai_max_tokens: 2048,
            stream_openai: false,
          },
          getChatCompletionModel: () => 'mock-vision-model',
          getTokenCountAsync: async (text: string) => {
            tokenizedTexts.push(text);
            return Math.ceil(text.length / 4);
          },
          ChatCompletionService: {
            presetToGeneratePayload: async (
              _p: unknown,
              _o: unknown,
              overrides?: { messages?: RolePrompt[]; model?: string },
            ) => ({
              messages: (overrides?.messages ?? []) as RolePrompt[],
              model: overrides?.model ?? 'mock-vision-model',
            }),
            sendRequest: async (payload: ChatCompletionPayload) => {
              capturedWirePayloads.push(JSON.parse(JSON.stringify(payload)));
              replyCounter += 1;
              return {
                content:
                  replyCounter === 2
                    ? '半截回复…'
                    : replyCounter === 3
                      ? '续写完成！'
                      : `模型识别回复 #${replyCounter}`,
                reasoning: '',
                finish_reason: replyCounter === 2 ? 'length' : 'stop',
              };
            },
          },
        }) as unknown as SillyTavernContext,
    });

    const storage = createMemoryStorage();
    const store = createWorkbenchStore({
      channel,
      presetSync: new HostPresetSync({ getContext: () => null }),
      storageFactory: () => storage,
      imageTranscodeAdapter: makeMockTranscoder(),
    });
    await store.initialize();
    await store.createThread(undefined, { profileId: BUILTIN_IMAGE_PROMPT_PROFILE_ID });

    // Ingest 1 synthetic image with EMPTY text input (image-only send!)
    await store.ingestPendingImages([
      makeSyntheticImageFile('scene_ref.png', makeSyntheticPngBytes(1024, 1024)),
    ]);
    expect(store.pendingImages.value).toHaveLength(1);
    const imgTokens = store.pendingImages.value[0].meta.estimatedTokens;
    expect(imgTokens).toBeGreaterThan(0);

    // Preview includes image tokens ONCE and exposes ZERO Base64 and ZERO internal anchors!
    const previewJson = JSON.stringify(store.assembledPreview.value);
    expect(previewJson).not.toContain('data:image/');
    expect(previewJson).not.toContain('__ST_CW_IMG_ANCHOR_');
    expect(store.assembledPreview.value.metrics.imageEstimatedTokens).toBe(imgTokens);

    // 1. Send image-only turn (draftInput is empty!)
    await store.sendUserMessage();
    expect(capturedWirePayloads).toHaveLength(1);

    // Exact tokenizer NEVER saw internal anchor token, and measuredTokens counted image tokens ONCE
    expect(tokenizedTexts.join('\n')).not.toContain('__ST_CW_IMG_ANCHOR_');
    expect(store.lastSentPromptSnapshot.value?.metrics.imageEstimatedTokens).toBe(imgTokens);
    expect(store.lastSentPromptSnapshot.value?.imageHydration?.status).toBe('hydrated');

    const firstWireMsgs = capturedWirePayloads[0].messages;
    const multimodalMsgs = firstWireMsgs.filter((m) => Array.isArray(m.content));
    expect(multimodalMsgs).toHaveLength(1);
    expect(multimodalMsgs[0].role).toBe('user');
    const parts1 = multimodalMsgs[0].content as ChatCompletionContentPart[];
    expect(parts1[0]).toEqual({ type: 'text', text: IMAGE_ONLY_PLACEHOLDER_TEXT });
    expect(parts1[1]).toEqual({ type: 'image_url', image_url: { url: SAMPLE_WEBP_DATA_URL } });

    const rootUserMsg = store.activeThread.value.messages[0];
    const assistantMsg = store.activeThread.value.messages[1];
    expect(rootUserMsg.imageAttachmentsMeta).toHaveLength(1);
    expect(store.hasLiveTurnImagesForMessage(rootUserMsg.id)).toBe(true);

    // 2. Regenerate current turn while images are live -> re-hydrates image cleanly (reply #2 truncated)
    await store.regenerateAssistantMessage(assistantMsg.id);
    expect(capturedWirePayloads).toHaveLength(2);
    const regenMultimodal = capturedWirePayloads[1].messages.filter((m) => Array.isArray(m.content));
    expect(regenMultimodal).toHaveLength(1);
    expect(regenMultimodal[0].role).toBe('user');

    // 3. Continue current turn while images are live -> anchors to ORIGINAL root user message, NOT continue instruction!
    await store.continueAssistantMessage(assistantMsg.id);
    expect(capturedWirePayloads).toHaveLength(3);
    const contWireMsgs = capturedWirePayloads[2].messages;
    const contMultimodalIdx = contWireMsgs.findIndex((m) => Array.isArray(m.content));
    expect(contMultimodalIdx).toBeGreaterThanOrEqual(0);
    // The last user message is the continue instruction (plain string!), while the earlier root user message has the image!
    const lastUserIdx = contWireMsgs.map((m) => m.role).lastIndexOf('user');
    expect(lastUserIdx).toBeGreaterThan(contMultimodalIdx);
    expect(typeof contWireMsgs[lastUserIdx].content).toBe('string');
    expect(contWireMsgs[lastUserIdx].content).toContain('续写');

    // 4. Next turn (plain text) drops old images completely!
    store.draftInput.value = '下一轮纯文本追问';
    await store.sendUserMessage();
    expect(capturedWirePayloads).toHaveLength(4);
    expect(capturedWirePayloads[3].messages.some((m) => Array.isArray(m.content))).toBe(false);
    expect(store.hasLiveTurnImagesForMessage(rootUserMsg.id)).toBe(false);

    // 5. Verify ZERO Base64 and ZERO internal anchors across persisted storage, full backup JSON, lastSentSnapshot, and rendered DOM!
    await store.flushSaves();
    const allPersistedJson = Array.from(storage.files.values()).join('\n');
    expect(allPersistedJson).not.toContain('data:image/');
    expect(allPersistedJson).not.toContain('__ST_CW_IMG_ANCHOR_');

    const transfer = new AssetTransferService();
    const backup = await transfer.buildExportBundle(storage);
    expect(backup.json).not.toContain('data:image/');
    expect(backup.json).not.toContain('__ST_CW_IMG_ANCHOR_');

    const snapJson = JSON.stringify(store.lastSentPromptSnapshot.value);
    expect(snapJson).not.toContain('data:image/');
    expect(snapJson).not.toContain('__ST_CW_IMG_ANCHOR_');

    // Render MessageItem & PromptPreviewDrawer -> verify clean metadata pills & stage distinction
    const msgHost = document.createElement('div');
    document.body.appendChild(msgHost);
    containers.push(msgHost);
    const msgApp = createApp(MessageItem, {
      message: rootUserMsg,
      isBusy: false,
      hasLiveImages: false,
    });
    msgApp.mount(msgHost);
    await flushUi();
    expect(msgHost.textContent).toContain('scene_ref.png');
    expect(msgHost.textContent).toContain('内存图片已释放');
    expect(msgHost.innerHTML).not.toContain('data:image/');
    msgApp.unmount();

    const drawerHost = document.createElement('div');
    document.body.appendChild(drawerHost);
    containers.push(drawerHost);
    const drawerApp = createApp(PromptPreviewDrawer, { store });
    drawerApp.mount(drawerHost);
    await flushUi();
    (drawerHost.querySelector('.st-cw-summary-bar') as HTMLButtonElement)?.click();
    await flushUi();
    expect(drawerHost.textContent).toContain('工作台组装');
    expect(drawerHost.textContent).toContain('含 Hook 后结构');
    expect(drawerHost.innerHTML).not.toContain('data:image/');
    expect(drawerHost.innerHTML).not.toContain('__ST_CW_IMG_ANCHOR_');
    drawerApp.unmount();

    await store.dispose();
  });

  it('on <cw_read> hop 2 where trailing user message is read_result, strictly hydrates the originating turnRootUserMessageId (NEVER the last user message)', async () => {
    const capturedWirePayloads: Array<{ messages: Array<{ role: string; content: unknown }> }> = [];
    const diskWorldbooks = new Map<string, RawWorldbookData>([
      [
        'Vision_WB',
        {
          entries: {
            '0': {
              uid: 0,
              comment: '古堡外观',
              key: ['古堡'],
              keysecondary: [],
              content: '古堡采用哥特式尖顶设计。',
              constant: false,
              selective: true,
              selectiveLogic: 0,
              order: 100,
              position: 0,
              depth: 4,
              role: 0,
              scanDepth: null,
              disable: false,
              probability: 100,
              useProbability: true,
              excludeRecursion: false,
              preventRecursion: false,
              delayUntilRecursion: false,
            },
          },
        },
      ],
    ]);

    const bridge = new HostAssetBridge({
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        if (url === '/api/settings/get') {
          return new Response(JSON.stringify({ world_names: [...diskWorldbooks.keys()] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/worldinfo/get') {
          return new Response(JSON.stringify(diskWorldbooks.get(body.name) ?? { entries: {} }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('not found', { status: 404 });
      },
      getContext: () => ({ getRequestHeaders: () => ({ 'Content-Type': 'application/json' }) }) as unknown as SillyTavernContext,
    });

    let hopCall = 0;
    const channel = new ChatCompletionChannel({
      getContext: () =>
        ({
          mainApi: 'openai',
          chatCompletionSettings: { openai_max_context: 32000, openai_max_tokens: 2048, stream_openai: false },
          getChatCompletionModel: () => 'mock-vision-model',
          ChatCompletionService: {
            presetToGeneratePayload: async (
              _p: unknown,
              _o: unknown,
              overrides?: { messages?: RolePrompt[]; model?: string },
            ) => ({
              messages: (overrides?.messages ?? []) as RolePrompt[],
              model: overrides?.model ?? 'mock-vision-model',
            }),
            sendRequest: async (payload: ChatCompletionPayload) => {
              capturedWirePayloads.push(JSON.parse(JSON.stringify(payload)));
              hopCall += 1;
              if (hopCall === 1) {
                return {
                  content:
                    '我先核对世界书中的古堡条目。\n<cw_read>\n{"requests":[{"target":"worldbook_entries","uids":[0]}]}\n</cw_read>',
                  reasoning: '',
                };
              }
              return { content: '对比完毕：图中建筑与古堡条目一致。', reasoning: '' };
            },
          },
        }) as unknown as SillyTavernContext,
    });

    const storage = createMemoryStorage();
    const store = createWorkbenchStore({
      channel,
      hostAssetBridge: bridge,
      presetSync: new HostPresetSync({ getContext: () => null }),
      storageFactory: () => storage,
      imageTranscodeAdapter: makeMockTranscoder(),
    });
    await store.initialize();
    await store.createThread(undefined, { profileId: BUILTIN_WORLDBOOK_PROFILE_ID });
    await store.bindActiveThreadToStandaloneWorldbook('Vision_WB');

    await store.ingestPendingImages([
      makeSyntheticImageFile('castle.png', makeSyntheticPngBytes(1024, 768)),
    ]);
    store.draftInput.value = '帮我对比这张图和古堡设定';
    await store.sendUserMessage();

    // Must execute 2 hops (hop 0 initial + hop 1 after <cw_read>)
    expect(capturedWirePayloads).toHaveLength(2);

    const hop2Msgs = capturedWirePayloads[1].messages;
    // Last message is the `read_result` user message — MUST remain pure string (NOT multimodal!)
    const lastUserIdx = hop2Msgs.map((m) => m.role).lastIndexOf('user');
    expect(typeof hop2Msgs[lastUserIdx].content).toBe('string');
    expect(String(hop2Msgs[lastUserIdx].content)).toContain('古堡采用哥特式尖顶设计');

    // Exactly ONE multimodal message exists, and it is the ORIGINATING user message BEFORE hop 0 assistant & read_result!
    const multimodalIndices = hop2Msgs
      .map((m, idx) => (Array.isArray(m.content) ? idx : -1))
      .filter((idx) => idx >= 0);
    expect(multimodalIndices).toHaveLength(1);
    expect(multimodalIndices[0]).toBeLessThan(lastUserIdx);
    const hydratedParts = hop2Msgs[multimodalIndices[0]].content as ChatCompletionContentPart[];
    expect(hydratedParts[0]).toEqual({ type: 'text', text: '帮我对比这张图和古堡设定' });
    expect(hydratedParts[1]).toEqual({ type: 'image_url', image_url: { url: SAMPLE_WEBP_DATA_URL } });

    await store.dispose();
  });

  it('Fails Closed with ZERO network requests and preserves text draft, image draft, and prior TurnImageCache when hooks drop anchor, duplicate anchor, change role to non-user, or switch API away from Chat Completion', async () => {
    type TamperMode = 'delete_anchor' | 'duplicate_anchor' | 'change_role' | 'switch_api';
    const cases: Array<{ mode: TamperMode; expectedErr: RegExp }> = [
      { mode: 'delete_anchor', expectedErr: /锚点在发送前丢失|0 次网络请求/ },
      { mode: 'duplicate_anchor', expectedErr: /复制出 2 份|0 次网络请求/ },
      { mode: 'change_role', expectedErr: /角色在发送前被修改|必须为 user/ },
      { mode: 'switch_api', expectedErr: /Chat Completion/ },
    ];

    for (const tc of cases) {
      let currentMainApi = 'openai';
      let hookActive = false;
      const sendSpy = vi.fn(async () => ({ content: '首轮回复成功', reasoning: '' }));

      const mockCtx = {
        get mainApi() {
          return currentMainApi;
        },
        chatCompletionSettings: { openai_max_context: 32000, openai_max_tokens: 2048, stream_openai: false },
        getChatCompletionModel: () => 'mock-model',
        eventTypes: { CHAT_COMPLETION_PROMPT_READY: CHAT_COMPLETION_PROMPT_READY_EVENT },
        eventSource: {
          emit: async (eventName: string, data: { chat?: RolePrompt[] }) => {
            if (!hookActive || eventName !== CHAT_COMPLETION_PROMPT_READY_EVENT || !Array.isArray(data.chat)) {
              return;
            }
            // Verify hook ALWAYS receives 100% pure string contents!
            for (const m of data.chat) {
              expect(typeof m.content).toBe('string');
            }
            const anchorMsg = data.chat.find((m) => m.content.includes('__ST_CW_IMG_ANCHOR_'));
            if (!anchorMsg) return;
            const anchorMatch = anchorMsg.content.match(/__ST_CW_IMG_ANCHOR_[A-Za-z0-9_]+__/);
            const anchor = anchorMatch?.[0] ?? '';

            if (tc.mode === 'delete_anchor') {
              anchorMsg.content = anchorMsg.content.replace(anchor, '');
            } else if (tc.mode === 'duplicate_anchor') {
              data.chat.push({ role: 'user', content: `dup ${anchor}` });
            } else if (tc.mode === 'change_role') {
              anchorMsg.role = 'system';
            } else if (tc.mode === 'switch_api') {
              currentMainApi = 'textgenerationwebui';
            }
          },
        },
        ChatCompletionService: {
          presetToGeneratePayload: async (_p: unknown, _o: unknown, overrides?: { messages?: RolePrompt[]; model?: string }) => ({
            messages: (overrides?.messages ?? []) as RolePrompt[],
            model: overrides?.model ?? 'mock-model',
          }),
          sendRequest: sendSpy,
        },
      } as unknown as SillyTavernContext;

      const storage = createMemoryStorage();
      const store = createWorkbenchStore({
        channel: new ChatCompletionChannel({ getContext: () => mockCtx }),
        hookBridge: createHostHookBridge({ getContext: () => mockCtx }),
        presetSync: new HostPresetSync({ getContext: () => null }),
        storageFactory: () => storage,
        imageTranscodeAdapter: makeMockTranscoder(),
      });
      await store.initialize();
      await store.createThread(undefined, { profileId: BUILTIN_IMAGE_PROMPT_PROFILE_ID });
      store.setActiveThreadCompatLevel('full');

      // Turn 1 succeeds normally (establishing an active TurnImageCache entry to verify it is NOT wiped by Turn 2 failure!)
      await store.ingestPendingImages([
        makeSyntheticImageFile('turn1.png', makeSyntheticPngBytes(512, 512)),
      ]);
      store.draftInput.value = '第一轮正常附图';
      await store.sendUserMessage();
      expect(sendSpy).toHaveBeenCalledTimes(1);
      const turn1UserMsgId = store.activeThread.value.messages[0].id;
      expect(store.hasLiveTurnImagesForMessage(turn1UserMsgId)).toBe(true);

      // Now enable malicious/broken hook and try Turn 2 with a draft image + text
      hookActive = true;
      await store.ingestPendingImages([
        makeSyntheticImageFile('turn2.png', makeSyntheticPngBytes(640, 640)),
      ]);
      store.draftInput.value = '第二轮草稿文本绝不能丢失';
      await store.sendUserMessage();

      // ZERO extra sendRequest calls!
      expect(sendSpy).toHaveBeenCalledTimes(1);
      // Error surfaced clearly & zero internal anchor leaked in error message
      expect(store.threadActionError.value).toMatch(tc.expectedErr);
      expect(store.threadActionError.value).not.toContain('__ST_CW_IMG_ANCHOR_');
      // Thread did NOT accumulate broken uncommitted messages (still only Turn 1's 2 messages)
      expect(store.activeThread.value.messages).toHaveLength(2);
      // Draft text AND pending image preserved verbatim!
      expect(store.draftInput.value).toBe('第二轮草稿文本绝不能丢失');
      expect(store.pendingImages.value).toHaveLength(1);
      expect(store.pendingImages.value[0].meta.fileName).toBe('turn2.png');
      // Prior Turn 1 active TurnImageCache STILL INTACT!
      expect(store.hasLiveTurnImagesForMessage(turn1UserMsgId)).toBe(true);
      // LastSentPromptSnapshot records failure cleanly with zero anchors/base64
      expect(store.lastSentPromptSnapshot.value?.imageHydration?.status).toBe('failed');
      expect(JSON.stringify(store.lastSentPromptSnapshot.value)).not.toContain('__ST_CW_IMG_ANCHOR_');

      await store.dispose();
    }
  });

  it('protects active image turn from overflow recentTurnsLimit: 0, enforces released-image confirmation gate on regen/continue, and diagnoses HTTP 400 multimodal+prefill errors while preserving drafts', async () => {
    // --- Part A: Overflow recentTurnsLimit: 0 NEVER prunes the active image turn root user message ---
    const capturedPartA: Array<{ messages: Array<{ role: string; content: unknown }> }> = [];
    let partACall = 0;
    let maxContextA = 32000;

    const channelA = new ChatCompletionChannel({
      getContext: () =>
        ({
          mainApi: 'openai',
          chatCompletionSettings: {
            get openai_max_context() {
              return maxContextA;
            },
            openai_max_tokens: 100,
            stream_openai: false,
          },
          getChatCompletionModel: () => 'mock-model',
          ChatCompletionService: {
            presetToGeneratePayload: async (
              _p: unknown,
              _o: unknown,
              overrides?: { messages?: RolePrompt[]; model?: string },
            ) => ({
              messages: (overrides?.messages ?? []) as RolePrompt[],
              model: overrides?.model ?? 'mock-model',
            }),
            sendRequest: async (payload: ChatCompletionPayload) => {
              capturedPartA.push(JSON.parse(JSON.stringify(payload)));
              partACall += 1;
              return {
                content: partACall === 2 ? '被截断的识图回答' : '完整回复',
                reasoning: '',
                finish_reason: partACall === 2 ? 'length' : 'stop',
              };
            },
          },
        }) as unknown as SillyTavernContext,
    });

    const storageA = createMemoryStorage();
    const storeA = createWorkbenchStore({
      channel: channelA,
      presetSync: new HostPresetSync({ getContext: () => null }),
      storageFactory: () => storageA,
      imageTranscodeAdapter: makeMockTranscoder(),
    });
    await storeA.initialize();
    await storeA.createThread(undefined, { profileId: BUILTIN_IMAGE_PROMPT_PROFILE_ID });

    // Turn 1: long plain text history turn
    storeA.draftInput.value = '很长的旧历史对话消息 '.repeat(60);
    await storeA.sendUserMessage();

    // Turn 2: image turn (truncated reply #2)
    await storeA.ingestPendingImages([
      makeSyntheticImageFile('keep_me.png', makeSyntheticPngBytes(512, 512)),
    ]);
    storeA.draftInput.value = '请识别这张重要图片';
    await storeA.sendUserMessage();
    const turn2AssistantId = storeA.activeThread.value.messages[3].id;

    // Shrink context budget so continue triggers ContextOverflowPanel
    maxContextA = 700;
    await storeA.continueAssistantMessage(turn2AssistantId);
    expect(storeA.pendingContextOverflow.value).not.toBeNull();
    expect(capturedPartA).toHaveLength(2); // still intercepted!

    // Choose `recent_turns` with turns = 0 -> must still KEEP Turn 2's image root user msg & truncated assistant!
    maxContextA = 32000; // allow rechecked post-trim to dispatch immediately
    await storeA.resolveContextOverflow({ kind: 'recent_turns', turns: 0 });
    expect(capturedPartA).toHaveLength(3);
    const wireAfterTrim = capturedPartA[2].messages;
    // Older Turn 1 pruned away
    expect(JSON.stringify(wireAfterTrim)).not.toContain('很长的旧历史对话消息');
    // Active Turn 2 user message + hydrated image STILL PRESENT!
    const mm = wireAfterTrim.filter((m) => Array.isArray(m.content));
    expect(mm).toHaveLength(1);
    expect((mm[0].content as ChatCompletionContentPart[])[0]).toEqual({
      type: 'text',
      text: '请识别这张重要图片',
    });

    await storeA.flushSaves();
    await storeA.dispose();

    // --- Part B: Reopen workbench (TurnImageCache empty) -> regen & continue MUST prompt confirmation (0 silent requests!) ---
    const sendSpyB = vi.fn(async () => ({ content: '纯文本重生成结果', reasoning: '' }));
    const channelB = new ChatCompletionChannel({
      getContext: () =>
        ({
          mainApi: 'openai',
          chatCompletionSettings: { openai_max_context: 32000, openai_max_tokens: 2048, stream_openai: false },
          getChatCompletionModel: () => 'mock-model',
          ChatCompletionService: {
            presetToGeneratePayload: async (
              _p: unknown,
              _o: unknown,
              overrides?: { messages?: RolePrompt[]; model?: string },
            ) => ({
              messages: (overrides?.messages ?? []) as RolePrompt[],
              model: overrides?.model ?? 'mock-model',
            }),
            sendRequest: sendSpyB,
          },
        }) as unknown as SillyTavernContext,
    });
    const storeB = createWorkbenchStore({
      channel: channelB,
      presetSync: new HostPresetSync({ getContext: () => null }),
      storageFactory: () => storageA,
    });
    await storeB.initialize();

    const reloadedTurn2Assistant = storeB.activeThread.value.messages[3];
    const originalContentBeforeGate = reloadedTurn2Assistant.content;

    // Trigger regenerate on released-image turn -> blocked by confirmation gate, 0 requests!
    await storeB.regenerateAssistantMessage(reloadedTurn2Assistant.id);
    expect(sendSpyB).toHaveBeenCalledTimes(0);
    expect(storeB.pendingReleasedImageConfirm.value?.actionKind).toBe('regenerate');
    expect(storeB.pendingReleasedImageConfirm.value?.fileNames).toContain('keep_me.png');
    expect(reloadedTurn2Assistant.content).toBe(originalContentBeforeGate);

    // Cancel leaves 0 requests
    storeB.cancelReleasedImageAction();
    expect(storeB.pendingReleasedImageConfirm.value).toBeNull();
    expect(sendSpyB).toHaveBeenCalledTimes(0);

    // Trigger continue on released-image turn -> also blocked by confirmation gate!
    await storeB.continueAssistantMessage(reloadedTurn2Assistant.id);
    expect(sendSpyB).toHaveBeenCalledTimes(0);
    expect(storeB.pendingReleasedImageConfirm.value?.actionKind).toBe('continue');

    // Explicit user confirmation proceeds with text-only execution
    await storeB.confirmReleasedImageAction();
    expect(sendSpyB).toHaveBeenCalledTimes(1);
    await storeB.dispose();

    // --- Part C: HTTP 400 when multimodal image + trailing assistant prefill coexist -> readable diagnostic + draft preserved ---
    const prefillPreset: PresetSnapshot = {
      name: 'PrefillPreset',
      prompts: [
        { id: 'chatHistory', name: 'Chat History', enabled: true, role: 'system', content: '' },
        {
          id: 'tail_prefill',
          name: 'Tail Prefill',
          enabled: true,
          role: 'assistant',
          content: '<think>',
          position: { type: 'relative' },
        },
      ],
    };
    const channelC = new ChatCompletionChannel({
      getContext: () =>
        ({
          mainApi: 'openai',
          chatCompletionSettings: { openai_max_context: 32000, openai_max_tokens: 2048, stream_openai: false },
          getChatCompletionModel: () => 'gemini-pro',
          ChatCompletionService: {
            presetToGeneratePayload: async (
              _p: unknown,
              _o: unknown,
              overrides?: { messages?: RolePrompt[]; model?: string },
            ) => ({
              messages: (overrides?.messages ?? []) as RolePrompt[],
              model: overrides?.model ?? 'gemini-pro',
            }),
            sendRequest: async () => {
              throw new Error('HTTP 400 Bad Request: INVALID_ARGUMENT multimodal with assistant prefill');
            },
          },
        }) as unknown as SillyTavernContext,
    });
    const presetSyncC = new HostPresetSync({
      getContext: () => null,
      getTavernHelper: () => ({
        getLoadedPresetName: () => 'PrefillPreset',
        getPresetNames: () => ['PrefillPreset'],
        getPreset: () => ({ prompts: [...prefillPreset.prompts] }),
      }),
    });

    const storageC = createMemoryStorage();
    const storeC = createWorkbenchStore({
      channel: channelC,
      presetSync: presetSyncC,
      storageFactory: () => storageC,
      imageTranscodeAdapter: makeMockTranscoder(),
    });
    await storeC.initialize();
    await storeC.createThread(undefined, { profileId: BUILTIN_IMAGE_PROMPT_PROFILE_ID });
    storeC.togglePresetPrompt('tail_prefill');

    await storeC.ingestPendingImages([
      makeSyntheticImageFile('prefill_test.png', makeSyntheticPngBytes(512, 512)),
    ]);
    storeC.draftInput.value = '遇到 400 也要保住这段草稿';
    await storeC.sendUserMessage();

    expect(storeC.threadActionError.value).toContain('HTTP 400');
    expect(storeC.threadActionError.value).toContain('预填充');
    expect(storeC.draftInput.value).toBe('遇到 400 也要保住这段草稿');
    expect(storeC.pendingImages.value).toHaveLength(1);
    expect(storeC.activeThread.value.messages).toHaveLength(0);

    await storeC.dispose();
  });
});
