// Keep cursor traffic low: 4 updates a second, slowing down as the room fills up.
export const cursorInterval = people => Math.min(1000, Math.max(250, people * 50))

// Cursor coordinates are relative to the full viewport, including its fixed header.
export function normalizedCursor(clientX, clientY, width, height) {
  if (![clientX, clientY, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null
  if (clientX < 0 || clientX > width || clientY < 0 || clientY > height) return null
  return { x: clientX / width, y: clientY / height }
}
