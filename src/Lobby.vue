<script setup>
import {ref,onMounted} from 'vue'
import {LOCATIONS,cleanLocation} from '../shared/places.mjs'
import RoomMap from './RoomMap.vue'
const locating=ref(false)
const point=ref({...LOCATIONS[0]})
const props=defineProps({missing:String})
const rooms=ref([]), busy=ref(false), ready=ref(false), form=ref(false), error=ref(''), name=ref(''), slug=ref('')
onMounted(async()=>{
  document.title='모임방 · 오늘의 돌림판'
  try{
    const res=await fetch('/api/workspaces')
    if(!res.ok)throw Error()
    rooms.value=await res.json()
  }catch{error.value='목록을 불러오지 못했어요. 새로고침해 주세요.'}
  finally{ready.value=true}
})
async function create(){
  if(locating.value||busy.value)return
  if(!cleanLocation(point.value)){error.value='위치 이름과 좌표를 확인해 주세요.';return}
  busy.value=true;error.value=''
  try{
    const res=await fetch('/api/workspaces',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.value.trim(),slug:slug.value.trim().toLowerCase(),location:point.value})})
    const data=await res.json()
    if(!res.ok)throw Error(data.error||'방을 만들지 못했어요.')
    location.assign('/'+data.slug)
  }catch(e){error.value=e.message;busy.value=false}
}
</script>
<template>
<main class="lobby">
  <section>
    <div class="lobby-mark"><i></i> 오늘의 돌림판</div>
    <h1>모임방</h1>
    <p>함께할 방을 선택하세요. 방마다 위치와 기록이 달라요.</p>
    <p v-if="props.missing" role="alert">해당 주소의 방을 찾을 수 없어요.</p>
    <div v-if="!ready">방 목록을 불러오는 중…</div>
    <ul>
      <li v-for="room in rooms" :key="room.slug">
        <a :href="'/'+room.slug"><b>{{room.name}}<small>/{{room.slug}}</small></b><span v-if="room.name!==room.location">⌖ {{room.location}}</span><strong>→</strong></a>
      </li>
    </ul>
    <button v-if="!form" class="add-room" @click="form=true">＋ 방 만들기</button>
    <form v-else @submit.prevent="create">
      <h2>방 만들기</h2>
      <label>방 이름<input v-model="name" required maxlength="40" placeholder="예) 기획팀"></label>
      <label>주소<input v-model="slug" required maxlength="40" pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{0,39}" placeholder="영문, 숫자, 하이픈"></label>
      <small>{{ '/'+(slug.toLowerCase()||'방주소') }} · 목록을 보는 누구나 들어올 수 있어요.</small>
      <RoomMap v-model:busy="locating" v-model="point"/>
      <small>방을 만들면 위치를 변경할 수 없어요.</small>
      <div class="create-actions"><button type="button" @click="form=false;error='';point={...LOCATIONS[0]}">취소</button><button :disabled="busy||locating" type="submit">만들고 입장</button></div>
    </form>
    <p v-if="error" role="alert">{{error}}</p>
  </section>
</main>
</template>
<style scoped>
.lobby{height:100dvh;overflow:auto;background:radial-gradient(ellipse at 82% 0%,#ffe5d6,transparent 65%),#fffaf7;color:#272525;font:15px/1.6 'Malgun Gothic',sans-serif;padding:clamp(36px,11vh,104px) 20px}
.lobby section{max-width:640px;margin:auto}.lobby-mark{display:flex;align-items:center;gap:12px;font-weight:800}
.lobby-mark i{width:34px;height:34px;border-radius:50%;background:radial-gradient(circle,#fff 17%,transparent 19%),conic-gradient(#ee7058 25%,#ffcf6d 25% 50%,#ff934b 50% 75%,#a63620 75%)}
.lobby h1{font-size:42px;letter-spacing:-2px;margin:32px 0 4px}.lobby p{margin:0 0 24px;color:#645d5c}.lobby ul{list-style:none;padding:0;margin:0}
.lobby a,.lobby form,.add-room{border:1px solid #f1ded5;background:white;border-radius:18px;padding:20px 24px;margin:12px 0}
.lobby a{display:flex;align-items:center;gap:14px;text-decoration:none;color:inherit;transition:transform .15s}
.lobby a:hover{transform:translateY(-2px);border-color:#ef5034}.lobby b{flex:1;overflow-wrap:anywhere;font-size:19px}.lobby span{font-size:14px;max-width:38%;overflow-wrap:anywhere}.lobby small{display:block;font-size:13px;color:#766a67;font-weight:400}
.lobby strong{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;color:#df442a;background:#fff0eb;font-size:22px}
.lobby a:focus-visible,.lobby button:focus-visible,.lobby input:focus-visible{outline:3px solid #ef5034;outline-offset:3px}
.lobby a:hover strong{background:#ed5034;color:white}
.lobby-mark{color:#c93b21}
.lobby button,.lobby input{font:inherit}.lobby button{cursor:pointer;font-weight:700}.add-room{width:100%;border:1px dashed #f58e71;color:#bd391f;background:#ffffff80}
.lobby form h2{margin:0}.lobby label{display:block;margin:12px 0;font-weight:700}.lobby input{display:block;width:100%;padding:10px;border-radius:8px;border:1px solid #e6d6cf;margin-top:5px;color:#302b2a;background:white}
.lobby .create-actions{text-align:right;margin-top:18px}.lobby .create-actions button{padding:10px 18px;border-radius:10px;background:#fff0eb;border:0;color:#a63620;margin-left:8px}.lobby .create-actions button[type=submit]{background:#da4529;color:white}.lobby [role=alert]{color:#b23422}
@media(max-width:540px){
 .lobby{padding:36px 18px calc(28px + env(safe-area-inset-bottom));font-size:14px;word-break:keep-all}
 .lobby h1{font-size:32px;margin-top:24px}
 .lobby a,.lobby form,.add-room{padding:16px;border-radius:14px}
 .lobby input,.lobby :deep(input){font-size:16px}
 .lobby strong{color:#da4529}
 .lobby .create-actions button{padding:11px 14px}
}
</style>
