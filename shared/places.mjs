export const TOWER = { lat: 37.5208140305289, lng: 126.88903960161 }
export const LOCATIONS = [
  { name: '강서타워', ...TOWER },
  { name: '원서빌딩', lat: 37.579228437307, lng: 126.98843500354 }
]
export function validPlace(point) {
  return point && typeof point.name==='string' && point.name.trim().length>0 && point.name.length<=32 &&
    Number.isFinite(point.lat) && Math.abs(point.lat)<=90 && Number.isFinite(point.lng) && Math.abs(point.lng)<=180
}
export function cleanLocation(point) {
  if(!validPlace(point))return null
  const name=point.name.trim()
  const preset=LOCATIONS.find(p=>p.name===name)
  if(preset && (preset.lat!==point.lat||preset.lng!==point.lng))return null
  return {name,lat:point.lat,lng:point.lng}
}
export const distanceKm = (p,center=TOWER) => {
  if(typeof p.lat!=='number'||typeof p.lng!=='number'||!Number.isFinite(p.lat)||!Number.isFinite(p.lng))return null
  const r=n=>n*Math.PI/180,a=Math.sin(r(p.lat-center.lat)/2)**2+Math.cos(r(center.lat))*Math.cos(r(p.lat))*Math.sin(r(p.lng-center.lng)/2)**2
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(a)))
}
export const eligible=(p,radius,includeHidden=false)=>!p.sourceMissing&&(includeHidden||!p.excluded)&&distanceKm(p)!==null&&distanceKm(p)<=radius
export const validRadius=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=2&&Math.abs(v*10-Math.round(v*10))<1e-8
