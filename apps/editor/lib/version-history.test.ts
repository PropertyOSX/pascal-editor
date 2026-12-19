import { describe, expect, test } from 'bun:test'
import { customerPathAllowed } from './decoratus-customer-auth'
import { restoreInput, versionHistoryEnabled } from './version-history'

describe('version history switch', () => {
  test('is on unless it is set to off', () => {
    expect(versionHistoryEnabled({})).toBe(true)
    expect(versionHistoryEnabled({ PROPERTYOS_VERSION_HISTORY: 'on' })).toBe(true)
    expect(versionHistoryEnabled({ PROPERTYOS_VERSION_HISTORY: '' })).toBe(true)
    expect(versionHistoryEnabled({ PROPERTYOS_VERSION_HISTORY: 'off' })).toBe(false)
    expect(versionHistoryEnabled({ PROPERTYOS_VERSION_HISTORY: ' OFF ' })).toBe(false)
  })

  test('a restore names one whole version', () => {
    expect(restoreInput.safeParse({ version: 3 }).success).toBe(true)
    for (const version of [0, -1, 1.5, '3', undefined])
      expect(restoreInput.safeParse({ version }).success).toBe(false)
  })
})

describe('what a customer may reach', () => {
  test('lists versions with a GET and restores with a POST, nothing else', () => {
    expect(customerPathAllowed('/api/scenes/room-1/revisions', 'GET')).toBe(true)
    expect(customerPathAllowed('/api/scenes/room-1/revisions', 'POST')).toBe(false)
    expect(customerPathAllowed('/api/scenes/room-1/restore', 'POST')).toBe(true)
    expect(customerPathAllowed('/api/scenes/room-1/restore', 'GET')).toBe(false)
    expect(customerPathAllowed('/api/scenes/room-1/restore', 'DELETE')).toBe(false)
  })

  test('reads the published catalogue with a GET, nothing else', () => {
    expect(customerPathAllowed('/api/studio-catalogue', 'GET')).toBe(true)
    expect(customerPathAllowed('/api/studio-catalogue', 'POST')).toBe(false)
  })

  test('still holds deletes back', () => {
    expect(customerPathAllowed('/api/scenes/room-1', 'DELETE')).toBe(false)
  })
})
