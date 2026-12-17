import { describe, expect, test } from 'bun:test'
import { connectorBlocked } from '@/features/onboarding/signInWay'

const UA = {
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1',
  ipadSafari: 'Mozilla/5.0 (iPad; CPU OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
}

describe('where the GitHub CLI can’t be used', () => {
  test('computers with Chrome, Edge or Firefox can use it', () => {
    for (const ua of [UA.chromeMac, UA.edgeWin, UA.firefoxLinux]) expect([ua, connectorBlocked(ua)]).toEqual([ua, null])
  })
  test('Safari on a Mac can’t reach a program on the computer', () => {
    expect(connectorBlocked(UA.safariMac)).toBe('safari')
  })
  test('phones and tablets have no GitHub CLI', () => {
    for (const ua of [UA.iphoneChrome, UA.ipadSafari, UA.android]) expect([ua, connectorBlocked(ua)]).toEqual([ua, 'phone'])
  })
  test('an iPad that says it is a Mac is still a tablet', () => {
    expect(connectorBlocked(UA.safariMac, 5)).toBe('phone')
  })
})
