<script setup>
import {ref,watch,onMounted,onBeforeUnmount} from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {validPlace} from '../shared/places.mjs'
const props=defineProps({places:{type:Array,default:()=>[]}})
const point=defineModel({required:true})
const busy=defineModel('busy',{default:false})
const el=ref(),notice=ref('')
let map,pin,zone,seq=0
// A moved pin no longer matches the place it started from.
const pointName=()=>!point.value.name||props.places.some(p=>p.name===point.value.name)?'직접 선택':point.value.name
function setPoint(lat,lng){
  const name=pointName()
  point.value={name,lat:Number(lat.toFixed(6)),lng:Number(lng.toFixed(6))}
}
function preset(p){
  cancel()
  point.value={...p}
}
function cancel(){seq++;busy.value=false;notice.value=''}
function here(){
  cancel()
  const id=seq
  busy.value=true
  const failed=()=>{
    if(id!==seq)return
    busy.value=false
    notice.value='현재 위치를 확인할 수 없어요. 지도에서 직접 선택해 주세요.'
  }
  if(!navigator.geolocation)return failed()
  navigator.geolocation.getCurrentPosition(({coords})=>{
    if(id!==seq)return
    busy.value=false
    setPoint(coords.latitude,coords.longitude)
  },failed,{enableHighAccuracy:true,timeout:10000,maximumAge:30000})
}
function manual(key,event){
  cancel()
  const name=pointName()
  point.value={...point.value,name,[key]:event.target.value===''?'':Number(event.target.value)}
}
onMounted(()=>{
  const p=point.value
  map=L.map(el.value,{scrollWheelZoom:false}).setView([p.lat,p.lng],15)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map)
  zone=L.circle([p.lat,p.lng],{radius:1000,weight:1,color:'#ed5034',fillOpacity:.06,interactive:false}).addTo(map)
  const icon=L.divIcon({className:'pick-pin',iconSize:[30,38],iconAnchor:[15,37],html:'<svg viewBox="0 0 30 38"><path fill="#ea573e" stroke="white" stroke-width="2" d="M15 36Q1 23 1 15a14 14 0 0 1 28 0Q29 23 15 36"/><circle fill="white" cx="15" cy="15" r="5"/></svg>'})
  pin=L.marker([p.lat,p.lng],{icon,draggable:true,title:'추첨 기준점'}).addTo(map)
  function pick(latlng){cancel();const p=latlng.wrap();setPoint(p.lat,p.lng)}
  pin.on('dragend',()=>pick(pin.getLatLng()))
  map.on('click',e=>pick(e.latlng))
})
watch(()=>[point.value.lat,point.value.lng],([lat,lng])=>{
  if(!map||!validPlace({lat,lng,name:'위치'}))return
  pin.setLatLng([lat,lng]);zone.setLatLng([lat,lng])
  map.panTo([lat,lng],{animate:false})
})
onBeforeUnmount(()=>{cancel();map?.remove()})
</script>
<template>
  <section class="room-point">
    <h3>방의 기준 위치</h3>
    <div class="presets">
      <button v-for="p in places" type="button" :key="p.name+p.lat+p.lng" :aria-pressed="point.lat===p.lat&&point.lng===p.lng" @click="preset(p)">{{p.name}}</button>
      <button type="button" :disabled="busy" @click="here">{{busy?'확인 중…':'⌖ 현재 위치'}}</button>
    </div>
    <div class="pin-map" ref="el" aria-label="지도에서 방의 위치 선택"></div>
    <p>지도를 클릭하거나 핀을 옮기세요. 저장한 좌표는 방 전체에 공유됩니다.</p>
    <p v-if="notice" role="alert">{{notice}}</p>
    <label>위치 이름<input v-model.trim="point.name" required maxlength="32" placeholder="예) 본사 앞"></label>
    <div class="coordinates">
      <label>위도<input :value="point.lat" @input="manual('lat',$event)" type="number" min="-90" max="90" required step="any"></label>
      <label>경도<input :value="point.lng" @input="manual('lng',$event)" type="number" min="-180" max="180" required step="any"></label>
    </div>
  </section>
</template>
<style scoped>
.room-point{border-top:1px solid #f1ded5;margin-top:20px;padding-top:16px}
.room-point h3{font-size:16px;margin:0 0 12px}
.presets,.coordinates{display:flex;gap:8px;flex-wrap:wrap}
.presets button{background:#fff5ef;border:1px solid #f1ded5;color:#a63620;border-radius:9px;padding:8px 12px;cursor:pointer;font-weight:700}
.presets button[aria-pressed=true]{color:white;background:#cf4126}
.pin-map{height:clamp(210px,32vh,320px);border-radius:14px;margin:14px 0 8px;cursor:crosshair;isolation:isolate;z-index:0}
.room-point p{font-size:13px;color:#645d5c;margin:6px 0}
.room-point label{display:block;font-weight:700;font-size:14px}
.coordinates label{flex:1;min-width:110px}
.room-point input{width:100%;margin-top:4px;padding:9px;border-radius:8px;border:1px solid #e6d6cf;color:#302b2a;background:white;font-size:15px}
</style>
