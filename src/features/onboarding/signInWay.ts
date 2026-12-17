/**
 * Signing in goes through the GitHub CLI where it can. It can't on a phone or tablet (there is no GitHub CLI there),
 * nor in Safari, which never lets a page reach a program on the computer. There a GitHub key is the way.
 */
export function connectorBlocked(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints ?? 0): 'safari' | 'phone' | null {
  // an iPad asks for the desktop site by saying it is a Mac; a Mac has no touch screen
  if (/iPhone|iPad|iPod|Android|Mobile/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'phone'
  if (/Safari\//.test(ua) && /Version\//.test(ua) && !/Chrome|Chromium|Edg|Firefox|OPR/.test(ua)) return 'safari'
  return null
}
