<script setup>
import { computed } from 'vue'
const props = defineProps({ restaurant: { type: Object, required: true }, compact: Boolean })
const query = computed(() => encodeURIComponent(
  [props.restaurant.name, props.restaurant.address].map(value => value?.trim()).filter(Boolean).join(' ')
))
</script>

<template>
  <div class="restaurant-links" :class="{compact}">
    <a :href="'https://search.naver.com/search.naver?query='+query" target="_blank" rel="noopener noreferrer">네이버 검색 ↗</a>
    <a :href="'https://map.kakao.com/?q='+query" target="_blank" rel="noopener noreferrer">카카오맵 검색 ↗</a>
  </div>
</template>

<style scoped>
.restaurant-links{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
.restaurant-links a{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 14px;font:700 13px/1.3 var(--ui-font,sans-serif);text-decoration:none;border-radius:10px;white-space:nowrap;color:#096639;background:#e3f7eb}
.restaurant-links a+a{color:#593e00;background:#fff1a8}
.restaurant-links.compact{justify-content:center;gap:6px;margin-top:7px}
.restaurant-links.compact a{font-size:12px;min-height:30px;padding:0 9px;border-radius:8px}
.restaurant-links a:hover{text-decoration:underline;text-underline-offset:3px}
.restaurant-links a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
@media(max-width:480px){.restaurant-links:not(.compact) a{flex:1;padding:0 6px}}
</style>
