// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthoringBlueprint,
  BoundAssetState,
  PromptPack,
  RawCharacterCard,
  RolePrompt,
  SillyTavernContext,
  TaskProfile,
  ThreadDocument,
  WorkbenchConfigDocument,
  WorkbenchMessage,
} from '@/types';
import { mergeWorkbenchData } from '@/domain/assetMerge';
import { computeFingerprint } from '@/domain/fingerprint';
import { parseAssistantStructuredOutput } from '@/domain/outputParsers';
import {
  normalizeResponseEnvelope,
  scanExecutableProtocolBlocks,
} from '@/domain/responseEnvelope';
import {
  BUILTIN_CARD_PROFILE_ID,
  BUILTIN_IMAGE_PROMPT_PROFILE_ID,
  BUILTIN_WORLDBOOK_PROFILE_ID,
  createBuiltinTaskProfiles,
  deriveConflictingProfileRemapId,
  exportSingleTaskProfileJson,
  reconcileBuiltinProfileSeeding,
} from '@/domain/taskProfiles';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { HostPresetSync } from '@/services/hostPresetSync';
import { createHostMacroBridge } from '@/services/hostMacroBridge';
import { createHostRegexBridge } from '@/services/hostRegexBridge';
import type { WorkbenchStorageProvider } from '@/services/storage';
import { createWorkbenchStore } from '@/state/workbenchStore';
import WorkbenchApp from '@/ui/WorkbenchApp.vue';
import MessageItem from '@/ui/components/MessageItem.vue';
import PromptPreviewDrawer from '@/ui/components/PromptPreviewDrawer.vue';

function createMemoryStorage(): WorkbenchStorageProvider {
  const files = new Map<string, string>();
  return {
    mode: 'indexeddb',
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

async function flushUi(rounds = 5): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await nextTick();
    await new Promise((r) => setTimeout(r, 5));
  }
}

function makeMockChannel(
  responses: Array<{ content: string; reasoning?: string; finishReason?: string }>,
  capturedPayloads: RolePrompt[][] = [],
): ChatCompletionChannel {
  let idx = 0;
  return new ChatCompletionChannel({
    getContext: () => ({
      mainApi: 'openai',
      chatCompletionSettings: {
        openai_max_context: 32000,
        openai_max_tokens: 2048,
        stream_openai: false,
      },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_preset, _override, overrides) => ({
          messages: (overrides?.messages ?? []) as RolePrompt[],
          model: overrides?.model ?? 'mock-model',
        }),
        sendRequest: async (payload: { messages?: RolePrompt[] }) => {
          capturedPayloads.push((payload.messages ?? []).map((m) => ({ ...m })));
          const next = responses[Math.min(idx, responses.length - 1)] ?? { content: 'ok' };
          idx += 1;
          return {
            content: next.content,
            reasoning: next.reasoning ?? '',
            choices: [
              {
                message: {
                  content: next.content,
                  reasoning_content: next.reasoning ?? '',
                },
                finish_reason: next.finishReason ?? 'stop',
              },
            ],
          };
        },
      },
    }),
  });
}

describe('Phase 7A: Task Profiles, Isolation, Envelope, Parsers & UI Convergence', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('fully isolates global card context, packs, scratchpad, blueprint, quick prompts, and host RP char scope in image-prompt mode', async () => {
    const storage = createMemoryStorage();
    const capturedPrompts: RolePrompt[][] = [];
    const channel = makeMockChannel(
      [
        {
          content:
            '【模式】Txt2Img\n【正面提示词】\n```text\n1girl, silver hair, moonlit library\n```\n【负面提示词】\n无',
          finishReason: 'length',
        },
        {
          content: '\n【建议参数】\n1024x1024, 28 steps',
          finishReason: 'stop',
        },
      ],
      capturedPrompts,
    );

    const macroCalls: Array<{ text: string; name2Override?: string }> = [];
    const regexCalls: Array<{ text: string; characterName?: string }> = [];
    const mockContext = {
      characters: [{ avatar: 'RP_Char.png', name: 'MainChatHeroine' }],
      characterId: 0,
      substituteParams: (
        text: string,
        options?: { name2Override?: string; replaceCharacterCard?: boolean },
      ) => {
        const name2 = options?.name2Override;
        macroCalls.push({ text, name2Override: name2 });
        const resolvedChar = name2 !== undefined ? name2 : 'MainChatHeroine';
        return text.replace(/\{\{char\}\}/gi, resolvedChar);
      },
      powerUserSettings: { reasoning: { prefix: '<thought>', suffix: '</thought>' } },
    } as unknown as SillyTavernContext;

    const macroBridge = createHostMacroBridge(() => mockContext);
    const regexBridge = createHostRegexBridge({
      getTavernHelper: () =>
        ({
          formatAsTavernRegexedString: (
            text: string,
            _source: string,
            _destination: string,
            options?: { character_name?: string },
          ) => {
            regexCalls.push({ text, characterName: options?.character_name });
            if (options?.character_name === 'MainChatHeroine') {
              return `${text} [LEAKED_RP_REGEX]`;
            }
            return text;
          },
        }) as unknown as import('@/types').TavernHelperGlobal,
    });

    const presetSync = new HostPresetSync({
      getTavernHelper: () => ({
        getPresetNames: () => ['TestPreset'],
        getLoadedPresetName: () => 'TestPreset',
        getPreset: () => ({
          prompts: [
            {
              id: 'p_lens_1',
              name: '通用输出质量',
              enabled: true,
              role: 'system',
              content: '保持输出简洁清晰 {{char}}。',
              position: { type: 'relative' },
            },
          ],
        }),
      }),
    });

    const store = createWorkbenchStore({
      storageFactory: () => storage,
      channel,
      presetSync,
      macroBridge,
      regexBridge,
      hostAssetBridge: new HostAssetBridge({ getContext: () => mockContext }),
    });
    await store.initialize();

    // Populate ALL global card-writing contexts (before_history, after_history, post_user, scratchpad, blueprint)
    const customPacks: PromptPack[] = [
      {
        id: 'pack_before',
        name: 'Pack Before',
        category: '测试',
        enabled: true,
        order: 1,
        role: 'system',
        placement: 'before_history',
        content: 'SECRET_CARD_PACK_BEFORE',
        quickPrompts: [
          { id: 'qp_pack_1', label: 'PackQuickChip', prompt: 'pack prompt', action: 'fill' },
        ],
        updatedAt: 10,
      },
      {
        id: 'pack_after',
        name: 'Pack After',
        category: '测试',
        enabled: true,
        order: 2,
        role: 'system',
        placement: 'after_history',
        content: 'SECRET_CARD_PACK_AFTER',
        quickPrompts: [],
        updatedAt: 10,
      },
      {
        id: 'pack_post',
        name: 'Pack PostUser',
        category: '测试',
        enabled: true,
        order: 3,
        role: 'system',
        placement: 'post_user',
        content: 'SECRET_CARD_PACK_POST_USER',
        quickPrompts: [],
        updatedAt: 10,
      },
    ];
    store.config.promptPacks = customPacks;
    store.createScratchpadItem('已拍板设定', 'SECRET_CONFIRMED_SCRATCHPAD', 'confirmed');
    store.setMountConfirmedScratchpad(true);
    const bp: AuthoringBlueprint = {
      id: 'bp_1',
      name: '秘密配方',
      description: 'desc',
      content: 'SECRET_BLUEPRINT_BODY',
      updatedAt: 10,
    };
    store.config.authoringBlueprints = [bp];
    store.saveCustomQuickPrompt({ label: 'GlobalCustomChip', prompt: 'custom prompt' });
    store.togglePresetPrompt('p_lens_1');

    // Switch to an image_prompt (`unbound`) thread
    await store.createThread('画一张月下书房', { profileId: BUILTIN_IMAGE_PROMPT_PROFILE_ID });
    store.activeThread.value.activeBlueprintId = 'bp_1';
    store.setActiveThreadCompatLevel('standard');

    // Quick prompt chips: profile:* & custom:* visible; pack:* strictly isolated!
    const chipLabels = store.allQuickPrompts.value.map((c) => c.label);
    expect(chipLabels).toContain('角色立绘提示词');
    expect(chipLabels).toContain('GlobalCustomChip');
    expect(chipLabels).not.toContain('PackQuickChip');

    await store.sendUserMessage('画一个银发少女在月光图书馆');
    expect(capturedPrompts).toHaveLength(1);
    const joinedSend = capturedPrompts[0].map((m) => m.content).join('\n');

    // Preset Lens retained, profile system prompt injected
    expect(joinedSend).toContain('保持输出简洁清晰');
    expect(joinedSend).toContain('生图提示词');

    // Zero leakage of card packs, confirmed scratchpad, blueprint, protocol tags, or main-chat RP character!
    expect(joinedSend).not.toContain('SECRET_CARD_PACK_BEFORE');
    expect(joinedSend).not.toContain('SECRET_CARD_PACK_AFTER');
    expect(joinedSend).not.toContain('SECRET_CARD_PACK_POST_USER');
    expect(joinedSend).not.toContain('SECRET_CONFIRMED_SCRATCHPAD');
    expect(joinedSend).not.toContain('SECRET_BLUEPRINT_BODY');
    expect(joinedSend).not.toContain('<cw_read>');
    expect(joinedSend).not.toContain('<cw_patch>');
    expect(joinedSend).not.toContain('MainChatHeroine');
    expect(joinedSend).not.toContain('LEAKED_RP_REGEX');
    expect(macroCalls.every((c) => c.name2Override === '')).toBe(true);
    expect(regexCalls.every((c) => c.characterName === '')).toBe(true);

    // Truncated message under protocolPolicy === 'none' STILL stamps continuationScope and continues cleanly!
    const assistantMsg = store.activeThread.value.messages[1];
    expect(assistantMsg.truncatedByLength).toBe(true);
    expect(assistantMsg.continuationScope).toContain(BUILTIN_IMAGE_PROMPT_PROFILE_ID);

    await store.continueAssistantMessage(assistantMsg.id);
    expect(capturedPrompts).toHaveLength(2);
    const joinedCont = capturedPrompts[1].map((m) => m.content).join('\n');
    expect(joinedCont).not.toContain('<cw_patch>');
    expect(joinedCont).not.toContain('<cw_read>');
    expect(assistantMsg.content).toContain('1024x1024');
    expect(assistantMsg.truncatedByLength).toBeFalsy();

    await store.dispose();
  });

  it('enforces read-only protection for missing profile & binding conflicts without falling back to card mode', async () => {
    const storage = createMemoryStorage();
    const capturedPrompts: RolePrompt[][] = [];
    const store = createWorkbenchStore({
      storageFactory: () => storage,
      channel: makeMockChannel([{ content: 'should-not-run' }], capturedPrompts),
    });
    await store.initialize();

    const saved = store.saveTaskProfile({
      id: 'prof_custom_art',
      name: '私有绘图模式',
      bindingKind: 'unbound',
      protocolPolicy: 'none',
      outputParserId: 'image_prompt',
      inheritGlobalCardContext: false,
      systemPrompt: 'Custom art rules',
      quickPrompts: [],
    });
    expect(saved.ok).toBe(true);

    await store.createThread('绘图任务', { profileId: 'prof_custom_art' });
    store.activeThread.value.messages.push({
      id: 'm_keep',
      role: 'assistant',
      content: '已保留的历史提示词',
      createdAt: 1,
      status: 'done',
    });
    store.draftInput.value = '保留中的草稿';

    // Delete the profile: thread MUST enter missing_profile read-only mode (no silent fallback to card!)
    const del = store.deleteTaskProfile('prof_custom_art');
    expect(del.ok).toBe(true);
    expect(del.affectedThreadCount).toBe(1);
    expect(store.threadProfileState.value.status).toBe('missing_profile');
    expect(store.threadProfileState.value.bindingKind).toBeNull();
    expect(store.activeThread.value.messages[0].content).toBe('已保留的历史提示词');
    expect(store.draftInput.value).toBe('保留中的草稿');

    // Sending must be blocked with zero requests
    await store.sendUserMessage('尝试发送');
    expect(capturedPrompts).toHaveLength(0);
    expect(store.threadActionError.value).toContain('只读保护态');

    // Repair by binding to a matching `unbound` profile restores sending cleanly
    const repairRes = await store.repairThreadBindProfile(BUILTIN_IMAGE_PROMPT_PROFILE_ID);
    expect(repairRes.ok).toBe(true);
    expect(store.threadProfileState.value.status).toBe('ok');
    expect(store.activeThread.value.profileId).toBe(BUILTIN_IMAGE_PROMPT_PROFILE_ID);

    // Binding conflict: unbound thread forced to have a boundCard enters binding_conflict read-only mode
    store.activeThread.value.boundCard = { avatar: 'Conflict.png', displayName: 'Conflict' };
    expect(store.threadProfileState.value.status).toBe('binding_conflict');
    await store.sendUserMessage('冲突态禁止发送');
    expect(capturedPrompts).toHaveLength(0);

    // Clearing binding conflict restores healthy state
    const cleared = await store.repairThreadClearBindingConflict('none');
    expect(cleared.ok).toBe(true);
    expect(store.threadProfileState.value.status).toBe('ok');
    expect(store.activeThread.value.boundCard).toBeNull();

    await store.dispose();
  });

  it('rejects same-ID different-bindingKind single import & remaps deterministically on full backup merge', async () => {
    const storage = createMemoryStorage();
    const store = createWorkbenchStore({
      storageFactory: () => storage,
      channel: makeMockChannel([]),
    });
    await store.initialize();

    // 1. Single import rejects capability escalation (`unbound` + `card_full`)
    const badCeiling = store.importTaskProfilesFromJson(
      JSON.stringify({
        id: 'prof_bad_ceiling',
        name: '越权模式',
        bindingKind: 'unbound',
        protocolPolicy: 'card_full',
        outputParserId: 'none',
        inheritGlobalCardContext: false,
        systemPrompt: '',
        quickPrompts: [],
      }),
    );
    expect(badCeiling.ok).toBe(false);

    // 2. Single import rejects same-ID different-bindingKind collision without partial mutation
    const collidingJson = exportSingleTaskProfileJson({
      id: BUILTIN_IMAGE_PROMPT_PROFILE_ID,
      name: '试图篡改绑定的模式',
      order: 50,
      updatedAt: 200,
      bindingKind: 'standalone_worldbook',
      protocolPolicy: 'worldbook_only',
      outputParserId: 'worldbook_toolbox',
      inheritGlobalCardContext: false,
      systemPrompt: '',
      quickPrompts: [],
    });
    const collisionRes = store.importTaskProfilesFromJson(collidingJson);
    expect(collisionRes.ok).toBe(false);
    expect(
      store.taskProfiles.value.find((p) => p.id === BUILTIN_IMAGE_PROMPT_PROFILE_ID)?.bindingKind,
    ).toBe('unbound');

    // 3. Built-in optional profile deleted by user does NOT resurrect on reload
    store.deleteTaskProfile(BUILTIN_WORLDBOOK_PROFILE_ID);
    const reseeded = reconcileBuiltinProfileSeeding(
      store.config.taskProfiles,
      store.config.seededBuiltinProfileIds,
    );
    expect(reseeded.profiles.some((p) => p.id === BUILTIN_WORLDBOOK_PROFILE_ID)).toBe(false);
    expect(reseeded.profiles.some((p) => p.id === BUILTIN_CARD_PROFILE_ID)).toBe(true);

    // 4. Full backup merge deterministically remaps same-ID different-bindingKind profiles & incoming thread profileId idempotently
    const localProf: TaskProfile = {
      id: 'shared_prof',
      name: 'Local Unbound',
      order: 40,
      updatedAt: 100,
      bindingKind: 'unbound',
      protocolPolicy: 'none',
      outputParserId: 'image_prompt',
      inheritGlobalCardContext: false,
      systemPrompt: 'local',
      quickPrompts: [],
    };
    const incomingProf: TaskProfile = {
      id: 'shared_prof',
      name: 'Incoming Worldbook',
      order: 40,
      updatedAt: 200,
      bindingKind: 'standalone_worldbook',
      protocolPolicy: 'worldbook_only',
      outputParserId: 'worldbook_toolbox',
      inheritGlobalCardContext: false,
      systemPrompt: 'incoming',
      quickPrompts: [],
    };
    const expectedRemapId = deriveConflictingProfileRemapId(incomingProf);

    const makeCfg = (profiles: TaskProfile[]): WorkbenchConfigDocument => ({
      schemaVersion: 1,
      storageMode: 'indexeddb',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {},
      promptPacks: [],
      scratchpad: [],
      taskProfiles: [...createBuiltinTaskProfiles(), ...profiles],
      seededBuiltinProfileIds: [BUILTIN_CARD_PROFILE_ID],
    });
    const incomingThread: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_imp_wb',
      title: 'Incoming WB Thread',
      updatedAt: 200,
      profileId: 'shared_prof',
      boundWorldbookName: 'LoreA',
      messages: [],
    };

    const merge1 = mergeWorkbenchData(
      { config: makeCfg([localProf]), threadsIndex: null, threads: [] },
      { config: makeCfg([incomingProf]), threads: [incomingThread] },
      'indexeddb',
    );
    expect(merge1.config.taskProfiles?.some((p) => p.id === 'shared_prof' && p.bindingKind === 'unbound')).toBe(true);
    expect(merge1.config.taskProfiles?.some((p) => p.id === expectedRemapId && p.bindingKind === 'standalone_worldbook')).toBe(true);
    expect(merge1.threads.find((t) => t.id === 'th_imp_wb')?.profileId).toBe(expectedRemapId);

    // Repeating exact same merge is strictly idempotent (zero duplicate profiles)
    const merge2 = mergeWorkbenchData(
      { config: merge1.config, threadsIndex: merge1.threadsIndex, threads: merge1.threads },
      { config: makeCfg([incomingProf]), threads: [incomingThread] },
      'indexeddb',
    );
    const remappedMatches = (merge2.config.taskProfiles ?? []).filter((p) => p.id === expectedRemapId);
    expect(remappedMatches).toHaveLength(1);

    await store.dispose();
  });

  it('normalizes response envelopes safely (long thinking, orphan </think> guard, outer wrapper, exact raw continuation)', async () => {
    // 1. Long leading <thinking> + outer <content>
    const longThought = 'Step 1: analyze requirements. '.repeat(200);
    const wrapped = `<thinking>${longThought}</thinking>\n<content>\n正文回复\n<cw_patch>{"ops":[]}</cw_patch>\n</content>`;
    const norm = normalizeResponseEnvelope(wrapped);
    expect(norm.inlineReasoning).toContain('Step 1: analyze requirements.');
    expect(norm.cleanBody).toContain('正文回复');
    expect(norm.cleanSliceRange[0]).toBeGreaterThan(longThought.length);

    const scanned = scanExecutableProtocolBlocks(wrapped);
    expect(scanned.patchBlocks).toHaveLength(1);
    expect(scanned.patchBlocks[0].tag).toBe('cw_patch');
    expect(wrapped.slice(scanned.patchBlocks[0].rawStart, scanned.patchBlocks[0].rawEnd)).toBe('<cw_patch>{"ops":[]}</cw_patch>');

    // 2. Orphan </think> with plain body text before it must NOT eat real body text
    const falseOrphan = '这是正式的剧情正文，提到了 </think> 标签字面量。\n后续正文。';
    const falseOrphanEnv = normalizeResponseEnvelope(falseOrphan);
    expect(falseOrphanEnv.inlineReasoning ?? '').toBe('');
    expect(falseOrphanEnv.cleanBody).toBe(falseOrphan);

    // 3. Orphan </think> preceded by genuine reasoning cues folds reasoning cleanly
    const realOrphan = 'Thinking Process:\n1. Analyze user goal\n2. Draft answer\n</think>\n真正输出正文';
    const realOrphanEnv = normalizeResponseEnvelope(realOrphan);
    expect(realOrphanEnv.inlineReasoning).toContain('Thinking Process');
    expect(realOrphanEnv.cleanBody).toBe('真正输出正文');

    // 4. End-to-end continuation across a truncated <cw_patch> inside <think>+<content> (no replay of block 1, stages block 2)
    const card: RawCharacterCard = {
      avatar: 'Hero.png',
      name: 'Hero',
      description: 'Old description',
      first_mes: 'Hi',
      data: {
        name: 'Hero',
        description: 'Old description',
        first_mes: 'Hi',
        alternate_greetings: [],
        extensions: { world: '', regex_scripts: [] },
      },
    };
    const boundAsset: BoundAssetState = {
      avatar: 'Hero.png',
      card,
      cardFingerprint: computeFingerprint(card),
      primaryWorldbookName: '',
      primaryWorldbookStatus: 'none',
      worldbook: null,
      worldbookFingerprint: '',
      loadedAt: 1,
      externalModified: false,
    };

    const part1 =
      '<think>思考第一步</think>\n<content>\n' +
      '<cw_patch>{"ops":[{"kind":"card_field_update","field":"description","edit":{"mode":"full","value":"Desc A"}}]}</cw_patch>\n' +
      '<cw_patch>{"ops":[{"kind":"greeting_set_main","edit":{"mode":"full","value":"New Hi';
    const part2 = ' there"}}]}</cw_patch>\n</content>';

    const storage = createMemoryStorage();
    const store = createWorkbenchStore({
      storageFactory: () => storage,
      channel: makeMockChannel([
        { content: part1, finishReason: 'length' },
        { content: part2, finishReason: 'stop' },
      ]),
      hostAssetBridge: {
        getLiveContext: () => null,
        getActiveHostCharacter: () => null,
        listCharactersLight: () => [],
        listWorldbookNames: async () => [],
        readFreshBoundAsset: async () => ({ status: 'ok', asset: boundAsset }),
        subscribeHostAssetEvents: () => () => {},
        isCardRegexAuthorized: () => true,
        getCardScriptsEnabledStatus: () => 'unknown',
        getCachedWorldInfoSettings: () => null,
      } as unknown as HostAssetBridge,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Hero.png', 'Hero');
    store.setAuthoringMode('patch');

    await store.sendUserMessage('修改描述和开场白');
    expect(store.stagingDiffItems.value).toHaveLength(1);
    expect(store.stagingDiffItems.value[0].op.kind).toBe('card_field_update');

    const msgId = store.activeThread.value.messages[1].id;
    await store.continueAssistantMessage(msgId);
    // Block 1 must NOT be replayed; Block 2 must be staged cleanly!
    expect(store.stagingDiffItems.value).toHaveLength(2);
    expect(store.stagingDiffItems.value.map((d) => d.op.kind)).toEqual([
      'card_field_update',
      'greeting_set_main',
    ]);

    await store.dispose();
  });

  it('parses image_prompt, labeled_sections, and worldbook_toolbox outputs accurately (including limits & ambiguous boundary guard)', () => {
    // 1. image_prompt
    const imgOut = parseAssistantStructuredOutput(
      [
        '<think>构图思考</think>',
        '【模式】Focused Inpaint',
        '【正面提示词】',
        '```text',
        '1girl, cathedral window, golden light',
        '```',
        '【负面提示词】',
        '无',
        '【角色 1】（左侧）',
        '```text',
        'silver hair, calm smile',
        '```',
        '【建议参数】',
        '1024x1536, 28 steps, CFG 5.5',
      ].join('\n'),
      'image_prompt',
    );
    expect(imgOut?.parserId).toBe('image_prompt');
    if (imgOut?.parserId === 'image_prompt') {
      expect(imgOut.modeBadge).toBe('Focused Inpaint');
      expect(imgOut.basePrompt).toBe('1girl, cathedral window, golden light');
      expect(imgOut.negativeIsEmpty).toBe(true);
      expect(imgOut.characters).toHaveLength(1);
      expect(imgOut.characters[0].prompt).toBe('silver hair, calm smile');
      expect(imgOut.settingsPills.length).toBeGreaterThanOrEqual(2);
    }

    // 2. labeled_sections
    const labeled = parseAssistantStructuredOutput(
      '【大纲】\n第一幕开篇\n```\n【代码块内不应拆段】\n```\n【人物弧光】\n从怀疑到信任',
      'labeled_sections',
    );
    expect(labeled?.parserId).toBe('labeled_sections');
    if (labeled?.parserId === 'labeled_sections') {
      expect(labeled.sections.map((s) => s.title)).toEqual(['大纲', '人物弧光']);
    }

    // 3. worldbook_toolbox with sticky/cooldown/delay, anti-recursion template note, and toolbox limit warnings
    const longName = '超长资料名称'.repeat(22); // > 120 chars
    const manyTags = Array.from({ length: 18 }, (_, i) => `tag${i}`).join(', ');
    const wbOut = parseAssistantStructuredOutput(
      [
        '<Lore_StarHarbor>',
        '星港建立于旧历三百年，由三大商团共治。',
        '</Lore_StarHarbor>',
        '【配置建议】',
        '- 触发策略：关键词触发（绿灯）',
        '- 主关键词：星港, Star Harbor',
        '- 注入位置：@D4 system',
        '- order: 120',
        '- 防递归策略：默认即可（防递归）',
        '- Sticky: 3, Cooldown: 2, Delay: 1',
        '【酒馆工具箱资料信息】',
        `- 名称：${longName}`,
        '- 类型：世界观设定',
        '- 简介：简要介绍星港。',
        `- 标签：${manyTags}`,
        '- 描述：详细说明。',
      ].join('\n'),
      'worldbook_toolbox',
    );
    expect(wbOut?.parserId).toBe('worldbook_toolbox');
    if (wbOut?.parserId === 'worldbook_toolbox') {
      expect(wbOut.ambiguousBoundaries).toBe(false);
      expect(wbOut.entries).toHaveLength(1);
      const entry = wbOut.entries[0];
      expect(entry.fields.constant).toBe(false);
      expect(entry.fields.key).toEqual(['星港', 'Star Harbor']);
      expect(entry.fields.position).toBe(4);
      expect(entry.fields.depth).toBe(4);
      expect(entry.fields.order).toBe(120);
      expect(entry.fields.sticky).toBe(3);
      expect(entry.fields.cooldown).toBe(2);
      expect(entry.fields.delay).toBe(1);
      expect(entry.fields.preventRecursion).toBe(true);
      expect(entry.fields.excludeRecursion).toBe(true);
      expect(entry.warnings.some((w) => w.includes('防递归'))).toBe(true);
      expect(wbOut.toolboxCard?.warnings.some((w) => w.field === 'name')).toBe(true);
      expect(wbOut.toolboxCard?.warnings.some((w) => w.field === 'tags')).toBe(true);
    }

    // 4. Ambiguous / unclosed XML block boundary degrades cleanly to copy-only
    const ambiguous = parseAssistantStructuredOutput(
      '<Lore_Broken>\n正文未闭合\n【配置建议】\n常驻',
      'worldbook_toolbox',
    );
    expect(ambiguous?.parserId).toBe('worldbook_toolbox');
    if (ambiguous?.parserId === 'worldbook_toolbox') {
      expect(ambiguous.ambiguousBoundaries).toBe(true);
      expect(ambiguous.entries).toHaveLength(0);
    }
  });

  it('converges UI tabs/collapse on unbound threads without overwriting uiPrefs, falls back on mobile, and preserves audition escape hatch', async () => {
    // 1. Desktop dual-pane test
    const originalMatchMedia = window.matchMedia;
    let mobileMatches = false;
    const listeners = new Set<(ev: MediaQueryListEvent) => void>();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: mobileMatches,
      media: query,
      addEventListener: (_: string, cb: (ev: MediaQueryListEvent) => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: (ev: MediaQueryListEvent) => void) => listeners.delete(cb),
    })) as unknown as typeof window.matchMedia;

    const storage = createMemoryStorage();
    const store = createWorkbenchStore({
      storageFactory: () => storage,
      channel: makeMockChannel([]),
    });
    await store.initialize();
    store.setLayoutMode('full');
    store.updateUiPrefs({ collapsedPane: 'none' });

    // Simulate active audition bookmark while switching to an unbound thread
    store.auditionReturnBookmark.value = {
      kind: 'home',
      targetAvatar: 'AuditionHero.png',
    };

    const hostEl = document.createElement('div');
    document.body.appendChild(hostEl);
    const app = createApp(WorkbenchApp, { store });
    app.mount(hostEl);
    await flushUi();

    // Card mode: all 5 right tabs visible, right pane expanded
    expect(hostEl.textContent).toContain('🗂️ 资产');
    expect(hostEl.textContent).toContain('🧪 试演');
    expect(store.uiPrefs.collapsedPane).toBe('none');

    // Switch to image_prompt (`unbound`) thread
    const cardThreadId = store.activeThread.value.id;
    await store.createThread('纯生图对话', { profileId: BUILTIN_IMAGE_PROMPT_PROFILE_ID });
    await flushUi();

    // Unbound mode hides card-only tabs, collapses right pane temporarily WITHOUT mutating persisted uiPrefs.collapsedPane!
    expect(hostEl.textContent).not.toContain('🗂️ 资产');
    expect(hostEl.textContent).not.toContain('👁️ 预览');
    expect(store.uiPrefs.collapsedPane).toBe('none');
    expect(hostEl.textContent).toContain('展开工作区');
    // Audition escape-hatch notice MUST remain visible even though `试演` tab is hidden!
    expect(hostEl.textContent).toContain('退出试演并恢复原聊');
    expect(hostEl.textContent).toContain('本地引导 · 零 Token');

    // Switch back to card thread -> dual-pane split automatically restored!
    await store.selectThread(cardThreadId);
    await flushUi();
    expect(hostEl.textContent).toContain('🗂️ 资产');
    expect(hostEl.textContent).toContain('专注对话');

    // Mobile fallback check: switch to mobile viewport, open `资产` tab, then switch to unbound thread -> auto-returns to `对话`
    mobileMatches = true;
    listeners.forEach((cb) => cb({ matches: true } as MediaQueryListEvent));
    await flushUi();
    const assetsBtn = Array.from(hostEl.querySelectorAll('button.st-cw-tab')).find((b) =>
      b.textContent?.includes('资产'),
    ) as HTMLButtonElement | undefined;
    assetsBtn?.click();
    await flushUi();

    const unboundId = store.threadsIndex.threads.find(
      (t) => t.profileId === BUILTIN_IMAGE_PROMPT_PROFILE_ID,
    )?.id;
    expect(unboundId).toBeTruthy();
    await store.selectThread(unboundId!);
    await flushUi();
    const activeTab = hostEl.querySelector('button.st-cw-tab--active');
    expect(activeTab?.textContent).toContain('对话');

    app.unmount();
    window.matchMedia = originalMatchMedia;
    await store.dispose();
  });

  it('MessageItem renders inline reasoning and image_prompt cards while editing preserves raw content verbatim', async () => {
    const rawMsg: WorkbenchMessage = {
      id: 'msg_1',
      role: 'assistant',
      content:
        '<think>内部思考内容</think>\n【模式】Txt2Img\n【正面提示词】\n```text\n1girl, starry sky\n```\n【负面提示词】\n无',
      createdAt: 1,
      status: 'done',
    };

    const hostEl = document.createElement('div');
    document.body.appendChild(hostEl);
    const editedEvents: Array<{ id: string; content: string }> = [];
    const app = createApp(MessageItem, {
      message: rawMsg,
      isBusy: false,
      hasBoundCard: false,
      bindingKind: 'unbound',
      outputParserId: 'image_prompt',
      onEdit: (id: string, content: string) => editedEvents.push({ id, content }),
    });
    app.mount(hostEl);
    await flushUi();

    // Reasoning extracted to top drawer, image_prompt card rendered
    expect(hostEl.querySelector('details.st-cw-reasoning')?.textContent).toContain('内部思考内容');
    expect(hostEl.textContent).toContain('生图提示词分块');
    expect(hostEl.textContent).toContain('1girl, starry sky');
    expect(hostEl.textContent).toContain('无负面提示词');

    // Open overflow menu -> click edit -> verify textarea contains 100% raw `message.content` (including `<think>`)
    const menuTrigger = hostEl.querySelector('button[aria-label="更多消息操作"]') as HTMLButtonElement;
    menuTrigger.click();
    await flushUi();
    const editBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('编辑消息'),
    ) as HTMLButtonElement | undefined;
    expect(editBtn).toBeTruthy();
    // Card-only actions must be hidden in unbound mode
    const organizeBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('整理为提案'),
    );
    expect(organizeBtn).toBeUndefined();

    editBtn!.click();
    await flushUi();
    const textarea = hostEl.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe(rawMsg.content);

    const saveBtn = Array.from(hostEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('保存修改'),
    ) as HTMLButtonElement;
    saveBtn.click();
    await flushUi();
    expect(editedEvents).toEqual([{ id: 'msg_1', content: rawMsg.content }]);

    app.unmount();
  });

  it('converges Settings sub-tabs and PromptPreviewDrawer global pack switches by active task profile mode', async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: false,
      media: '(max-width: 1023px)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const storage = createMemoryStorage();
    const store = createWorkbenchStore({
      storageFactory: () => storage,
      presetSync: new HostPresetSync({ getContext: () => null }),
    });
    await store.initialize();
    store.setLayoutMode('full');

    const hostEl = document.createElement('div');
    document.body.appendChild(hostEl);
    const app = createApp(WorkbenchApp, { store });
    app.mount(hostEl);
    await flushUi();

    // Open Settings tab in default character_card mode -> all 8 config sub-tabs visible, zero hidden toggle
    const clickRightTab = (label: string) => {
      const btn = Array.from(hostEl.querySelectorAll('nav[aria-label="右侧工作面板导航"] button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement | undefined;
      expect(btn).toBeTruthy();
      btn!.click();
    };
    const getConfigSubTabLabels = () =>
      Array.from(hostEl.querySelectorAll('nav[aria-label="设置子面板"] button.st-cw-subtab')).map((b) =>
        (b.textContent ?? '').trim(),
      );

    clickRightTab('设置');
    await flushUi();
    const cardConfigLabels = getConfigSubTabLabels();
    expect(cardConfigLabels.some((t) => t.includes('积木'))).toBe(true);
    expect(cardConfigLabels.some((t) => t.includes('配方'))).toBe(true);
    expect(cardConfigLabels.some((t) => t.includes('手册'))).toBe(true);
    expect(cardConfigLabels.some((t) => t.includes('草稿'))).toBe(true);

    // Select '积木' sub-tab, then create a standalone_worldbook thread -> hides 积木/配方/草稿, keeps 手册, falls back from 积木 to 模式
    const packsSubTab = Array.from(hostEl.querySelectorAll('nav[aria-label="设置子面板"] button.st-cw-subtab')).find(
      (b) => b.textContent?.includes('积木'),
    ) as HTMLButtonElement;
    packsSubTab.click();
    await flushUi();

    await store.createThread(undefined, { profileId: BUILTIN_WORLDBOOK_PROFILE_ID });
    await flushUi();
    clickRightTab('设置');
    await flushUi();

    const wbConfigLabels = getConfigSubTabLabels();
    expect(wbConfigLabels.some((t) => t.includes('模式'))).toBe(true);
    expect(wbConfigLabels.some((t) => t.includes('预设条目'))).toBe(true);
    expect(wbConfigLabels.some((t) => t.includes('手册'))).toBe(true);
    expect(wbConfigLabels.some((t) => t.includes('兼容与预算'))).toBe(true);
    expect(wbConfigLabels.some((t) => t.includes('存储与备份'))).toBe(true);
    expect(wbConfigLabels.some((t) => t.includes('积木'))).toBe(false);
    expect(wbConfigLabels.some((t) => t.includes('配方'))).toBe(false);
    expect(wbConfigLabels.some((t) => t.includes('草稿'))).toBe(false);
    const activeWbSubTab = hostEl.querySelector('nav[aria-label="设置子面板"] button.st-cw-subtab--active');
    expect(activeWbSubTab?.textContent).toContain('模式');

    // Create unbound (image prompt) thread -> expand right pane -> only 4 core config sub-tabs visible (手册 also hidden)
    await store.createThread(undefined, { profileId: BUILTIN_IMAGE_PROMPT_PROFILE_ID });
    await flushUi();
    const expandBtn = Array.from(hostEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('展开工作区'),
    ) as HTMLButtonElement | undefined;
    expect(expandBtn).toBeTruthy();
    expandBtn!.click();
    await flushUi();

    const imgConfigLabels = getConfigSubTabLabels();
    expect(imgConfigLabels).toHaveLength(4);
    expect(imgConfigLabels.some((t) => t.includes('手册'))).toBe(false);
    expect(imgConfigLabels.some((t) => t.includes('积木'))).toBe(false);

    // Optional '更多设置 (+4)' toggle expands isolated settings cleanly on demand
    const moreBtn = Array.from(hostEl.querySelectorAll('nav[aria-label="设置子面板"] button')).find((b) =>
      b.textContent?.includes('更多设置 (+4)'),
    ) as HTMLButtonElement | undefined;
    expect(moreBtn).toBeTruthy();
    moreBtn!.click();
    await flushUi();
    expect(getConfigSubTabLabels()).toHaveLength(8);

    // PromptPreviewDrawer hides global pack toggle chips when inheritGlobalCardContext is false
    const drawerHost = document.createElement('div');
    document.body.appendChild(drawerHost);
    const drawerApp = createApp(PromptPreviewDrawer, { store });
    drawerApp.mount(drawerHost);
    await flushUi();
    const toggleBtn = drawerHost.querySelector('button.st-cw-summary-bar') as HTMLButtonElement;
    toggleBtn.click();
    await flushUi();
    expect(drawerHost.textContent).toContain('当前任务模式已隔离全局写卡积木');
    expect(drawerHost.textContent).not.toContain('管理积木');
    drawerApp.unmount();

    app.unmount();
    window.matchMedia = originalMatchMedia;
    await store.dispose();
  });
});
