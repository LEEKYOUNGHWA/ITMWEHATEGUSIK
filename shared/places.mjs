export function validPlace(point) {
  return point && typeof point.name==='string' && point.name.trim().length>0 && point.name.length<=32 &&
    Number.isFinite(point.lat) && Math.abs(point.lat)<=90 && Number.isFinite(point.lng) && Math.abs(point.lng)<=180
}
export function cleanLocation(point) {
  if(!validPlace(point))return null
  return {name:point.name.trim(),lat:point.lat,lng:point.lng}
}
// Room places live in the database, so callers always pass the center.
export const distanceKm = (p,center) => {
  if(!center)return null
  if(typeof p.lat!=='number'||typeof p.lng!=='number'||!Number.isFinite(p.lat)||!Number.isFinite(p.lng))return null
  const r=n=>n*Math.PI/180,a=Math.sin(r(p.lat-center.lat)/2)**2+Math.cos(r(center.lat))*Math.cos(r(p.lat))*Math.sin(r(p.lng-center.lng)/2)**2
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(a)))
}
export function eligible(p,center,radius,includeHidden=false){
  const distance=distanceKm(p,center)
  return !p.sourceMissing&&(includeHidden||!p.excluded)&&distance!==null&&distance<=radius
}
export const validRadius=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=2&&Math.abs(v*10-Math.round(v*10))<1e-8
