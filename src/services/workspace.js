const parts=globalThis.location?.pathname?.split('/').filter(Boolean)||[]
export const legacy=['christmas','profile','settings','places'].includes(parts[0])
export const slug=legacy||parts[0]==='itm'?'gangseo':parts[0]||'gangseo'
export const lobby=!parts.length
export const scoped=import.meta.env?.DEV || import.meta.env?.VITE_WHEEL_CLOUD==='1'
export const prefix=scoped?'/'+slug:''
export function roomFetch(url,options={}){
  if(!scoped)return globalThis.fetch(url,options)
  return globalThis.fetch(url,{...options,headers:{...options.headers,'X-Wheel-Space':slug}})
}
