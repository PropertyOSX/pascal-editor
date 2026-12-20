import { expect, test } from 'bun:test'
import {
  CUSTOMER_COOKIE,
  CUSTOMER_TTL,
  customerPrincipal,
  issueCustomerSession,
  renewedCustomerSession,
} from './decoratus-customer-auth'

const key = 'a'.repeat(64)
const env = { PROPERTYOS_TEST_SSO_KEY: key } as unknown as NodeJS.ProcessEnv
const start = 1_800_000_000
const request = (value: string) =>
  new Request('https://studio.example/customer', {
    headers: { cookie: `${CUSTOMER_COOKIE}=${value}` },
  })

test('a customer stays signed in while they work and is signed out after a long idle spell', () => {
  const session = issueCustomerSession('someone', key, start)
  const account = customerPrincipal(request(session), env, start + 10)
  expect(account).toMatch(/^[a-f0-9]{64}$/)
  // A fresh session is not renewed on every request.
  expect(renewedCustomerSession(request(session), env, start + 60)).toBeNull()
  // Past half its life it is renewed: same customer, a full new lifetime.
  const later = start + CUSTOMER_TTL / 2 + 1
  const renewed = renewedCustomerSession(request(session), env, later)
  expect(renewed).not.toBeNull()
  expect(customerPrincipal(request(renewed!), env, later)).toBe(account)
  expect(customerPrincipal(request(renewed!), env, later + CUSTOMER_TTL - 5)).toBe(account)
  // Left alone past the end, it stops working and cannot be renewed.
  expect(customerPrincipal(request(session), env, start + CUSTOMER_TTL + 1)).toBeNull()
  expect(renewedCustomerSession(request(session), env, start + CUSTOMER_TTL + 1)).toBeNull()
})

test('a forged or missing session is never renewed', () => {
  const session = issueCustomerSession('someone', key, start)
  const forged = `${session.slice(0, -1)}${session.endsWith('A') ? 'B' : 'A'}`
  const later = start + CUSTOMER_TTL / 2 + 1
  expect(renewedCustomerSession(request(forged), env, later)).toBeNull()
  expect(
    renewedCustomerSession(new Request('https://studio.example/customer'), env, later),
  ).toBeNull()
  expect(renewedCustomerSession(request(session), {} as NodeJS.ProcessEnv, later)).toBeNull()
})
