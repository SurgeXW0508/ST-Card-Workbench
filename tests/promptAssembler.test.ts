import { describe, expect, it } from 'vitest';
import type {
  PresetLensProfile,
  PresetSnapshot,
  PromptPack,
  WorkbenchMessage,
} from '@/types';
import {
  classifyPresetPrompts,
  getEnabledNonPlaceholderPromptIds,
  PRESET_PLACEHOLDER_IDS,
} from '@/domain/presetLens';
import { assembleOrderedPrompts, estimateTokens } from '@/domain/promptAssembler';
import { parseMessageSegments } from '@/domain/messageParser';

function createSamplePreset(): PresetSnapshot {
  return {
    name: 'Mock-Preset-A',
    prompts: [
      { id: 'main', name: 'Main System', enabled: true, role: 'system', position: { type: 'relative' }, content: 'MAIN_PROMPT' },
      { id: 'worldInfoBefore', name: 'WI Before', enabled: true, role: 'system', content: 'SHOULD_BE_EXCLUDED' },
      { id: 'charDescription', name: 'Char Desc', enabled: true, role: 'system', content: 'SHOULD_BE_EXCLUDED' },
      { id: 'personaDescription', name: 'Persona', enabled: true, role: 'system', content: 'SHOULD_BE_EXCLUDED' },
      { id: 'charPersonality', name: 'Personality', enabled: true, role: 'system', content: 'SHOULD_BE_EXCLUDED' },
      { id: 'scenario', name: 'Scenario', enabled: true, role: 'system', content: 'SHOULD_BE_EXCLUDED' },
      { id: 'worldInfoAfter', name: 'WI After', enabled: true, role: 'system', content: 'SHOULD_BE_EXCLUDED' },
      { id: 'dialogueExamples', name: 'Examples', enabled: true, role: 'system', content: 'SHOULD_BE_EXCLUDED' },
      { id: 'custom_pre', name: 'Pre Style Guide', enabled: false, role: 'system', position: { type: 'relative' }, content: 'CUSTOM_PRE_PROMPT' },
      { id: 'in_chat_d0_late', name: 'Anti-Truncate Late', enabled: true, role: 'system', position: { type: 'in_chat', depth: 0, order: 200 }, content: 'IN_CHAT_D0_O200' },
      { id: 'in_chat_d2', name: 'Mid Depth Reminder', enabled: true, role: 'system', position: { type: 'in_chat', depth: 2, order: 10 }, content: 'IN_CHAT_D2_O10' },
      { id: 'chatHistory', name: 'Chat History', enabled: true },
      { id: 'jailbreak', name: 'Post-History Note', enabled: true, role: 'system', position: { type: 'relative' }, content: 'POST_HISTORY_RELATIVE' },
      { id: 'in_chat_d0_early', name: 'Anti-Truncate Early', enabled: true, role: 'assistant', position: { type: 'in_chat', depth: 0, order: 50 }, content: 'IN_CHAT_D0_O50' },
      { id: 'empty_selected', name: 'Empty Custom', enabled: true, role: 'system', position: { type: 'relative' }, content: '   ' },
    ],
  };
}

function makePack(overrides: Partial<PromptPack> & Pick<PromptPack, 'id' | 'name' | 'placement' | 'content'>): PromptPack {
  return {
    category: 'Test',
    enabled: true,
    order: 10,
    role: 'system',
    quickPrompts: [],
    updatedAt: 1,
    ...overrides,
  };
}

describe('presetLens classification', () => {
  it('excludes all 8 SillyTavern placeholder IDs from the Preset Lens checklist', () => {
    const classified = classifyPresetPrompts(createSamplePreset());
    const ids = classified.checklistEntries.map((e) => e.id);

    for (const placeholder of PRESET_PLACEHOLDER_IDS) {
      expect(ids).not.toContain(placeholder);
    }
    expect(ids).toEqual([
      'main',
      'custom_pre',
      'in_chat_d0_late',
      'in_chat_d2',
      'jailbreak',
      'in_chat_d0_early',
      'empty_selected',
    ]);
  });

  it('splits pre-history vs post-history around chatHistory and sorts in_chat by depth desc then order asc', () => {
    const classified = classifyPresetPrompts(createSamplePreset());

    expect(classified.preHistory.map((e) => e.id)).toEqual([
      'main',
      'custom_pre',
    ]);
    expect(classified.postHistory.map((e) => e.id)).toEqual([
      'jailbreak',
      'empty_selected',
      'in_chat_d2',
      'in_chat_d0_early',
      'in_chat_d0_late',
    ]);
  });

  it('returns only enabled non-placeholder prompt IDs for bulk selection helper', () => {
    const enabledIds = getEnabledNonPlaceholderPromptIds(createSamplePreset());
    expect(enabledIds).toContain('main');
    expect(enabledIds).toContain('jailbreak');
    expect(enabledIds).not.toContain('custom_pre');
    expect(enabledIds).not.toContain('chatHistory');
    expect(enabledIds).not.toContain('charDescription');
  });
});

describe('assembleOrderedPrompts', () => {
  it('assembles all 7 slots in strict deterministic order without duplicating the user message', () => {
    const preset = createSamplePreset();
    const lensProfile: PresetLensProfile = {
      presetName: preset.name,
      selectedPromptIds: [
        'main',
        'custom_pre',
        'jailbreak',
        'in_chat_d0_late',
        'in_chat_d2',
        'in_chat_d0_early',
        'empty_selected',
      ],
      updatedAt: 100,
    };

    const packs: PromptPack[] = [
      makePack({ id: 'p_before_2', name: 'Before #2', placement: 'before_history', order: 20, content: 'PACK_BEFORE_2' }),
      makePack({ id: 'p_before_1', name: 'Before #1', placement: 'before_history', order: 10, content: 'PACK_BEFORE_1' }),
      makePack({ id: 'p_before_off', name: 'Disabled Pack', placement: 'before_history', enabled: false, order: 1, content: 'SHOULD_NOT_APPEAR' }),
      makePack({ id: 'p_after_2', name: 'After #2', placement: 'after_history', order: 30, content: 'PACK_AFTER_2' }),
      makePack({ id: 'p_after_1', name: 'After #1', placement: 'after_history', order: 5, content: 'PACK_AFTER_1' }),
      makePack({ id: 'p_post_2', name: 'Post #2', placement: 'post_user', order: 50, role: 'user', content: 'PACK_POST_2' }),
      makePack({ id: 'p_post_1', name: 'Post #1', placement: 'post_user', order: 10, role: 'system', content: 'PACK_POST_1' }),
    ];

    const history: WorkbenchMessage[] = [
      { id: 'm1', role: 'user', content: 'Hi Alice, let us brainstorm.', createdAt: 1, status: 'done' },
      { id: 'm2', role: 'assistant', content: 'Sure! What archetype do you prefer?', createdAt: 2, status: 'done' },
      { id: 'm3', role: 'assistant', content: 'Failed placeholder', createdAt: 3, status: 'error', errorMessage: 'timeout' },
      { id: 'm4', role: 'assistant', content: '   ', createdAt: 4, status: 'done' },
      { id: 'm5', role: 'assistant', content: 'Streaming partial', createdAt: 5, status: 'streaming' },
      { id: 'm6', role: 'assistant', content: 'Partial stopped reply kept by user', createdAt: 6, status: 'stopped' },
    ];

    const result = assembleOrderedPrompts({
      presetSnapshot: preset,
      lensProfile,
      promptPacks: packs,
      threadHistory: history,
      currentUserInput: 'Draft a detective card for Alice.',
    });

    expect(result.orderedPrompts).toEqual([
      // 1. Preset Pre-History
      { role: 'system', content: 'MAIN_PROMPT' },
      { role: 'system', content: 'CUSTOM_PRE_PROMPT' },
      // 2. before_history Prompt Packs (sorted by order asc)
      { role: 'system', content: 'PACK_BEFORE_1' },
      { role: 'system', content: 'PACK_BEFORE_2' },
      // 3. Completed Thread History (omitting errored, empty, streaming)
      { role: 'user', content: 'Hi Alice, let us brainstorm.' },
      { role: 'assistant', content: 'Sure! What archetype do you prefer?' },
      { role: 'assistant', content: 'Partial stopped reply kept by user' },
      // 4. after_history Prompt Packs (sorted by order asc)
      { role: 'system', content: 'PACK_AFTER_1' },
      { role: 'system', content: 'PACK_AFTER_2' },
      // 5. Current User Input (once, never duplicated)
      { role: 'user', content: 'Draft a detective card for Alice.' },
      // 6. Preset Post-History / Tail Prompts (relative post-history, then in_chat depth desc -> order asc)
      { role: 'system', content: 'POST_HISTORY_RELATIVE' },
      { role: 'system', content: 'IN_CHAT_D2_O10' },
      { role: 'assistant', content: 'IN_CHAT_D0_O50' },
      { role: 'system', content: 'IN_CHAT_D0_O200' },
      // 7. post_user Prompt Packs (sorted by order asc)
      { role: 'system', content: 'PACK_POST_1' },
      { role: 'user', content: 'PACK_POST_2' },
    ]);

    const userInputOccurrences = result.orderedPrompts.filter(
      (p) => p.content === 'Draft a detective card for Alice.',
    );
    expect(userInputOccurrences).toHaveLength(1);
    expect(result.items).toHaveLength(result.orderedPrompts.length);
    expect(result.totalChars).toBeGreaterThan(0);
    expect(result.estimatedTokens).toBeGreaterThan(0);
  });

  it('defaults to selecting zero preset entries when no lensProfile exists yet', () => {
    const result = assembleOrderedPrompts({
      presetSnapshot: createSamplePreset(),
      lensProfile: null,
      promptPacks: [
        makePack({ id: 'p1', name: 'Only Pack', placement: 'before_history', content: 'PACK_ONLY' }),
      ],
      threadHistory: [],
      currentUserInput: 'Hello Alice',
    });

    expect(result.orderedPrompts).toEqual([
      { role: 'system', content: 'PACK_ONLY' },
      { role: 'user', content: 'Hello Alice' },
    ]);
  });

  it('omits currentUserInput slot when input is blank or whitespace', () => {
    const result = assembleOrderedPrompts({
      presetSnapshot: null,
      lensProfile: null,
      promptPacks: [
        makePack({ id: 'p1', name: 'Before', placement: 'before_history', content: 'SYS' }),
      ],
      threadHistory: [],
      currentUserInput: '   \n\t  ',
    });

    expect(result.orderedPrompts).toEqual([{ role: 'system', content: 'SYS' }]);
  });

  it('handles presets missing a chatHistory anchor by keeping relative prompts pre-history and in_chat post-history', () => {
    const noHistoryPreset: PresetSnapshot = {
      name: 'No-History-Anchor',
      prompts: [
        { id: 'main', name: 'Main', enabled: true, role: 'system', position: { type: 'relative' }, content: 'MAIN' },
        { id: 'tail', name: 'Tail', enabled: true, role: 'system', position: { type: 'in_chat', depth: 0, order: 1 }, content: 'TAIL' },
      ],
    };

    const result = assembleOrderedPrompts({
      presetSnapshot: noHistoryPreset,
      lensProfile: { presetName: noHistoryPreset.name, selectedPromptIds: ['main', 'tail'], updatedAt: 1 },
      promptPacks: [],
      threadHistory: [],
      currentUserInput: 'Prompt',
    });

    expect(result.orderedPrompts).toEqual([
      { role: 'system', content: 'MAIN' },
      { role: 'user', content: 'Prompt' },
      { role: 'system', content: 'TAIL' },
    ]);
  });
});

describe('estimateTokens & parseMessageSegments', () => {
  it('estimates tokens deterministically for mixed CJK and Latin text', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('Hello world')).toBeGreaterThan(0);
    expect(estimateTokens('你好，世界书设定规范')).toBeGreaterThan(estimateTokens('Hi'));
  });

  it('splits fenced code blocks safely for template rendering', () => {
    const segments = parseMessageSegments('Intro\n```json\n{"name":"Alice"}\n```\nOutro');
    expect(segments).toEqual([
      { type: 'text', content: 'Intro\n' },
      { type: 'code', lang: 'json', content: '{"name":"Alice"}' },
      { type: 'text', content: '\nOutro' },
    ]);
  });
});
