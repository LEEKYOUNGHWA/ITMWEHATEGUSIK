<script setup>
import { ref, computed, provide, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackgroundMap from './BackgroundMap.vue'
import SharedRecords from './SharedRecords.vue'
import WorkspaceHeader from './WorkspaceHeader.vue'
import WheelPanel from './WheelPanel.vue'
import RadiusControl from './RadiusControl.vue'
import PresenceLayer from './PresenceLayer.vue'
import { useNotice } from './composables/useNotice.js'
import { useWorkspaceLayout } from './composables/useWorkspaceLayout.js'
import { useRoomSession } from './composables/useRoomSession.js'
import { useMapPlaces } from './composables/useMapPlaces.js'
import { usePresenceCursor } from './composables/usePresenceCursor.js'
import { useTheme } from './composables/useTheme.js'


const route = useRoute(), router = useRouter()
const isHome = computed(() => ['/','/coffee','/lunch','/dinner'].includes(route.path))
const isChristmas = computed(() => ['/tree','/christmas'].includes(route.path))
const christmasPanel = ref(null)
const editor = ref(null), recordsPanel = ref(null), draft = ref(''), radiusDraft = ref(1)
const historyBox = computed(() => recordsPanel.value?.historyBox)
const chatBox = computed(() => isChristmas.value ? christmasPanel.value?.chatBox : recordsPanel.value?.chatBox)
const { notice, notify } = useNotice()
const layout = useWorkspaceLayout(route, router)
const { activeView, currentRoom, candidatesOpen, wheelOpen, recordsOpen, effects,
  setWheelOpen, setRecordsOpen, closePanels, setEffects } = layout
const session = useRoomSession({
  currentRoom, historyBox, chatBox, draft, notify,
  onPreferences: preferences => themeState.receiveTheme(preferences),
  onCatalogSaved: () => editor.value?.reset?.(),
  onSourceReady: () => mapPlaces.reload()
})
const { state, profile, connected, initialized, selfId, serverOffset, saving, ready, roomState,
  timeline, selectRestaurant, spin, chat, saveCatalog, reloadSource, profileSaved } = session
const themeState = useTheme(connected)
const { theme } = themeState
const mapPlaces = useMapPlaces({ state, initialized, isHome, currentRoom, roomState, notify })
const mapRestaurants = mapPlaces.restaurants
const { leave } = usePresenceCursor({ connected, state, selfId, send: session.send, sync: session.sync, enabled: () => !isChristmas.value })

function chooseView(view) {
  leave()
  if(view==='christmas'){router.push('/tree');return}
  layout.chooseView(view)
}
function updateOptions(mode = roomState.value.randomMode) {
  session.updateOptions(radiusDraft.value, mode)
}
watch(() => [currentRoom.value, roomState.value.radiusKm], () => {
  radiusDraft.value = roomState.value.radiusKm ?? 1
}, { immediate: true })
watch(() => route.path, leave)
watch(() => [currentRoom.value, roomState.value.spin?.id], ([room, spinId], [previousRoom, previousSpinId]) => {
  if (isHome.value && room === previousRoom && previousSpinId && !spinId) layout.finishSpin()
})
watch(theme, () => { leave(); timeline.show('history'); timeline.show('chat') })
watch(() => [recordsOpen.value, isHome.value], ([open, home], previous = []) => {
  for (const key of ['history', 'chat']) {
    if (previous[0] && previous[1]) timeline.hide(key)
    if (open && home) timeline.show(key)
  }
}, { immediate: true })

provide('workspace', {
  state, profile, connected, selfId, saving, currentRoom, effects,
  session, timeline, chat: session.chat,
  saveCatalog, reloadSource, profileSaved, changeChat: session.changeChat, setEffects, notify, ...themeState
})
</script>

<template>

  <div class="lunch-app" :class="{'christmas-view':isChristmas,'panel-open':isHome&&recordsOpen,'candidates-open':isHome&&candidatesOpen,'settings-view':!isHome&&!isChristmas,'wheel-hidden':!wheelOpen}" @keydown.esc="isHome&&closePanels()">
    <div v-if="isHome" class="background"><BackgroundMap v-if="initialized" :key="JSON.stringify(state.workspace?.location)" :center="state.workspace?.location" :restaurants="mapRestaurants" :radius-km="Number(radiusDraft)" :result="roomState.lastResult" :spin="roomState.spin" :wheel-visible="wheelOpen"/><div class="map-veil"></div></div>
    <WorkspaceHeader :is-home="isHome||isChristmas" :profile="profile" :active-view="isChristmas?'christmas':activeView" @choose-view="chooseView" />
    <RouterView v-if="isChristmas" v-slot="{Component}"><component :is="Component" ref="christmasPanel" /></RouterView>
    <RadiusControl v-if="isHome" v-model="radiusDraft" :room-state="roomState" :ready="ready" @change="updateOptions()" />
    <main v-show="isHome" class="shared-stage">
      <Transition name="wheel-drawer">
      <WheelPanel v-show="wheelOpen" v-model:candidates-open="candidatesOpen" :current-room="currentRoom" :room-state="roomState" :restaurants="state.restaurants" :ready="ready" :source-busy="state.sourceStatus.busy" :server-offset="serverOffset" @spin="spin" @selection="selectRestaurant" @options="updateOptions" @manage="router.push('/places')" />
      </Transition>

    </main>
    <button v-if="isHome" class="wheel-panel-toggle" type="button" :aria-expanded="wheelOpen" :aria-label="wheelOpen?'돌림판 접기':'돌림판 펼치기'" aria-controls="lunch-wheel" :title="wheelOpen?'돌림판 접기':'돌림판 펼치기'" @click="setWheelOpen(!wheelOpen)"><svg class="panel-toggle-icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="wheelOpen?'m14 6-6 6 6 6':'m10 6 6 6-6 6'" /></svg><span class="panel-toggle-label">돌림판</span></button>
    <button v-if="isHome" class="records-panel-toggle" type="button" :aria-expanded="recordsOpen" :aria-label="recordsOpen?'공용 기록·대화방 접기':'공용 기록·대화방 펼치기'" aria-controls="lunch-records" :title="recordsOpen?'기록·대화방 접기':'기록·대화방 펼치기'" @click="setRecordsOpen(!recordsOpen)"><svg class="panel-toggle-icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="recordsOpen?'m10 6 6 6-6 6':'m14 6-6 6 6 6'" /></svg><span class="panel-toggle-label">기록·대화방</span></button>
    <div v-if="!isHome&&!isChristmas" class="settings-layout">
      <nav class="settings-nav" aria-label="내 정보 및 설정"><RouterLink to="/" class="back-to-wheel">← 돌림판으로 돌아가기</RouterLink><span class="settings-nav-title">내 정보 및 설정</span><RouterLink to="/profile">👤 사용자 정보 수정</RouterLink><RouterLink to="/places">📝 가게 정보 수정</RouterLink><RouterLink to="/settings">⚙️ 환경설정</RouterLink></nav>
      <main class="settings-content"><RouterView v-slot="{Component}"><component :is="Component" ref="editor" /></RouterView></main>
    </div>
    <Transition name="records-drawer">
    <aside id="lunch-records" v-show="isHome&&recordsOpen" class="side-panel glass" :class="{open:recordsOpen}" aria-label="공용 선정 이력과 채팅">
      <SharedRecords ref="recordsPanel" v-model="draft" :current-room="currentRoom" :state="state" :timeline="timeline" :connected="connected" :self-id="selfId" @chat="chat(draft)" />
    </aside>
    </Transition>
    <PresenceLayer v-if="!isChristmas" :people="state.people" :effects="effects" :show-effects="isHome" />
    <nav v-if="isHome" class="mobile-dock" aria-label="화면 전환">
      <button :aria-pressed="wheelOpen" @click="setWheelOpen(true)"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M6 6l12 12M6 18 18 6"/></svg>돌림판</button>
      <button :aria-pressed="!wheelOpen&&!recordsOpen" @click="closePanels"><svg viewBox="0 0 24 24"><path d="M20 10q0 5-8 12Q4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>지도</button>
      <button :aria-pressed="recordsOpen" @click="setRecordsOpen(true)"><svg viewBox="0 0 24 24"><path d="M5 4h14q2 0 2 2v10q0 2-2 2H9l-6 4V6q0-2 2-2ZM8 9h8M8 13h5"/></svg>기록·채팅</button>
    </nav>
    <footer v-if="isHome" class="system-statusbar"><b>🏢 {{state.workspace?.location?.name || '강서타워'}}</b><span>본 시스템은 배고픈 임직원을 위해 운영됩니다. 맛있는 점심, 행복한 팀워크! 🍚</span><small>오늘도 수고하셨습니다. 맛있게 드세요! ^_^ ♥</small></footer>
    <Transition name="toast"><div v-if="notice" class="toast-message" role="alert">{{notice}}</div></Transition>
  </div>
</template>
