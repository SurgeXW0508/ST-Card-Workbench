<script setup lang="ts">
import { computed } from 'vue';
import { getChatLocationPhrase } from '@/domain/uiPrimitives';

const props = withDefaults(
  defineProps<{
    title: string;
    description?: string;
    isDualPane?: boolean;
    compact?: boolean;
  }>(),
  {
    description: undefined,
    isDualPane: true,
    compact: false,
  },
);

const resolvedDescription = computed(() => {
  if (!props.description) return '';
  return props.description.replaceAll('{chat}', getChatLocationPhrase(props.isDualPane));
});
</script>

<template>
  <div class="st-cw-empty-state" :class="{ 'st-cw-empty-state--compact': compact }">
    <h3>{{ title }}</h3>
    <p v-if="resolvedDescription">{{ resolvedDescription }}</p>
    <slot />
    <div v-if="$slots.actions" class="st-cw-toolbar-row st-cw-empty-actions">
      <slot name="actions" />
    </div>
  </div>
</template>
