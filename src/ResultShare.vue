<script setup>
import RestaurantLinks from './RestaurantLinks.vue'
import {prefix} from './services/workspace.js'
import {roomFetch} from './services/workspace.js'

import { ref, onMounted, nextTick } from 'vue'
import { resultLink, resultText } from '../shared/sharing.mjs'
import { roomInfo } from '../shared/rooms.mjs'
import { loadSharingConfig } from './services/sharingConfig.js'
import { copyText, openTeams } from './services/shareActions.js'
const props=defineProps({result:Object,resultId:String,compact:Boolean})
const config=ref(null),savedResult=ref(null),loading=ref(!!props.resultId),error=ref('')
const opened=ref(false),message=ref(''),copyStatus=ref(''),textBox=ref(null)
onMounted(async()=>{
  try{
    config.value=await loadSharingConfig()
  }catch(e){error.value=e.message}
  if(props.resultId){
    try{
      const response=await roomFetch('/api/results/'+encodeURIComponent(props.resultId))
      if(!response.ok)throw new Error(response.status===404?'공유한 결과를 찾을 수 없습니다.':'결과를 불러오지 못했습니다.')
      savedResult.value=await response.json()
    }catch(e){error.value=e.message}finally{loading.value=false}
  }
})
async function selectMessage(){await nextTick();textBox.value?.focus();textBox.value?.select()}
function share(){
  const result=props.resultId?savedResult.value:props.result
  if(!result||!config.value)return
  message.value=resultText(result,resultLink((config.value.publicOrigin||location.origin)+prefix,result.id))
  opened.value=true
  if(copyText(message.value)){
    copyStatus.value=config.value.teamsUrl?'복사했습니다. Teams에서 Ctrl+V로 붙여넣고 전송하세요.':'복사했습니다. Teams 채팅방에 Ctrl+V로 붙여넣으세요.'
    selectMessage()
    openTeams(config.value)
  }else{copyStatus.value='아래 문구가 선택되면 Ctrl+C로 복사한 뒤 Teams에서 Ctrl+V로 붙여넣으세요.';selectMessage()}
}
function recopy(){
  if(copyText(message.value))copyStatus.value='복사했습니다. Teams에서 Ctrl+V로 붙여넣으세요.'
  else{copyStatus.value='Ctrl+C로 문구를 복사하세요.';selectMessage()}
}
</script>

<template>
  <section v-if="resultId" class="shared-result-page">
    <article class="glass shared-result-card">
      <p class="eyebrow">공유한 추첨 결과</p>
      <p v-if="loading" role="status">결과를 불러오는 중…</p>
      <template v-else-if="savedResult">
        <p>{{roomInfo(savedResult.room).icon}} {{roomInfo(savedResult.room).label}} · {{new Date(savedResult.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}}</p>
        <h1>{{savedResult.restaurant.name}}</h1>
        <p>{{savedResult.restaurant.category}}</p>
        <p>{{savedResult.restaurant.description}}</p>
        <p v-if="savedResult.restaurant.address">{{savedResult.restaurant.address}}</p>
        <p v-if="savedResult.restaurant.hours">{{savedResult.restaurant.hours}}</p>
        <RestaurantLinks :restaurant="savedResult.restaurant" />
      </template>
      <p v-if="error" role="alert">{{error}}</p>
      <div class="share-actions"><button v-if="savedResult" :disabled="!config" @click="share">Teams에 공유 ↗</button><a href="/">돌림판으로 이동</a></div>
    </article>
  </section>
  <div v-else class="result-sharing">
    <button class="wheel-toggle" type="button" :disabled="!result||!config" :aria-label="`${result?.restaurant?.name||'선정'} 결과 Teams에 공유`" :title="!result?'추첨이 완료되면 공유할 수 있어요':!config?'공유 설정을 불러오는 중입니다':'이 기록의 결과를 복사하고 Teams 채팅방 열기'" @click="share"><span v-if="compact" class="share-icons" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" focusable="false"><circle cx="15.5" cy="5.5" r="3" fill="#7B83EB"/><circle cx="21" cy="8" r="2" fill="#5059C9"/><path d="M12 10h8v6a4 4 0 0 1-8 0z" fill="#7B83EB"/><path d="M20 11h4v5a2 2 0 0 1-4 0z" fill="#5059C9"/><rect x="1" y="6" width="13" height="13" rx="2" fill="#6264A7"/><path d="M4.5 9.5h6M7.5 9.5v7" stroke="#fff" stroke-width="1.8" stroke-linecap="square"/></svg><svg viewBox="0 0 20 20" width="13" height="13" fill="none" focusable="false"><path d="M11 3h6v6M17 3l-9 9M8 5H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span><template v-else>Teams에 결과 공유 ↗</template></button>
    <small v-if="error" role="alert">{{error}}</small>
  </div>
  <Teleport to="body">
  <div v-if="opened" class="share-overlay" @keydown.esc.stop="opened=false" @click.self="opened=false">
    <section class="share-dialog glass" role="dialog" aria-modal="true" aria-labelledby="share-title">
      <h2 id="share-title">Teams에 결과 공유</h2>
      <p role="status">{{copyStatus}}</p>
      <label for="share-message">공유 문구 · 결과 링크</label>
      <textarea id="share-message" ref="textBox" :value="message" readonly @focus="$event.target.select()"></textarea>
      <div class="share-actions">
        <button @click="recopy">문구 다시 복사</button>
        <a v-if="config?.teamsUrl" :href="config.teamsUrl" target="_blank" rel="noopener noreferrer">Teams 채팅방 열기 ↗</a>
        <button @click="opened=false">닫기</button>
      </div>
      <small>전송은 Teams에서 직접 눌러 주세요. 링크는 사내망에서 열 수 있습니다.</small>
    </section>
  </div>
  </Teleport>
</template>

<style scoped src="./assets/styles/components/result-share.css"></style>
