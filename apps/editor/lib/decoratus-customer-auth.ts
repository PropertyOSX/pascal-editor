import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import { validKey } from './decoratus-handoff'

export const CUSTOMER_COOKIE = 'propertyos_customer_test'
export const CUSTOMER_TTL = 28800

function mac(payload: string, key: string) {
  return createHmac('sha256',key).update('propertyos-customer-session-v1.'+payload).digest('base64url')
}
export function issueCustomerSession(subject: string, key: string, now=Math.floor(Date.now()/1000)) {
  if (!validKey(key) || !subject) throw Error('Invalid customer session')
  // Immutable provider subject, never email, determines the distinct test workspace.
  const account = createHash('sha256').update('decoratus-auth:'+subject).digest('hex')
  const payload = account+'.'+(now+CUSTOMER_TTL)
  return payload+'.'+mac(payload,key)
}
/**
 * A fresh cookie value for a signed-in customer whose session is past half its life, so someone
 * who keeps working is never signed out mid-edit. Null when not signed in or not yet due.
 */
export function renewedCustomerSession(request: Request, env=process.env, now=Math.floor(Date.now()/1000)): string | null {
  const key=env.PROPERTYOS_TEST_SSO_KEY
  const account=customerPrincipal(request,env,now)
  if (!account || !validKey(key)) return null
  const expiry=Number(new RegExp(CUSTOMER_COOKIE+'='+account+'\\.(\\d{1,12})\\.').exec(request.headers.get('cookie')||'')?.[1])
  if (!Number.isFinite(expiry) || expiry-now>CUSTOMER_TTL/2) return null
  const payload=account+'.'+(now+CUSTOMER_TTL)
  return payload+'.'+mac(payload,key)
}
export function customerPrincipal(request: Request, env=process.env, now=Math.floor(Date.now()/1000)): string | null {
  const key=env.PROPERTYOS_TEST_SSO_KEY
  if (!validKey(key)) return null
  const matches=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(CUSTOMER_COOKIE+'='))
  if(matches.length!==1) return null
  const value=matches[0]!.slice(CUSTOMER_COOKIE.length+1)
  const m=/^([a-f0-9]{64})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(value)
  if (!m || Number(m[2])<=now || Number(m[2])>now+CUSTOMER_TTL) return null
  const expected=Buffer.from(mac(m[1]+'.'+m[2],key)), actual=Buffer.from(m[3]!)
  if(actual.length!==expected.length || !timingSafeEqual(actual,expected)) return null
  return m[1]!
}
export function customerCookie(value: string, maxAge=CUSTOMER_TTL) {
  return CUSTOMER_COOKIE+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+maxAge
}
export function customerDataDir(principal: string) {
  if(!/^[a-f0-9]{64}$/.test(principal)) throw Error('Invalid workspace')
  return join('/tmp/propertyos-customer-test',principal)
}
export function customerPathAllowed(path: string, method: string) {
  if ((path==='/customer' || /^\/customer\/[a-z0-9-]{1,64}$/.test(path)) && (method==='GET'||method==='HEAD')) return true
  if (path==='/api/customer' && method==='POST') return true
  if (/^\/api\/scenes\/[a-z0-9-]{1,64}$/.test(path) && ['GET','PUT','PATCH'].includes(method)) return true
  if (/^\/api\/scenes\/[a-z0-9-]{1,64}\/events$/.test(path) && method==='GET') return true
  if (/^\/api\/scenes\/[a-z0-9-]{1,64}\/thumbnail$/.test(path) && ['GET','POST'].includes(method)) return true
  if (/^\/api\/scenes\/[a-z0-9-]{1,64}\/revisions$/.test(path) && method==='GET') return true
  if (/^\/api\/scenes\/[a-z0-9-]{1,64}\/restore$/.test(path) && method==='POST') return true
  if (/^\/api\/scenes\/[a-z0-9-]{1,64}\/reset$/.test(path) && method==='POST') return true
  if (/^\/api\/customer\/properties\/property-[a-f0-9-]{36}$/.test(path) && ['PATCH','DELETE'].includes(method)) return true
  if (/^\/api\/customer\/properties\/property-[a-f0-9-]{36}\/rooms$/.test(path) && method==='POST') return true
  if (/^\/api\/customer\/rooms\/[a-z0-9-]{1,64}$/.test(path) && method==='DELETE') return true
  if (path==='/api/studio-catalogue' && method==='GET') return true
  if (path==='/api/designs' && ['GET','POST'].includes(method)) return true
  if (/^\/api\/designs\/design-[a-f0-9-]{36}$/.test(path) && ['POST','DELETE'].includes(method)) return true
  if (/^\/api\/designs\/design-[a-f0-9-]{36}\/[a-z0-9.-]{1,40}$/.test(path) && method==='GET') return true
  if (path==='/api/renders' && method==='GET') return true
  if (/^\/api\/renders\/[A-Za-z0-9._-]{8,200}$/.test(path) && method==='DELETE') return true
  if (/^\/api\/renders\/[A-Za-z0-9._-]{8,200}\/[a-z]{1,10}$/.test(path) && ['GET','POST'].includes(method)) return true
  if (path==='/api/designs/staff' && method==='POST') return true
  if (path==='/api/photo-render' && ['GET','POST'].includes(method)) return true
  return false
}
