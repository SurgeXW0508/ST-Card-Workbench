<script setup lang="ts">
defineProps<{
  title: string;
  subtitle?: string;
  badge?: string | number;
}>();
</script>

<template>
  <div class="st-cw-section-header">
    <div class="st-cw-section-header-main">
      <h4 class="st-cw-section-header-title">{{ title }}</h4>
      <span v-if="badge !== undefined && badge !== ''" class="st-cw-badge">{{ badge }}</span>
      <span v-if="subtitle" class="st-cw-text-xs st-cw-text-muted">{{ subtitle }}</span>
    </div>
    <div v-if="$slots.actions" class="st-cw-toolbar-row">
      <slot name="actions" />
    </div>
  </div>
</template>
