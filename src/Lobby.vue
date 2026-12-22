<script setup>
import {ref,computed,onMounted} from 'vue'
import {cleanLocation} from '../shared/places.mjs'
import RoomMap from './RoomMap.vue'
const locating=ref(false)
// Only centers the map when no room exists yet.
const emptyPoint={name:'',lat:37.5665,lng:126.978}
const point=ref({...emptyPoint})
const props=defineProps({missing:String})
const rooms=ref([]), busy=ref(false), ready=ref(false), form=ref(false), error=ref(''), name=ref(''), slug=ref('')
// Offer the places of existing rooms, once each.
const places=computed(()=>[...new Map(rooms.value.map(({location:name,lat,lng})=>[[name,lat,lng].join('/'),{name,lat,lng}])).values()])
function resetPoint(){point.value={...(places.value[0]||emptyPoint)}}
onMounted(async()=>{
  document.title='돌려돌려돌림판'
  try{
    const res=await fetch('/api/workspaces')
    if(!res.ok)throw Error()
    rooms.value=await res.json()
    resetPoint()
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
    <h1 aria-label="돌려돌려돌림판"><i aria-hidden="true"></i><em>돌려</em><em>돌려</em>돌림판<i aria-hidden="true"></i></h1>
    <p v-if="props.missing" role="alert">해당 주소의 방을 찾을 수 없어요.</p>
    <div v-if="!ready">방 목록을 불러오는 중…</div>
    <ul>
      <li v-for="room in rooms" :key="room.slug">
        <a :href="'/'+room.slug"><b>{{room.name}}<small>/{{room.slug}}</small></b><strong>→</strong></a>
      </li>
    </ul>
    <button v-if="!form" class="add-room" :disabled="!ready" @click="form=true">＋ 방 만들기</button>
    <form v-else @submit.prevent="create">
      <h2>방 만들기</h2>
      <label>방 이름<input v-model="name" required maxlength="40" placeholder="예) 기획팀"></label>
      <label>주소<input v-model="slug" required maxlength="40" pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{0,39}" placeholder="영문, 숫자, 하이픈"></label>
      <small>{{ '/'+(slug.toLowerCase()||'방주소') }} · 목록을 보는 누구나 들어올 수 있어요.</small>
      <RoomMap v-model:busy="locating" v-model="point" :places="places"/>
      <small>방을 만들면 위치를 변경할 수 없어요.</small>
      <div class="create-actions"><button type="button" @click="form=false;error='';resetPoint()">취소</button><button :disabled="busy||locating" type="submit">만들고 입장</button></div>
    </form>
    <a v-if="!form" class="design-link" href="/design">설계 문서 ↗</a>
    <p v-if="error" role="alert">{{error}}</p>
  </section>
</main>
</template>
<style scoped>
.lobby{height:100dvh;overflow:auto;background:radial-gradient(ellipse at 82% 0%,#ffe5d6,transparent 65%),#fffaf7;color:#272525;font:15px/1.6 'Malgun Gothic',sans-serif;padding:clamp(36px,11vh,104px) 20px}
.lobby section{max-width:640px;margin:auto}
@font-face{font-family:LobbyJua;src:url('/fonts/Jua-Regular.ttf') format('truetype');font-display:swap}
.lobby h1{display:flex;align-items:center;justify-content:center;font:400 clamp(31px,9vw,58px)/1.35 LobbyJua,sans-serif;color:#432820;letter-spacing:-.045em;margin:6px 0 32px;text-shadow:0 4px #ffdec8;white-space:nowrap}
.lobby h1 em{font-style:normal;color:#ee5034;transform:rotate(-6deg) translateY(-2px);margin-right:.06em}
.lobby h1 em+em{color:#ff822b;transform:rotate(4deg) translateY(2px)}
.lobby h1 i{position:relative;width:.62em;height:.62em;margin:0 .32em;background:radial-gradient(circle,#ffb527 13%,transparent 15%) 0 0/100% 100%}
.lobby h1 i:before,.lobby h1 i:after{content:'';position:absolute;width:.09em;height:.27em;border-radius:8px;background:#f85e3f;transform:rotate(-40deg);top:-.16em;right:.09em}
.lobby h1 i:after{top:.53em;right:.3em;transform:rotate(66deg);background:#ff962b}
.lobby h1 i:last-child{transform:scaleX(-1) rotate(-12deg)}
.lobby li a{box-shadow:0 5px 0 #ffeadb; margin:16px 0}
.lobby li a:before{content:'';width:38px;height:38px;border:3px solid white;box-shadow:0 0 0 2px #ffb899;flex:none;border-radius:50%;background:radial-gradient(circle,white 17%,transparent 19%),repeating-conic-gradient(from -20deg,#f85837 0 45deg,#ffb939 45deg 90deg,#ff8553 90deg 135deg,#ffe3a3 135deg 180deg)}
.lobby li:nth-child(even) a:before{transform:rotate(35deg);filter:hue-rotate(-12deg)}
.lobby p{margin:0 0 24px;color:#645d5c}.lobby ul{list-style:none;padding:0;margin:0}
.lobby a,.lobby form,.add-room{border:1px solid #f1ded5;background:white;border-radius:18px;padding:20px 24px;margin:12px 0}
.lobby a{display:flex;align-items:center;gap:14px;text-decoration:none;color:inherit;transition:transform .15s}
.lobby a:hover{transform:translateY(-2px);border-color:#ef5034}.lobby b{flex:1;overflow-wrap:anywhere;font-size:19px}.lobby span{font-size:14px;max-width:38%;overflow-wrap:anywhere}.lobby small{display:block;font-size:13px;color:#766a67;font-weight:400}
.lobby strong{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;color:#df442a;background:#fff0eb;font-size:22px}
.lobby a:focus-visible,.lobby button:focus-visible,.lobby input:focus-visible{outline:3px solid #ef5034;outline-offset:3px}
.lobby a.design-link{display:block;background:none;border:none;padding:6px;text-align:center;font-size:13px;color:#8b5142}
.lobby a:hover strong{background:#ed5034;color:white}
.lobby button,.lobby input{font:inherit}.lobby button{cursor:pointer;font-weight:700}.add-room{width:100%;border:1px dashed #f58e71;color:#bd391f;background:#ffffff80}
.lobby form h2{margin:0}.lobby label{display:block;margin:12px 0;font-weight:700}.lobby input{display:block;width:100%;padding:10px;border-radius:8px;border:1px solid #e6d6cf;margin-top:5px;color:#302b2a;background:white}
.lobby .create-actions{text-align:right;margin-top:18px}.lobby .create-actions button{padding:10px 18px;border-radius:10px;background:#fff0eb;border:0;color:#a63620;margin-left:8px}.lobby .create-actions button[type=submit]{background:#da4529;color:white}.lobby [role=alert]{color:#b23422}
@media(max-width:540px){
 .lobby{padding:36px 18px calc(28px + env(safe-area-inset-bottom));font-size:14px;word-break:keep-all}
 .lobby h1{margin:18px 0 26px}.lobby li a:before{width:30px;height:30px}
 .lobby a,.lobby form,.add-room{padding:16px;border-radius:14px}
 .lobby input,.lobby :deep(input){font-size:16px}
 .lobby strong{color:#da4529}
 .lobby .create-actions button{padding:11px 14px}
}
</style>
