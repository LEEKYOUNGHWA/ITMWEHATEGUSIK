<script setup>
import { computed, ref, watch, nextTick, inject, onMounted, onBeforeUnmount } from 'vue'
import Wheel from './Wheel.vue'
import { foodArtwork } from './foodArtwork.js'
import { getResultAppearance } from '../shared/food-appearance.mjs'
import { roomInfo } from '../shared/rooms.mjs'

const props = defineProps(['currentRoom', 'roomState', 'restaurants', 'ready', 'sourceBusy', 'candidatesOpen', 'serverOffset'])
const { theme } = inject('workspace', {})
const classicStyle = computed(() => theme?.value === 'classic')
const emit = defineEmits(['spin', 'selection', 'options', 'manage', 'update:candidatesOpen'])
const room = computed(() => roomInfo(props.currentRoom))
const styleKey = computed(() => classicStyle.value ? 'classic' : 'retro')
const roomTitle = computed(() => room.value.label)
const roomIcon = computed(() => room.value.icon)
const roomRestaurants = computed(() => props.restaurants.filter(r => r.room === props.currentRoom))
const wheelRestaurants = computed(() => props.roomState.spin?.restaurants || props.roomState.completedWheel?.restaurants || props.roomState.previewRestaurants || roomRestaurants.value)
const result = computed(() => props.roomState.lastResult?.restaurant)
const naverSearchUrl = computed(() => `https://search.naver.com/search.naver?query=${encodeURIComponent(result.value?.name || '')}`)
const posterAppearance = computed(() => getResultAppearance(result.value, props.currentRoom, !!props.roomState.spin))
const wheelSlot = ref(null), wheelSize = ref(260)
let wheelObserver
const picker=ref(null)
watch(()=>props.candidatesOpen,open=>{
  if(open)picker.value.showModal()
  else picker.value.close()
})
function manage(){
  emit('update:candidatesOpen',false)
  nextTick(()=>emit('manage'))
}

function selectRestaurant(restaurant, event) {
  const enabled = event.target.checked
  // The server broadcasts the authoritative selection to everyone.
  event.target.checked = props.roomState.selectedIds.includes(restaurant.id)
  emit('selection', restaurant.id, enabled)
}

onMounted(() => {
  wheelObserver = new ResizeObserver(entries => {
    const { width, height } = entries[0].contentRect
    wheelSize.value = Math.max(0, Math.floor(Math.min(width, height, 420)))
  })
  if (wheelSlot.value) wheelObserver.observe(wheelSlot.value)
})
onBeforeUnmount(() => wheelObserver?.disconnect())
</script>

<template>
      <section id="lunch-wheel" class="wheel-card glass">
        <header class="wheel-window-heading"><span>{{room.icon}} {{room.short}} 돌림판</span></header>
        <div class="wheel-main">
        <div class="eyebrow"><span class="tiny-dot"></span>{{room.eyebrow[styleKey]}}</div>
        <div class="wheel-title">
          <h1>{{room.title}}</h1>
          <button type="button" class="pool-picker" aria-haspopup="dialog" aria-controls="candidate-settings" :aria-expanded="candidatesOpen" title="후보 설정" @click="emit('update:candidatesOpen',true)">
            <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M2 6h3m4 0h9M2 14h9m4 0h3"/><circle cx="7" cy="6" r="2"/><circle cx="13" cy="14" r="2"/></svg>
            {{roomState.randomMode==='all'?'전체 랜덤':'노출된 가게만'}}<b>{{roomState.poolSize||0}}곳</b>
            <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg>
          </button>
        </div>
        <div ref="wheelSlot" class="wheel-slot"><Wheel :style="{width:wheelSize+'px',height:wheelSize+'px'}" :key="currentRoom" :restaurants="wheelRestaurants" :selected-ids="roomState.spin?.ids||roomState.completedWheel?.ids||roomState.effectiveIds||[]" :spin="roomState.spin" :angle="roomState.completedWheel?.angle??(roomState.lastResult?0:roomState.angle)" :server-offset="serverOffset" :icon="roomIcon"/></div>
        <button class="spin-button" :disabled="!ready||!!roomState.spin||sourceBusy||roomState.poolSize<2" @click="emit('spin')">{{roomState.spin?`${roomState.spin.actor.name}님이 돌리는 중…`:(classicStyle?'돌려라! 🎡':room.spinRetro)}}<span class="spin-hand" aria-hidden="true"><svg viewBox="0 0 40 46" width="34" height="40"><path d="M12 27V7a3 3 0 0 1 6 0v12-3a3 3 0 0 1 6 0v3a3 3 0 0 1 6 0v3a3 3 0 0 1 6 0v10l-5 9H17l-5-5-8-10a3 3 0 0 1 4-4z" fill="white" stroke="#161616" stroke-width="2.5" stroke-linejoin="round"/><path d="M20 25v7m7-7v7" stroke="#555" stroke-width="1.7"/></svg></span></button>
        <div class="result-card" :class="{'has-result':!!result}" aria-live="polite"><span class="poster-crown" aria-hidden="true">♛</span><div class="result-copy">
          <template v-if="roomState.spin"><span class="result-label">두구두구…</span><b>함께 갈 곳을 고르고 있어요</b><small>{{roomTitle}} 모두 같은 결과를 기다리는 중!</small></template>
          <template v-else-if="result"><span class="result-label">{{room.result[styleKey]}}</span><b :title="result.name">{{result.name}} <em>{{result.category}}</em></b><small :title="result.description">{{result.description}}</small><small :title="result.hours">{{result.hours}}</small><span v-if="result.lat==null" class="coordinate-hint">아직 위치가 등록되지 않았어요</span></template>
          <template v-else><span class="result-label">다 같이 고르는 {{roomTitle}}</span><b>{{roomState.poolSize>=2?'돌림판을 돌려보세요 🎡':'첫 후보를 등록해 주세요'}}</b><small>{{roomState.poolSize>=2?'반경 안 '+roomState.poolSize+'곳에서 추첨해요':'가게를 추가하거나 반경을 넓혀 보세요'}}</small></template>
          <a v-if="result && !roomState.spin" class="naver-search-link" :href="naverSearchUrl" target="_blank" rel="noopener noreferrer">네이버 검색 결과보기 ↗</a>
          </div>
          <img class="poster-food" :src="foodArtwork[posterAppearance.key]" :data-food-theme="posterAppearance.key" alt="" aria-hidden="true" width="2172" height="724" decoding="async">
        </div>
        </div>
        <dialog id="candidate-settings" class="pool-dialog" ref="picker" aria-labelledby="pool-title" @keydown.esc.stop @close="emit('update:candidatesOpen',false)" @click.self="picker.close()">
        <div class="pool-content">
        <div class="pool-heading"><h2 id="pool-title">{{roomTitle}} 후보 설정</h2><button type="button" aria-label="닫기" @click="picker.close()">×</button></div>
        <div class="random-mode" role="group" aria-label="추첨 대상"><button :aria-pressed="roomState.randomMode!=='all'" :class="{active:roomState.randomMode!=='all'}" :disabled="!ready||!!roomState.spin" @click="emit('options','visible')">노출된 가게만</button><button :aria-pressed="roomState.randomMode==='all'" :class="{active:roomState.randomMode==='all'}" :disabled="!ready||!!roomState.spin" @click="emit('options','all')">전체 랜덤</button></div>
        <p class="field-help">{{roomState.randomMode==='all'?'반경 안의 모든 후보를 같은 확률로 추첨해요. 돌림판에는 최대 12곳이 표시돼요.':'노출한 가게 중 체크한 후보 · 현재 반경 적용'}}</p>
        <div class="menu-heading"><h2>{{roomState.randomMode==='all'?'돌림판 미리보기':'등록한 가게'}}</h2><button class="text-button" @click="manage">후보 등록 · 수정 ↗</button></div>
        <div v-if="!roomRestaurants.length && !roomState.poolSize" class="empty-candidates"><span>{{roomIcon}}</span><p>아직 등록된 후보가 없어요.</p><button @click="manage">가게 정보 수정에서 추가하기</button></div>
        <div v-if="roomState.randomMode==='all'" class="restaurant-list"><label v-for="r in roomState.previewRestaurants" :key="r.id"><span><strong>{{r.name}}</strong><i>{{r.category}}</i></span></label></div>
        <div v-else class="restaurant-list"><label v-for="r in roomRestaurants" :key="r.id" :class="{excluded:!roomState.selectedIds.includes(r.id)}"><input type="checkbox" :checked="roomState.selectedIds.includes(r.id)" :disabled="!ready||!!roomState.spin" @change="selectRestaurant(r,$event)"><span><strong>{{r.name}}</strong><i>{{r.excluded?'미노출 · ':''}}{{r.sourceMissing?'원본 미확인 · ':''}}{{r.lat==null?'좌표 등록 필요 · ':''}}{{r.category}}<template v-if="r.category&&r.hours"> · </template>{{r.hours}}</i></span><span class="location-badge" :title="r.lat==null?'좌표 미등록':'지도에 표시됨'">{{r.lat==null?'○':'⌖'}}</span></label></div>
        <p class="note">거리·영업시간은 방문 전에 한 번 확인하세요.</p>
        </div>
        </dialog>
      </section>
</template>

<style scoped src="./assets/styles/components/wheel-panel.css"></style>
