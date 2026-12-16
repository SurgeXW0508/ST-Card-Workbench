<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { CompatLevel, StagingDiffItem, TaskProfile, ThreadSummary, WorkbenchMessage } from '@/types';
import { applyTextEdit, computeDiffShrinkWarning } from '@/domain/diffEngine';
import type { ParsedWorldbookEntryBlock } from '@/domain/outputParsers';
import { isReadResultFoldedInContext } from '@/domain/promptAssembler';
import { BINDING_KIND_LABELS, BUILTIN_CARD_PROFILE_ID } from '@/domain/taskProfiles';
import type { ActiveQuickPromptChip, WorkbenchStore } from '@/state/workbenchStore';
import ContextOverflowPanel from './ContextOverflowPanel.vue';
import MessageItem from './MessageItem.vue';
import PromptPreviewDrawer from './PromptPreviewDrawer.vue';
import ActionMenu, { type ActionMenuItem } from './shared/ActionMenu.vue';
import NoticeStack, { type NoticeStackItem } from './shared/NoticeStack.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WideModal from './shared/WideModal.vue';

const QuickPromptManagerModal = defineAsyncComponent(
  () => import('./QuickPromptManagerModal.vue'),
);
const BlueprintsPane = defineAsyncComponent(
  () => import('./BlueprintsPane.vue'),
);
const AssetExcerptModal = defineAsyncComponent(
  () => import('./AssetExcerptModal.vue'),
);

const props = defineProps<{
  store: WorkbenchStore;
  guardUnsaved?: (action: () => void | Promise<void>) => void;
}>();

const emit = defineEmits<{
  (e: 'open-preset-tab'): void;
  (e: 'open-packs-tab'): void;
  (e: 'open-blueprints-tab'): void;
  (e: 'open-manuals-tab'): void;
  (e: 'open-scratchpad-tab'): void;
  (e: 'open-compat-tab'): void;
  (e: 'open-profiles-tab'): void;
  (e: 'open-diff-tab'): void;
  (e: 'open-assets-tab'): void;
  (e: 'open-card-picker'): void;
  (e: 'open-standalone-wb-picker', hint?: string): void;
}>();

const messagesEl = ref<HTMLElement | null>(null);
const composerEl = ref<HTMLTextAreaElement | null>(null);
const docFileInputEl = ref<HTMLInputElement | null>(null);
const imageFileInputEl = ref<HTMLInputElement | null>(null);
const capsulesStripEl = ref<HTMLElement | null>(null);

const showQuickPromptManager = ref(false);
const showBlueprintManager = ref(false);
const showAssetExcerptModal = ref(false);

const isRenamingThread = ref(false);
const renameDraft = ref('');
const repairProfileSelection = ref('');
const repairFeedback = ref<string | null>(null);

const profileState = computed(() => props.store.threadProfileState.value);
const activeProfile = computed(() => props.store.activeTaskProfile.value);
const isProfileBlocked = computed(() => profileState.value.status !== 'ok');
const isCardMode = computed(() => profileState.value.bindingKind === 'character_card');
const isStandaloneWbMode = computed(
  () => profileState.value.bindingKind === 'standalone_worldbook',
);
const hasLoadedStandaloneWb = computed(
  () => props.store.standaloneWorldbookAsset.value?.status === 'loaded',
);
const currentEnvelopeOptions = computed(() =>
  props.store.getHostEnvelopeOptions(activeProfile.value),
);

const newThreadMenuItems = computed<ActionMenuItem[]>(() => {
  const items: ActionMenuItem[] = props.store.taskProfiles.value.map((p: TaskProfile) => {
    const icon =
      p.bindingKind === 'character_card'
        ? '🃏'
        : p.bindingKind === 'standalone_worldbook'
          ? '📚'
          : '✨';
    return {
      id: `new:${p.id}`,
      label: `${icon} ${p.name}${p.badge ? ` (${p.badge})` : ''}`,
      title: p.description || BINDING_KIND_LABELS[p.bindingKind],
    };
  });
  items.push({
    id: 'manage_profiles',
    label: '⚙️ 管理任务模式…',
    separatorBefore: true,
  });
  return items;
});

const compatibleRepairProfiles = computed(() => {
  const targetKind = profileState.value.inferredBindingKind;
  return props.store.taskProfiles.value.filter((p) => p.bindingKind === targetKind);
});

watch(
  compatibleRepairProfiles,
  (list) => {
    if (list.length > 0 && !list.some((p) => p.id === repairProfileSelection.value)) {
      repairProfileSelection.value = list[0].id;
    } else if (list.length === 0) {
      repairProfileSelection.value = '';
    }
  },
  { immediate: true },
);

function formatThreadOptionLabel(thread: ThreadSummary): string {
  const profId = thread.profileId?.trim() || BUILTIN_CARD_PROFILE_ID;
  const prof = props.store.taskProfiles.value.find((p) => p.id === profId);
  const modeTag =
    profId === BUILTIN_CARD_PROFILE_ID
      ? ''
      : prof
        ? `[${prof.badge || prof.name}] `
        : '[⚠️模式缺失] ';
  const assetTag = thread.boundCardName
    ? `[🃏 ${thread.boundCardName}] `
    : thread.boundWorldbookName
      ? `[📚 ${thread.boundWorldbookName}] `
      : '';
  return `${modeTag}${assetTag}${thread.title} (${thread.messageCount})`;
}

function handleNewThreadMenuSelect(id: string): void {
  if (id === 'manage_profiles') {
    emit('open-profiles-tab');
    return;
  }
  if (id.startsWith('new:')) {
    const profileId = id.slice(4);
    handleCreateThread(profileId);
  }
}

async function handleRepairBindProfile(): Promise<void> {
  if (!repairProfileSelection.value) return;
  repairFeedback.value = null;
  const res = await props.store.repairThreadBindProfile(repairProfileSelection.value);
  if (!res.ok) {
    repairFeedback.value = res.error ?? '绑定模式失败。';
  }
}

async function handleRepairCreateMatchingProfile(): Promise<void> {
  repairFeedback.value = null;
  const res = await props.store.repairThreadCreateMatchingProfile();
  if (!res.ok) {
    repairFeedback.value = res.error ?? '新建匹配模式失败。';
  }
}

async function handleRepairClearConflict(keep: 'card' | 'worldbook' | 'none'): Promise<void> {
  repairFeedback.value = null;
  const res = await props.store.repairThreadClearBindingConflict(keep);
  if (!res.ok) {
    repairFeedback.value = res.error ?? '清理冲突失败。';
  }
}

const isDragOver = ref(false);
let dragDepth = 0;
const { isParsingAttachment, attachmentError } = props.store;
const bubbleApplyFeedback = reactive<
  Record<string, { type: 'info' | 'warn' | 'danger'; text: string }>
>({});

const COMPAT_LABELS: Record<CompatLevel, string> = {
  isolated: '隔离',
  standard: '标准',
  full: '完整',
};

const chatNotices = computed<NoticeStackItem[]>(() => {
  const list: NoticeStackItem[] = [];
  if (props.store.threadActionError.value) {
    list.push({
      id: 'thread-action-error',
      level: 'danger',
      priority: 0,
      message: props.store.threadActionError.value,
      dismissible: true,
      onDismiss: () => {
        props.store.threadActionError.value = null;
      },
    });
  }
  if (!props.store.generationAvailable.value) {
    list.push({
      id: 'gen-unavailable',
      level: 'warn',
      priority: 1,
      message: `当前连接不可用于写卡生成：${props.store.generationUnavailableReason.value ?? ''}`,
      actions: [
        {
          label: '重新检测',
          onClick: () => props.store.refreshHostPresets(),
        },
      ],
    });
  }
  if (props.store.missingNamedPreset.value) {
    list.push({
      id: 'missing-preset',
      level: 'warn',
      priority: 2,
      message: `指定的预设「${props.store.missingNamedPreset.value}」不存在（已清除旧快照，发送前请切换有效预设）。`,
      actions: [
        {
          label: '管理预设',
          onClick: () => emit('open-preset-tab'),
        },
      ],
    });
  }
  if (props.store.boundAssetBlockReason.value && props.store.threadReadError.value === null) {
    list.push({
      id: 'bound-asset-gate',
      level: props.store.assetLoading.value ? 'info' : 'warn',
      priority: 3,
      message: props.store.boundAssetBlockReason.value,
      actions:
        !props.store.assetLoading.value && !props.store.isWritingAsset.value
          ? [
              {
                label: '重试加载',
                onClick: () => void props.store.loadBoundAssetForActiveThread({ ensureBaseline: true }),
              },
            ]
          : undefined,
    });
  }
  return list;
});

function itemHasShrinkWarning(item: StagingDiffItem): boolean {
  const op = item.op;
  if (
    op.kind === 'card_field_update' ||
    op.kind === 'greeting_set_main' ||
    op.kind === 'greeting_update'
  ) {
    const applied = applyTextEdit(op.expectedBefore, op.edit);
    if (!applied.ok) return false;
    return computeDiffShrinkWarning(op.expectedBefore, applied.value).isShrunk;
  }
  if (op.kind === 'worldbook_update') {
    const before = typeof op.expectedBefore.content === 'string' ? op.expectedBefore.content : '';
    if (!before) return false;
    if (op.contentEdit) {
      const applied = applyTextEdit(before, op.contentEdit);
      if (!applied.ok) return false;
      return computeDiffShrinkWarning(before, applied.value).isShrunk;
    }
    if (typeof op.fields.content === 'string') {
      return computeDiffShrinkWarning(before, op.fields.content).isShrunk;
    }
  }
  if (op.kind === 'card_script_update') {
    const before = typeof op.expectedBefore.content === 'string' ? op.expectedBefore.content : '';
    if (!before) return false;
    if (op.contentEdit) {
      const applied = applyTextEdit(before, op.contentEdit);
      if (!applied.ok) return false;
      return computeDiffShrinkWarning(before, applied.value).isShrunk;
    }
    if (typeof op.patch.content === 'string') {
      return computeDiffShrinkWarning(before, op.patch.content).isShrunk;
    }
  }
  if (op.kind === 'regex_update') {
    const before =
      typeof op.expectedBefore.replaceString === 'string' ? op.expectedBefore.replaceString : '';
    const after = typeof op.patch.replaceString === 'string' ? op.patch.replaceString : '';
    if (before && typeof op.patch.replaceString === 'string') {
      return computeDiffShrinkWarning(before, after).isShrunk;
    }
  }
  return false;
}

const linkedDiffByMessageId = computed(() => {
  const map: Record<
    string,
    {
      totalCount: number;
      pendingCount: number;
      appliedCount: number;
      conflictCount: number;
      hasShrinkWarning: boolean;
    }
  > = {};
  for (const item of props.store.stagingDiffItems.value) {
    const msgId = item.sourceMessageId;
    if (!msgId) continue;
    let entry = map[msgId];
    if (!entry) {
      entry = {
        totalCount: 0,
        pendingCount: 0,
        appliedCount: 0,
        conflictCount: 0,
        hasShrinkWarning: false,
      };
      map[msgId] = entry;
    }
    entry.totalCount += 1;
    if (item.status === 'applied') {
      entry.appliedCount += 1;
    } else {
      entry.pendingCount += 1;
      if (item.status === 'conflict') {
        entry.conflictCount += 1;
      }
      if (!entry.hasShrinkWarning && itemHasShrinkWarning(item)) {
        entry.hasShrinkWarning = true;
      }
    }
  }
  return map;
});

function isMessageReadFolded(index: number): boolean {
  return isReadResultFoldedInContext(props.store.activeThread.value.messages, index, {
    retainRecentReadTurns: props.store.effectiveRetainReadTurns.value,
  });
}

function handleBubbleQuickApply(messageId: string): void {
  runGuarded(async () => {
    delete bubbleApplyFeedback[messageId];
    const outcome = await props.store.applyDiffItemsByMessageId(messageId);
    if (outcome.status === 'ok') {
      bubbleApplyFeedback[messageId] = {
        type: 'info',
        text: `已安全写入 ${outcome.appliedIds.length} 项提案，并已自动留存写前滚动快照（随时可回滚）。`,
      };
    } else if (outcome.status === 'conflict') {
      const binding = outcome.conflicts.find((c) => c.pendingBinding);
      bubbleApplyFeedback[messageId] = {
        type: 'warn',
        text:
          binding?.reason ??
          `检测到 ${outcome.conflicts.length} 项基线冲突，已暂停写入。请点击「审阅提案」处理冲突。`,
      };
    } else if (outcome.status === 'snapshot_failed') {
      bubbleApplyFeedback[messageId] = {
        type: 'danger',
        text: `写前快照失败，已中止写入：${outcome.error}（可前往「提案」页确认是否跳过快照写入）`,
      };
    } else if (outcome.status === 'partial_failure') {
      bubbleApplyFeedback[messageId] = {
        type: 'danger',
        text: `${outcome.error}（请前往「提案」或「资产 → 快照」一键回滚）`,
      };
    } else {
      bubbleApplyFeedback[messageId] = {
        type: 'danger',
        text: outcome.error,
      };
    }
  });
}

function isImageFileCandidate(file: File): boolean {
  if (typeof file.type === 'string' && /^image\//i.test(file.type)) {
    return true;
  }
  return /\.(?:png|jpe?g|webp|gif)$/i.test(file.name ?? '');
}

function triggerDocFilePicker(): void {
  docFileInputEl.value?.click();
}

function triggerImageFilePicker(): void {
  imageFileInputEl.value?.click();
}

async function ingestSelectedFiles(files: Iterable<File>): Promise<void> {
  const all = Array.from(files);
  const imageFiles: File[] = [];
  const docFiles: File[] = [];
  for (const f of all) {
    if (isImageFileCandidate(f)) {
      imageFiles.push(f);
    } else {
      docFiles.push(f);
    }
  }
  const tasks: Promise<void>[] = [];
  if (imageFiles.length > 0) {
    tasks.push(props.store.ingestPendingImages(imageFiles));
  }
  if (docFiles.length > 0) {
    tasks.push(props.store.ingestAttachments(docFiles));
  }
  await Promise.all(tasks);
}

async function handleDocFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (files && files.length > 0) {
    await ingestSelectedFiles(files);
  }
  input.value = '';
}

async function handleImageFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (files && files.length > 0) {
    await props.store.ingestPendingImages(files);
  }
  input.value = '';
}

async function handleComposerPaste(event: ClipboardEvent): Promise<void> {
  const clipboard = event.clipboardData;
  if (!clipboard) return;
  const pastedImages: File[] = [];
  if (clipboard.items && clipboard.items.length > 0) {
    for (const item of Array.from(clipboard.items)) {
      if (item.kind === 'file' && /^image\//i.test(item.type)) {
        const file = item.getAsFile();
        if (file) pastedImages.push(file);
      }
    }
  } else if (clipboard.files && clipboard.files.length > 0) {
    for (const file of Array.from(clipboard.files)) {
      if (isImageFileCandidate(file)) pastedImages.push(file);
    }
  }
  if (pastedImages.length > 0) {
    event.preventDefault();
    await props.store.ingestPendingImages(pastedImages);
  }
}

function hasFileTransfer(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

function handleDragEnter(event: DragEvent): void {
  if (!hasFileTransfer(event)) return;
  event.preventDefault();
  dragDepth += 1;
  isDragOver.value = true;
}

function handleDragOver(event: DragEvent): void {
  if (!hasFileTransfer(event)) return;
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy';
  }
}

function handleDragLeave(event: DragEvent): void {
  if (!hasFileTransfer(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    isDragOver.value = false;
  }
}

async function handleDrop(event: DragEvent): Promise<void> {
  if (!hasFileTransfer(event)) return;
  event.preventDefault();
  dragDepth = 0;
  isDragOver.value = false;
  const files = event.dataTransfer?.files;
  if (files && files.length > 0) {
    await ingestSelectedFiles(files);
  }
}

function handleBlueprintSelectChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  props.store.setActiveThreadBlueprint(value || null);
}

function runGuarded(action: () => void | Promise<void>): void {
  if (props.guardUnsaved) {
    props.guardUnsaved(action);
  } else {
    void action();
  }
}

function scrollToBottom(force = false): void {
  const el = messagesEl.value;
  if (!el) return;
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
  if (force || distanceFromBottom < 120) {
    el.scrollTop = el.scrollHeight;
  }
}

watch(
  () => [
    props.store.activeThread.value.messages.length,
    props.store.activeThread.value.messages[props.store.activeThread.value.messages.length - 1]?.content?.length ?? 0,
  ],
  async () => {
    await nextTick();
    scrollToBottom(false);
  },
);

function startRenameThread(): void {
  renameDraft.value = props.store.activeThread.value.title;
  isRenamingThread.value = true;
}

function submitRenameThread(): void {
  if (renameDraft.value.trim()) {
    props.store.renameThread(props.store.activeThread.value.id, renameDraft.value);
  }
  isRenamingThread.value = false;
}

function handleSelectThread(event: Event): void {
  const target = event.target as HTMLSelectElement;
  const nextThreadId = target.value;
  if (props.store.hasUnsavedAssetDrafts.value) {
    target.value = props.store.threadsIndex.activeThreadId ?? props.store.activeThread.value.id;
  }
  runGuarded(async () => {
    await props.store.selectThread(nextThreadId);
    await nextTick();
    scrollToBottom(true);
  });
}

function handleCreateThread(profileId?: string): void {
  runGuarded(async () => {
    await props.store.createThread(undefined, profileId ? { profileId } : undefined);
    composerEl.value?.focus();
  });
}

async function handleDeleteThread(): Promise<void> {
  const targetId = props.store.threadsIndex.activeThreadId ?? props.store.activeThread.value.id;
  await props.store.deleteThread(targetId);
}

async function handleSend(): Promise<void> {
  const hasPayload =
    Boolean(props.store.draftInput.value.trim()) ||
    props.store.pendingAttachments.value.length > 0 ||
    props.store.pendingImages.value.length > 0;
  if (
    props.store.isGenerating.value ||
    props.store.isWritingAsset.value ||
    props.store.threadReadError.value !== null ||
    isProfileBlocked.value ||
    Boolean(props.store.boundAssetBlockReason.value) ||
    isParsingAttachment.value ||
    props.store.isProcessingImages.value ||
    !hasPayload
  ) {
    return;
  }
  scrollToBottom(true);
  await props.store.sendUserMessage();
  await nextTick();
  scrollToBottom(true);
}

const COMPOSER_MIN_HEIGHT = 36;
const COMPOSER_MAX_HEIGHT = 160;

function syncComposerHeight(): void {
  const el = composerEl.value;
  if (!el) return;
  el.style.height = 'auto';
  const next = Math.min(COMPOSER_MAX_HEIGHT, Math.max(COMPOSER_MIN_HEIGHT, el.scrollHeight));
  el.style.height = `${next}px`;
  el.style.overflowY = el.scrollHeight > COMPOSER_MAX_HEIGHT ? 'auto' : 'hidden';
}

watch(
  () => props.store.draftInput.value,
  async () => {
    await nextTick();
    syncComposerHeight();
  },
  { immediate: true },
);

onMounted(() => {
  syncComposerHeight();
});

onBeforeUnmount(() => {
  props.store.abortActiveImageIngest();
});

function handleComposerKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    void handleSend();
  }
}

const pinnedBarChips = computed<ActiveQuickPromptChip[]>(() => {
  const list = props.store.activeQuickPrompts.value;
  const cap = props.store.quickPromptMaxVisible.value;
  if (cap !== null && cap > 0 && list.length > cap) {
    return list.slice(0, cap);
  }
  return list;
});

const overflowBarChips = computed<ActiveQuickPromptChip[]>(() => {
  const list = props.store.activeQuickPrompts.value;
  const cap = props.store.quickPromptMaxVisible.value;
  if (cap !== null && cap > 0 && list.length > cap) {
    return list.slice(cap);
  }
  return [];
});

const overflowMenuItems = computed<ActionMenuItem[]>(() =>
  overflowBarChips.value.map((chip) => ({
    id: chip.key,
    label: `${chip.label} ${chip.action === 'send' ? '⚡' : '✎'}`,
    disabled:
      chip.action === 'send' &&
      (props.store.isGenerating.value ||
        props.store.isWritingAsset.value ||
        !props.store.generationAvailable.value ||
        props.store.threadReadError.value !== null ||
        isProfileBlocked.value ||
        Boolean(props.store.boundAssetBlockReason.value)),
  })),
);

function handleOverflowChipSelect(key: string): void {
  const found = overflowBarChips.value.find((c) => c.key === key);
  if (found) {
    void handleQuickPromptClick(found);
  }
}

function handleCapsulesWheel(event: WheelEvent): void {
  const el = capsulesStripEl.value;
  if (!el || el.scrollWidth <= el.clientWidth) return;
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
    event.preventDefault();
    el.scrollLeft += event.deltaY;
  }
}

async function handleQuickPromptClick(chip: ActiveQuickPromptChip): Promise<void> {
  if (chip.action === 'send') {
    if (
      props.store.isGenerating.value ||
      props.store.isWritingAsset.value ||
      props.store.threadReadError.value !== null ||
      isProfileBlocked.value ||
      Boolean(props.store.boundAssetBlockReason.value) ||
      !props.store.generationAvailable.value
    ) {
      return;
    }
    await props.store.sendUserMessage(chip.prompt);
    await nextTick();
    scrollToBottom(true);
    return;
  }

  const current = props.store.draftInput.value;
  if (!current.trim()) {
    props.store.draftInput.value = chip.prompt;
  } else {
    props.store.draftInput.value = `${current.replace(/\s+$/, '')}\n${chip.prompt}`;
  }
  await nextTick();
  composerEl.value?.focus();
}

function handlePinMessage(message: WorkbenchMessage): void {
  props.store.pinMessageToScratchpad(message);
}

function handleQuickFill(
  target: 'description' | 'greeting_new' | 'worldbook_new',
  content: string,
): void {
  props.store.requestQuickFill(target, content);
  emit('open-assets-tab');
}

function handleStageLocalWorldbookProposal(
  messageId: string,
  block: ParsedWorldbookEntryBlock,
): void {
  const res = props.store.stageLocalWorldbookProposal({
    sourceMessageId: messageId,
    block,
  });
  if (res.status === 'staged') {
    bubbleApplyFeedback[messageId] = {
      type: 'info',
      text: `已在本地零请求转为世界书写入提案「${block.title}」（已加入待审队列）。`,
    };
  } else if (res.status === 'duplicate') {
    bubbleApplyFeedback[messageId] = {
      type: 'info',
      text:
        res.existingStatus === 'applied'
          ? `条目「${block.title}」的提案已应用，未重复入队。`
          : `条目「${block.title}」已在待审队列中，未重复入队。`,
    };
  } else if (res.status === 'need_worldbook') {
    emit(
      'open-standalone-wb-picker',
      `请先选择或新建目标独立世界书，随后再将条目「${block.title}」转为写入提案（取消选书不会暂存任何提案）。`,
    );
  } else {
    bubbleApplyFeedback[messageId] = {
      type: 'danger',
      text: res.error,
    };
  }
}

function handleQuickFillWorldbookEntry(block: ParsedWorldbookEntryBlock): void {
  if (isStandaloneWbMode.value && !hasLoadedStandaloneWb.value) {
    emit('open-standalone-wb-picker', `请先选择或新建目标独立世界书后再填入条目「${block.title}」。`);
    return;
  }
  props.store.requestQuickFillWorldbookEntry(block.fields, block.title);
  emit('open-assets-tab');
}

async function handleOrganizePatch(content: string): Promise<void> {
  await props.store.triggerOrganizeIntoPatch(content);
  await nextTick();
  scrollToBottom(true);
}

function focusComposer(): void {
  composerEl.value?.focus();
}

defineExpose({
  focusComposer,
});
</script>

<template>
  <section
    class="st-cw-chat"
    :class="{ 'st-cw-chat--dragover': isDragOver }"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >
    <div v-if="isDragOver" class="st-cw-drop-overlay" aria-live="polite">
      <span>📄 松开以将本地参考文档（.txt / .md / .csv / .docx）加入本轮对话</span>
    </div>

    <!-- Thread Switcher Bar -->
    <div class="st-cw-thread-bar">
      <template v-if="isRenamingThread">
        <input
          v-model="renameDraft"
          class="st-cw-input"
          type="text"
          placeholder="输入对话标题…"
          @keydown.enter="submitRenameThread"
          @keydown.esc="isRenamingThread = false"
        />
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="submitRenameThread">
          确定
        </button>
        <button type="button" class="st-cw-btn st-cw-btn--sm" @click="isRenamingThread = false">
          取消
        </button>
      </template>

      <template v-else>
        <select
          class="st-cw-select st-cw-thread-select"
          :value="store.threadsIndex.activeThreadId ?? store.activeThread.value.id"
          :disabled="store.isWritingAsset.value"
          aria-label="切换对话线程"
          @change="handleSelectThread"
        >
          <option
            v-for="thread in store.threadsIndex.threads"
            :key="thread.id"
            :value="thread.id"
          >
            {{ formatThreadOptionLabel(thread) }}
          </option>
        </select>

        <button
          type="button"
          class="st-cw-badge st-cw-clickable"
          :class="isProfileBlocked ? 'st-cw-badge--danger' : 'st-cw-badge--accent'"
          :title="activeProfile?.description || '点击打开任务模式管理'"
          @click="emit('open-profiles-tab')"
        >
          {{ activeProfile ? (activeProfile.badge || activeProfile.name) : '⚠️ 模式异常' }}
        </button>

        <ActionMenu
          :items="newThreadMenuItems"
          trigger-label="+ 新建 ▾"
          trigger-class="st-cw-btn st-cw-btn--sm"
          trigger-title="选择任务模式新建对话"
          aria-label="按模式新建对话"
          :disabled="store.isWritingAsset.value"
          @select="handleNewThreadMenuSelect"
        />
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          title="重命名当前对话"
          :disabled="store.threadReadError.value !== null"
          @click="startRenameThread"
        >
          重命名
        </button>
        <TwoStepConfirm
          label="删除"
          confirm-label="确认删除"
          variant="ghost"
          title="删除当前对话"
          :disabled="store.isWritingAsset.value"
          @confirm="handleDeleteThread"
        />
      </template>
    </div>

    <!-- Collapsed-by-default Prompt Summary & 3-Section Drawer -->
    <PromptPreviewDrawer
      :store="store"
      @open-preset-tab="emit('open-preset-tab')"
      @open-packs-tab="emit('open-packs-tab')"
      @open-compat-tab="emit('open-compat-tab')"
    />

    <!-- Consolidated Chat Status Notices -->
    <div v-if="chatNotices.length > 0" class="st-cw-chat-notices">
      <NoticeStack :items="chatNotices" :max-visible="2" compact />
    </div>

    <!-- Phase 7A: Missing / Conflicted Task Profile Read-Only Protection Banner (§2.2) -->
    <div
      v-if="isProfileBlocked && store.threadReadError.value === null"
      class="st-cw-banner st-cw-banner--warn st-cw-banner--col st-cw-profile-repair-banner"
      role="alert"
    >
      <span>⚠️ {{ profileState.blockReason }}</span>
      <span v-if="repairFeedback" class="st-cw-text-xs st-cw-text-danger">
        {{ repairFeedback }}
      </span>
      <div class="st-cw-toolbar-row">
        <template v-if="profileState.status === 'missing_profile'">
          <select
            v-if="compatibleRepairProfiles.length > 0"
            v-model="repairProfileSelection"
            class="st-cw-select"
            aria-label="选择匹配的模式"
          >
            <option
              v-for="p in compatibleRepairProfiles"
              :key="p.id"
              :value="p.id"
            >
              {{ p.name }} ({{ BINDING_KIND_LABELS[p.bindingKind] }})
            </option>
          </select>
          <button
            v-if="compatibleRepairProfiles.length > 0"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="store.isGenerating.value || store.isWritingAsset.value"
            @click="handleRepairBindProfile"
          >
            绑定选中模式
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isGenerating.value || store.isWritingAsset.value"
            @click="handleRepairCreateMatchingProfile"
          >
            + 新建匹配模式并绑定
          </button>
        </template>
        <template v-else-if="profileState.status === 'binding_conflict'">
          <button
            v-if="store.activeThread.value.boundCard?.avatar && store.activeThread.value.boundWorldbookName"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="handleRepairClearConflict('card')"
          >
            保留角色卡绑定
          </button>
          <button
            v-if="store.activeThread.value.boundCard?.avatar && store.activeThread.value.boundWorldbookName"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="handleRepairClearConflict('worldbook')"
          >
            保留独立世界书绑定
          </button>
          <button
            v-if="store.activeThread.value.boundCard?.avatar || store.activeThread.value.boundWorldbookName"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="handleRepairClearConflict('none')"
          >
            清除冲突绑定
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="emit('open-profiles-tab')"
          >
            前往设置修正模式 →
          </button>
        </template>
      </div>
    </div>

    <!-- Single-Thread Read Error Isolation -->
    <div v-if="store.threadReadError.value" class="st-cw-empty-state">
      <h3>当前对话读取失败</h3>
      <div class="st-cw-banner st-cw-banner--danger st-cw-my-sm">
        <span>{{ store.threadReadError.value }}</span>
      </div>
      <p>
        提示词积木、预设方案、草稿本与其他对话索引均完整保留，当前受损对话文件未被改写。
      </p>
      <div class="st-cw-toolbar-row st-cw-empty-actions">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--primary"
          @click="store.retryActiveThreadLoad()"
        >
          重试加载
        </button>
        <button
          type="button"
          class="st-cw-btn"
          :disabled="store.isWritingAsset.value"
          @click="handleCreateThread()"
        >
          + 新建对话
        </button>
      </div>
    </div>

    <!-- Messages Stream / Profile Welcome Card / 3-Step Onboarding Card -->
    <div v-else ref="messagesEl" class="st-cw-messages">
      <!-- Local Zero-Token Mode Welcome Card (never sent to model) -->
      <div
        v-if="activeProfile?.greeting && activeProfile.greeting.trim()"
        class="st-cw-welcome-card"
      >
        <div class="st-cw-welcome-card-head">
          <strong>{{ activeProfile.name }}</strong>
          <span class="st-cw-badge">本地引导 · 零 Token</span>
          <span
            v-if="!profileState.inheritGlobalCardContext"
            class="st-cw-badge st-cw-badge--success"
          >
            已隔离全局写卡上下文
          </span>
        </div>
        <p class="st-cw-text-xs st-cw-text-secondary st-cw-pre-wrap">{{ activeProfile.greeting }}</p>
        <div v-if="store.activeThread.value.messages.length === 0" class="st-cw-onboarding-sources st-cw-mt-xs">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-preset-tab')"
          >
            预设：已选 {{ store.retainedPresetEntryCount.value }} 条 →
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-compat-tab')"
          >
            兼容级别：{{ COMPAT_LABELS[store.activeCompatLevel.value] }} →
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-profiles-tab')"
          >
            编辑本模式指令 →
          </button>
        </div>
      </div>

      <div
        v-if="store.activeThread.value.messages.length === 0 && isCardMode && !activeProfile?.greeting"
        class="st-cw-onboarding"
      >
        <h3 class="st-cw-onboarding-title">
          {{
            store.boundAsset.value
              ? `开始协作：${store.activeThread.value.boundCard?.displayName}`
              : '写卡工作台 · 三步快速上手'
          }}
        </h3>

        <ol class="st-cw-onboarding-steps">
          <li class="st-cw-onboarding-step">
            <div class="st-cw-onboarding-step-head">
              <strong>① 选择角色卡（或先自由脑暴）</strong>
              <span
                class="st-cw-badge"
                :class="store.boundAsset.value ? 'st-cw-badge--success' : ''"
              >
                {{ store.boundAsset.value ? `已绑定：${store.activeThread.value.boundCard?.displayName}` : '未绑卡 · 自由脑暴' }}
              </span>
            </div>
            <p class="st-cw-text-xs st-cw-text-secondary">
              绑定已有卡或新建卡后，工作台会自动注入常驻角色卡目录并开启提案审阅与快照保护；也可跳过直接构思。
            </p>
            <div class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                :disabled="store.isWritingAsset.value"
                @click="emit('open-card-picker')"
              >
                选择角色卡
              </button>
              <button
                v-if="!store.boundAsset.value"
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                @click="focusComposer"
              >
                跳过，先自由脑暴
              </button>
            </div>
          </li>

          <li class="st-cw-onboarding-step">
            <div class="st-cw-onboarding-step-head">
              <strong>② 确认当前提示词来源</strong>
            </div>
            <div class="st-cw-onboarding-sources">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="emit('open-preset-tab')"
              >
                预设：已选 {{ store.retainedPresetEntryCount.value }} 条 →
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="emit('open-packs-tab')"
              >
                积木：启用 {{ store.enabledPacks.value.length }} 个 →
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="emit('open-compat-tab')"
              >
                兼容级别：{{ COMPAT_LABELS[store.activeCompatLevel.value] }} →
              </button>
            </div>
          </li>

          <li class="st-cw-onboarding-step">
            <div class="st-cw-onboarding-step-head">
              <strong>③ 在下方输入需求</strong>
            </div>
            <p class="st-cw-text-xs st-cw-text-secondary">
              <strong>讨论模式</strong>：仅脑暴与按需查阅，不会改动角色卡；
              <strong>改卡模式</strong>：模型输出结构化改动进入「提案」队列，逐项审阅后再写入，写入前自动创建可回滚快照。
            </p>
          </li>
        </ol>
      </div>

      <MessageItem
        v-for="(msg, msgIndex) in store.activeThread.value.messages"
        :key="msg.id"
        :message="msg"
        :is-busy="
          store.isGenerating.value ||
          store.isWritingAsset.value ||
          isProfileBlocked ||
          Boolean(store.boundAssetBlockReason.value)
        "
        :has-bound-card="isCardMode && Boolean(store.boundAsset.value)"
        :has-bound-standalone-worldbook="isStandaloneWbMode && hasLoadedStandaloneWb"
        :binding-kind="profileState.bindingKind"
        :can-organize-patch="profileState.effectiveProtocolPolicy === 'card_full'"
        :output-parser-id="activeProfile?.outputParserId ?? 'none'"
        :envelope-options="currentEnvelopeOptions"
        :assistant-label="activeProfile && activeProfile.id !== BUILTIN_CARD_PROFILE_ID ? activeProfile.name : '写卡助手'"
        :is-read-folded="msg.kind === 'read_result' ? isMessageReadFolded(msgIndex) : false"
        :has-live-images="store.hasLiveTurnImagesForMessage(msg.id)"
        :linked-diff="linkedDiffByMessageId[msg.id] ?? null"
        :bubble-apply-status="bubbleApplyFeedback[msg.id] ?? null"
        @edit="(id, content) => store.editMessage(id, content)"
        @delete="(id) => store.deleteMessage(id)"
        @regenerate="(id) => store.regenerateAssistantMessage(id)"
        @continue="(id) => store.continueAssistantMessage(id)"
        @toggle-read-collapse="(id) => store.toggleMessageReadCollapse(id)"
        @toggle-attachment-collapse="(mId, aId) => store.toggleMessageAttachmentCollapse(mId, aId)"
        @quick-apply-diff="handleBubbleQuickApply"
        @pin="handlePinMessage"
        @organize-patch="handleOrganizePatch"
        @quick-fill="handleQuickFill"
        @stage-local-wb-proposal="handleStageLocalWorldbookProposal"
        @quick-fill-wb-entry="handleQuickFillWorldbookEntry"
        @open-diff-tab="emit('open-diff-tab')"
      />
    </div>

    <!-- Composer Area: strictly <= 3 layers per Phase 6 §4.2 -->
    <div class="st-cw-composer-wrap">
      <!-- Layer 1: Unified Mode + Blueprint + Input Tools Toolbar -->
      <div class="st-cw-composer-tools">
        <div
          v-if="
            (isCardMode && store.boundAsset.value && profileState.effectiveProtocolPolicy === 'card_full') ||
            (isStandaloneWbMode && hasLoadedStandaloneWb && profileState.effectiveProtocolPolicy === 'worldbook_only') ||
            profileState.inheritGlobalCardContext
          "
          class="st-cw-composer-tools-start"
        >
          <div
            v-if="
              (isCardMode && store.boundAsset.value && profileState.effectiveProtocolPolicy === 'card_full') ||
              (isStandaloneWbMode && hasLoadedStandaloneWb && profileState.effectiveProtocolPolicy === 'worldbook_only')
            "
            class="st-cw-mode-toggle"
            role="group"
            aria-label="协作模式"
          >
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :class="{ 'st-cw-btn--primary': store.authoringMode.value === 'brainstorm' }"
              :disabled="store.isGenerating.value"
              title="讨论模式：AI 仅查阅设定与脑暴构思，不会输出修改补丁"
              @click="store.setAuthoringMode('brainstorm')"
            >
              💭 讨论
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :class="{ 'st-cw-btn--primary': store.authoringMode.value === 'patch' }"
              :disabled="store.isGenerating.value"
              title="提案模式：AI 可输出结构化提案，进入右侧「提案」等你审阅确认后再写入"
              @click="store.setAuthoringMode('patch')"
            >
              {{ isStandaloneWbMode ? '🛠️ 提案' : '🛠️ 改卡' }}
            </button>
          </div>

          <div v-if="profileState.inheritGlobalCardContext" class="st-cw-blueprint-picker">
            <label class="st-cw-sr-only" for="st_cw_thread_blueprint">挂载经验配方</label>
            <select
              id="st_cw_thread_blueprint"
              class="st-cw-select st-cw-blueprint-select"
              :value="store.activeThread.value.activeBlueprintId ?? ''"
              :disabled="store.threadReadError.value !== null || store.isGenerating.value"
              aria-label="当前对话挂载的制卡经验配方"
              @change="handleBlueprintSelectChange"
            >
              <option value="">配方：无</option>
              <option
                v-for="bp in store.config.authoringBlueprints ?? []"
                :key="bp.id"
                :value="bp.id"
              >
                📐 {{ bp.name }}
              </option>
            </select>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              title="管理制卡经验配方（新建、从当前卡提炼或切换挂载）"
              @click="showBlueprintManager = true"
            >
              管理
            </button>
          </div>
        </div>

        <div class="st-cw-composer-tools-end">
          <button
            v-if="profileState.visibleRightTabs.has('diff') && store.pendingDiffCount.value > 0"
            type="button"
            class="st-cw-badge st-cw-badge--success st-cw-clickable"
            @click="emit('open-diff-tab')"
          >
            ⚖️ 待审提案 ({{ store.pendingDiffCount.value }}) →
          </button>

          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.threadReadError.value !== null || isProfileBlocked"
            title="从酒馆任意角色卡或世界书按需摘取只读文本作为本轮参考附件（不改变会话绑定，不执行内部宏或协议）"
            @click="showAssetExcerptModal = true"
          >
            📚 摘取酒馆素材
          </button>

          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="
              store.isProcessingImages.value ||
              store.pendingImages.value.length >= 4 ||
              store.threadReadError.value !== null ||
              isProfileBlocked
            "
            title="单轮即焚识图（最多 4 张，支持粘贴/拖入/选择，仅本轮内存生效，不落盘写入历史或备份）"
            @click="triggerImageFilePicker"
          >
            {{
              store.isProcessingImages.value
                ? '转码中…'
                : `🖼️ 图片${store.pendingImages.value.length > 0 ? ` (${store.pendingImages.value.length}/4)` : ''}`
            }}
          </button>
          <input
            ref="imageFileInputEl"
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif"
            class="st-cw-sr-only"
            @change="handleImageFileChange"
          />

          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="isParsingAttachment || store.threadReadError.value !== null"
            title="选择或拖入 .txt / .md / .csv / .docx：浏览器本地自动识别中文编码并抽取为纯文本插槽发送（非酒馆多模态附件，不会被脚本破坏）"
            @click="triggerDocFilePicker"
          >
            {{ isParsingAttachment ? '解析中…' : '📎 附件' }}
          </button>
          <input
            ref="docFileInputEl"
            type="file"
            multiple
            accept=".txt,.md,.markdown,.csv,.docx,text/plain,text/markdown,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            class="st-cw-sr-only"
            @change="handleDocFileChange"
          />
        </div>
      </div>

      <!-- Phase 7C (§5.1): Explicit confirmation when regenerating/continuing a turn whose ephemeral images were released -->
      <div
        v-if="store.pendingReleasedImageConfirm.value"
        class="st-cw-banner st-cw-banner--warn st-cw-banner--col"
      >
        <span>
          ⚠️ 原轮次附加的 {{ store.pendingReleasedImageConfirm.value.imageCount }} 张内存图片（{{ store.pendingReleasedImageConfirm.value.fileNames.join('、') }}）已释放，无法随本次{{ store.pendingReleasedImageConfirm.value.actionKind === 'continue' ? '续写' : '重新生成' }}发送。请重新附图发送新消息，或确认改按纯文本执行（将覆盖原回复）。
        </span>
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="store.isGenerating.value"
            @click="store.confirmReleasedImageAction()"
          >
            确认改按纯文本执行
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="store.cancelReleasedImageAction()"
          >
            取消
          </button>
        </div>
      </div>

      <div v-if="store.imageAttachError.value" class="st-cw-banner st-cw-banner--danger">
        <span>图片附件错误：{{ store.imageAttachError.value }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          @click="store.imageAttachError.value = null"
        >
          ✕
        </button>
      </div>

      <div v-if="store.pendingImages.value.length > 0" class="st-cw-pending-images">
        <div
          v-for="img in store.pendingImages.value"
          :key="img.meta.id"
          class="st-cw-image-thumb-card"
          :title="`${img.meta.fileName} · ${img.meta.width}×${img.meta.height} · ${(img.meta.bytes / 1024).toFixed(1)} KB · ~${img.meta.estimatedTokens} tok（仅本轮内存即焚）`"
        >
          <img
            :src="img.dataUrl"
            :alt="img.meta.fileName"
            class="st-cw-image-thumb-preview"
          />
          <div class="st-cw-image-thumb-info">
            <span class="st-cw-image-thumb-name">{{ img.meta.fileName }}</span>
            <small class="st-cw-text-muted">
              {{ img.meta.width }}×{{ img.meta.height }} · {{ (img.meta.bytes / 1024).toFixed(0) }} KB · ~{{ img.meta.estimatedTokens }} tok
            </small>
          </div>
          <button
            type="button"
            class="st-cw-chip-remove"
            aria-label="移除该待发图片"
            @click="store.removePendingImage(img.meta.id)"
          >
            ✕
          </button>
        </div>
        <span class="st-cw-text-xs st-cw-text-muted st-cw-self-center">
          单轮即焚（{{ store.pendingImages.value.length }}/4）· 不落盘
        </span>
      </div>

      <div v-if="attachmentError" class="st-cw-banner st-cw-banner--danger">
        <span>参考文档读取失败：{{ attachmentError }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          @click="attachmentError = null"
        >
          ✕
        </button>
      </div>

      <div v-if="store.pendingAttachments.value.length > 0" class="st-cw-pending-attachments">
        <span
          v-for="att in store.pendingAttachments.value"
          :key="att.id"
          class="st-cw-attachment-chip"
          :title="`${att.fileName} (${att.fileType.toUpperCase()}, ${att.charCount} 字${att.encoding ? `, ${att.encoding}` : ''})`"
        >
          <span>📄 {{ att.fileName }}</span>
          <small>{{ att.charCount.toLocaleString() }} 字</small>
          <button
            type="button"
            class="st-cw-chip-remove"
            aria-label="移除该参考文档附件"
            @click="store.removePendingAttachment(att.id)"
          >
            ✕
          </button>
        </span>
      </div>

      <!-- Layer 2: Single-Row Sleek Quick Capsules + Overflow + Manager -->
      <div class="st-cw-capsules-row">
        <div
          v-if="pinnedBarChips.length > 0"
          ref="capsulesStripEl"
          class="st-cw-capsules st-cw-capsules--scroll"
          @wheel="handleCapsulesWheel"
        >
          <button
            v-for="chip in pinnedBarChips"
            :key="chip.key"
            type="button"
            class="st-cw-capsule"
            :disabled="
              chip.action === 'send' &&
              (store.isGenerating.value ||
                store.isWritingAsset.value ||
                !store.generationAvailable.value ||
                store.threadReadError.value !== null ||
                isProfileBlocked ||
                Boolean(store.boundAssetBlockReason.value))
            "
            :title="`[${chip.packName}] ${chip.action === 'send' ? '点击立即发送' : '点击填入输入框（确认后再发）'}\n${chip.prompt}`"
            @click="handleQuickPromptClick(chip)"
          >
            <span>{{ chip.label }}</span>
            <span class="st-cw-capsule-kind">{{ chip.action === 'send' ? '⚡' : '✎' }}</span>
          </button>
        </div>
        <span v-else class="st-cw-text-xs st-cw-text-muted">
          暂无快捷指令
        </span>

        <div class="st-cw-capsules-controls">
          <ActionMenu
            v-if="overflowBarChips.length > 0"
            :items="overflowMenuItems"
            :trigger-label="`+${overflowBarChips.length} 更多 ▾`"
            trigger-class="st-cw-btn st-cw-btn--sm"
            trigger-title="查看其余已启用的快捷指令"
            aria-label="更多快捷指令"
            @select="handleOverflowChipSelect"
          />
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            title="管理快捷指令（固定/隐藏、拖拽排序、数量上限与新建）"
            @click="showQuickPromptManager = true"
          >
            ⚙ 管理
          </button>
        </div>
      </div>

      <!-- Layer 3: Single-line Auto-Growing Textarea + Aligned Send / Stop -->
      <div class="st-cw-composer-row">
        <textarea
          ref="composerEl"
          v-model="store.draftInput.value"
          class="st-cw-textarea st-cw-composer-input"
          rows="1"
          :disabled="store.threadReadError.value !== null || isProfileBlocked"
          :placeholder="
            isProfileBlocked
              ? '当前会话处于模式只读保护态，请先在上方修复模式绑定…'
              : profileState.bindingKind === 'unbound'
                ? '输入提示词或任务需求…（Ctrl/Cmd + Enter 发送）'
                : profileState.bindingKind === 'standalone_worldbook'
                  ? '输入世界书设定素材或提炼需求…（Ctrl/Cmd + Enter 发送）'
                  : store.boundAsset.value && store.authoringMode.value === 'patch'
                    ? '输入改卡需求，生成提案供审阅…（Ctrl/Cmd + Enter 发送）'
                    : '输入角色灵感或修改需求…（Ctrl/Cmd + Enter 发送）'
          "
          @input="syncComposerHeight"
          @keydown="handleComposerKeydown"
          @paste="handleComposerPaste"
        />

        <div class="st-cw-composer-actions">
          <button
            v-if="store.isGenerating.value"
            type="button"
            class="st-cw-btn st-cw-btn--danger st-cw-composer-send-btn"
            @click="store.stopActiveGeneration()"
          >
            ■ 停止
          </button>
          <button
            v-else
            type="button"
            class="st-cw-btn st-cw-btn--primary st-cw-composer-send-btn"
            :disabled="
              isParsingAttachment ||
              store.isProcessingImages.value ||
              (!store.draftInput.value.trim() &&
                store.pendingAttachments.value.length === 0 &&
                store.pendingImages.value.length === 0) ||
              !store.generationAvailable.value ||
              store.isWritingAsset.value ||
              store.threadReadError.value !== null ||
              isProfileBlocked ||
              Boolean(store.boundAssetBlockReason.value)
            "
            @click="handleSend"
          >
            发送
          </button>
        </div>
      </div>
    </div>

    <!-- Context Limit Overflow Intercept Dialog -->
    <ContextOverflowPanel
      :state="store.pendingContextOverflow.value"
      :busy="store.isGenerating.value"
      @resolve="(action) => store.resolveContextOverflow(action)"
    />

    <!-- Quick Prompt Bar Customization Modal -->
    <QuickPromptManagerModal
      v-if="showQuickPromptManager"
      :open="showQuickPromptManager"
      :store="store"
      @close="showQuickPromptManager = false"
    />

    <!-- Phase 7B: Read-Only Host Asset Excerpt Modal (Lazy-loaded) -->
    <AssetExcerptModal
      v-if="showAssetExcerptModal"
      :open="showAssetExcerptModal"
      :store="store"
      @close="showAssetExcerptModal = false"
    />

    <!-- Authoring Blueprints Quick Manager Modal -->
    <WideModal
      v-if="showBlueprintManager"
      :open="showBlueprintManager"
      title="📐 制卡经验配方"
      subtitle="按对话单选挂载的个人卡型骨架模板（与通用积木互补）。"
      size="lg"
      @close="showBlueprintManager = false"
    >
      <BlueprintsPane :store="store" in-modal />
    </WideModal>
  </section>
</template>
