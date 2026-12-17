import { describe, expect, test } from 'bun:test'
import { linkAtStart } from '../connector/gh-sprawniej/flow'

describe('a connect link as gh sprawniej starts', () => {
  test('in a terminal, always: the person ran it to connect this browser, whatever else is connected', () => {
    expect(linkAtStart({ terminal: true, paired: false })).toBe(true)
    expect(linkAtStart({ terminal: true, paired: true })).toBe(true)
  })
  test('run by a script with nothing connected yet: one, so the browser can connect', () => expect(linkAtStart({ terminal: false, paired: false })).toBe(true))
  test('run by a script with a browser connected already: none', () => expect(linkAtStart({ terminal: false, paired: true })).toBe(false))
})
