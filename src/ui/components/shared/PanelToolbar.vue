<script setup lang="ts">
defineProps<{
  title?: string;
  description?: string;
}>();
</script>

<template>
  <div class="st-cw-panel-toolbar st-cw-panel-toolbar--shared">
    <div v-if="title || description || $slots.actions" class="st-cw-panel-toolbar-head">
      <div class="st-cw-panel-toolbar-title-wrap">
        <strong v-if="title" class="st-cw-panel-toolbar-title">{{ title }}</strong>
        <p v-if="description" class="st-cw-panel-toolbar-desc">{{ description }}</p>
      </div>
      <div v-if="$slots.actions" class="st-cw-toolbar-row">
        <slot name="actions" />
      </div>
    </div>
    <slot />
  </div>
</template>
