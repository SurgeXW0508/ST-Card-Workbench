import type { PresetPrompt, PresetSnapshot, PromptRole } from '@/types';

export const PRESET_PLACEHOLDER_IDS = new Set<string>([
  'worldInfoBefore',
  'personaDescription',
  'charDescription',
  'charPersonality',
  'scenario',
  'worldInfoAfter',
  'dialogueExamples',
  'chatHistory',
]);

export type PresetLensBucket = 'pre_history' | 'post_history';

export interface PresetLensEntry {
  id: string;
  name: string;
  role: PromptRole;
  originalEnabled: boolean;
  content: string;
  charCount: number;
  originalIndex: number;
  bucket: PresetLensBucket;
  isInChat: boolean;
  inChatDepth?: number;
  inChatOrder?: number;
  placementLabel: string;
}

export interface ClassifiedPresetSnapshot {
  presetName: string;
  chatHistoryIndex: number;
  /** Non-placeholder prompts in their original preset array order for UI checklists */
  checklistEntries: PresetLensEntry[];
  /** Selected-candidate prompts before chatHistory (relative position only), in preset order */
  preHistory: PresetLensEntry[];
  /** Selected-candidate prompts after chatHistory or positioned in_chat, in assembly order */
  postHistory: PresetLensEntry[];
}

export function isPlaceholderPromptId(id: string): boolean {
  return PRESET_PLACEHOLDER_IDS.has(id);
}

function normalizeRole(role?: string): PromptRole {
  if (role === 'user' || role === 'assistant' || role === 'system') {
    return role;
  }
  return 'system';
}

export function classifyPresetPrompts(
  snapshot: PresetSnapshot | null | undefined,
): ClassifiedPresetSnapshot {
  if (!snapshot || !Array.isArray(snapshot.prompts)) {
    return {
      presetName: snapshot?.name ?? '',
      chatHistoryIndex: -1,
      checklistEntries: [],
      preHistory: [],
      postHistory: [],
    };
  }

  const prompts = snapshot.prompts;
  const chatHistoryIndex = prompts.findIndex((p) => p?.id === 'chatHistory');

  const checklistEntries: PresetLensEntry[] = [];
  const preHistory: PresetLensEntry[] = [];
  const relativePostHistory: PresetLensEntry[] = [];
  const inChatEntries: PresetLensEntry[] = [];

  prompts.forEach((rawPrompt: PresetPrompt, index: number) => {
    if (!rawPrompt || typeof rawPrompt.id !== 'string' || !rawPrompt.id) {
      return;
    }
    if (isPlaceholderPromptId(rawPrompt.id)) {
      return;
    }

    const content = typeof rawPrompt.content === 'string' ? rawPrompt.content : '';
    const isInChat = rawPrompt.position?.type === 'in_chat';
    const inChatDepth = isInChat && rawPrompt.position?.type === 'in_chat'
      ? Number(rawPrompt.position.depth ?? 0)
      : undefined;
    const inChatOrder = isInChat && rawPrompt.position?.type === 'in_chat'
      ? Number(rawPrompt.position.order ?? 100)
      : undefined;

    const isAfterHistory = chatHistoryIndex >= 0 && index > chatHistoryIndex;
    const bucket: PresetLensBucket = isInChat || isAfterHistory ? 'post_history' : 'pre_history';

    let placementLabel: string;
    if (isInChat) {
      placementLabel = `In-Chat (depth ${inChatDepth}, order ${inChatOrder})`;
    } else if (bucket === 'post_history') {
      placementLabel = 'Post-History';
    } else {
      placementLabel = 'Pre-History';
    }

    const entry: PresetLensEntry = {
      id: rawPrompt.id,
      name: rawPrompt.name || rawPrompt.id,
      role: normalizeRole(rawPrompt.role),
      originalEnabled: Boolean(rawPrompt.enabled),
      content,
      charCount: content.length,
      originalIndex: index,
      bucket,
      isInChat,
      inChatDepth,
      inChatOrder,
      placementLabel,
    };

    checklistEntries.push(entry);

    if (isInChat) {
      inChatEntries.push(entry);
    } else if (bucket === 'post_history') {
      relativePostHistory.push(entry);
    } else {
      preHistory.push(entry);
    }
  });

  // Sort in_chat prompts by descending depth, then ascending order, then original preset index.
  inChatEntries.sort((a, b) => {
    const depthDiff = (b.inChatDepth ?? 0) - (a.inChatDepth ?? 0);
    if (depthDiff !== 0) return depthDiff;
    const orderDiff = (a.inChatOrder ?? 100) - (b.inChatOrder ?? 100);
    if (orderDiff !== 0) return orderDiff;
    return a.originalIndex - b.originalIndex;
  });

  const postHistory = [...relativePostHistory, ...inChatEntries];

  return {
    presetName: snapshot.name,
    chatHistoryIndex,
    checklistEntries,
    preHistory,
    postHistory,
  };
}

export function getEnabledNonPlaceholderPromptIds(
  snapshot: PresetSnapshot | null | undefined,
): string[] {
  const classified = classifyPresetPrompts(snapshot);
  return classified.checklistEntries
    .filter((entry) => entry.originalEnabled)
    .map((entry) => entry.id);
}
