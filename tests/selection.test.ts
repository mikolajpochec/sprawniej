import { describe, expect, test } from 'bun:test'
import { changeTargets } from '@/features/issues/selection'

describe('changeTargets', () => {
  test('nothing picked: just the row', () => {
    expect(changeTargets('a', [])).toEqual(['a'])
  })
  test('the row is one of the picked: all of them', () => {
    expect(changeTargets('b', ['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
  })
  test('other issues picked, not this row: just the row', () => {
    expect(changeTargets('d', ['a', 'b'])).toEqual(['d'])
  })
  test('only this row picked: just the row', () => {
    expect(changeTargets('a', ['a'])).toEqual(['a'])
  })
})
