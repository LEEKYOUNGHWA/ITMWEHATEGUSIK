// Per-room labels shared by the server and the screens. Add a room here, then list its
// business category codes in config/source-categories.json under the same id.
export const ROOMS = Object.freeze({
  coffee: Object.freeze({
    id: 'coffee', label: '커피방', short: '커피', icon: '☕',
    eyebrow: { classic: 'COFFEE TOGETHER', retro: '★ 커피는 직장인의 생명수! ★' },
    title: '커피 어디서 마실까?',
    subtitle: { classic: '같이 고르는 커피 한 잔', retro: '잠깐 쉬었다 가도 괜찮아 ☕' },
    spinRetro: '☕ 커피 선정 결재 상신!',
    result: { classic: '🎉 오늘의 커피는', retro: '★ 오늘의 커피 최종 승인 ★' }
  }),
  lunch: Object.freeze({
    id: 'lunch', label: '점심방', short: '점심', icon: '🍚',
    eyebrow: { classic: 'LUNCH TOGETHER', retro: '★ 점심은 직장인의 권리! ★' },
    title: '오늘 점심 뭐 먹지?',
    subtitle: { classic: '오늘도 맛있는 한 끼', retro: '잘 먹고 열심히 놀… 아니, 일하자!' },
    spinRetro: '📝 점심 선정 결재 상신!',
    result: { classic: '🎉 오늘의 점심은', retro: '★ 오늘의 점심 최종 승인 ★' }
  }),
  dinner: Object.freeze({
    id: 'dinner', label: '회식방', short: '회식', icon: '🍻',
    // Few dinner places are registered by hand, so draw from every matching place by default.
    defaultMode: 'all',
    eyebrow: { classic: 'DINNER TOGETHER', retro: '★ 회식도 업무의 연장! ★' },
    title: '오늘 회식 어디로 갈까?',
    subtitle: { classic: '고기 굽고 한잔하는 저녁', retro: '1차는 고기, 2차는… 내일 출근 생각하자 🍺' },
    spinRetro: '🍻 회식 장소 결재 상신!',
    result: { classic: '🎉 오늘의 회식은', retro: '★ 오늘의 회식 최종 승인 ★' }
  })
})
export const ROOM_IDS = Object.keys(ROOMS)
export const DEFAULT_ROOM = 'lunch'
export const roomInfo = id => ROOMS[id] || ROOMS[DEFAULT_ROOM]
export const roomNames = () => ROOM_IDS.map(id => ROOMS[id].label).join(', ')

// A source place joins every room whose category list has its code, plus rooms whose
// name keywords match (config "keywords": { room: { include, exclude, skipCodes } }).
// The first room in ROOM_IDS order stays its primary room for badges and registration.
export function roomsForPlace(place, categories) {
  const code = place?.categoryCode, name = String(place?.name || '')
  return ROOM_IDS.filter(id => {
    if (Array.isArray(categories?.[id]) && categories[id].includes(code)) return true
    const rule = categories?.keywords?.[id]
    if (!rule || rule.skipCodes?.includes(code)) return false
    return (rule.include || []).some(word => name.includes(word)) && !(rule.exclude || []).some(word => name.includes(word))
  })
}
export function roomForCode(code, categories) {
  return roomsForPlace({ categoryCode: code }, categories)[0] || null
}
export const placeRooms = place => place?.rooms?.length ? place.rooms : place?.room ? [place.room] : []
