import { onMounted, onBeforeUnmount } from 'vue'
import { cursorInterval, normalizedCursor } from '../../shared/presence.mjs'

export function usePresenceCursor({ connected, state, selfId, send, sync, enabled = () => true,
  cloud = import.meta.env?.VITE_WHEEL_CLOUD === '1' }) {
  let lastMove = 0, lastSent = 0, visible = false, pending = null, timer = null

  function cancel() {
    clearTimeout(timer)
    timer = pending = null
  }
  function flush() {
    const cursor = pending
    cancel()
    if (!cursor || !connected.value || document.hidden || state.people.length < 2) return
    lastSent = Date.now()
    visible = true
    send('cursor', { visible: true, ...cursor })
  }
  function leave() {
    cancel()
    const person = state.people.find(person => person.id === selfId.value)
    if (person) person.cursor = null
    if (connected.value && (!cloud || visible)) send('cursor', { visible: false })
    visible = false
  }
  function move(event) {
    if (event.pointerType === 'touch' || !enabled() || !connected.value || Date.now() - lastMove < 50) return
    lastMove = Date.now()
    const cursor = normalizedCursor(event.clientX, event.clientY, innerWidth, innerHeight)
    if (!cursor) { leave(); return }
    const person = state.people.find(person => person.id === selfId.value)
    if (person) person.cursor = cursor
    if (cloud) {
      // Send the latest position once per interval, including where the pointer stopped.
      pending = cursor
      const wait = cursorInterval(state.people.length) - (lastMove - lastSent)
      if (wait <= 0) flush()
      else timer ??= setTimeout(flush, wait)
      return
    }
    visible = true
    send('cursor', { visible: true, ...cursor })
  }
  function onVisibility() {
    if (document.hidden) leave()
    else sync()
  }

  onMounted(() => {
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerleave', leave)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', leave)
  })
  onBeforeUnmount(() => {
    cancel()
    document.removeEventListener('pointermove', move)
    document.removeEventListener('pointerleave', leave)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('blur', leave)
  })
  return { leave }
}
