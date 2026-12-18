import assert from 'node:assert/strict'
import {issueHandoff,verifyHandoff} from '../apps/editor/lib/decoratus-handoff.ts'
import {issueCustomerSession,customerPrincipal,customerDataDir,customerPathAllowed,CUSTOMER_COOKIE} from '../apps/editor/lib/decoratus-customer-auth.ts'
const key='a'.repeat(64),now=1700000000,env={PROPERTYOS_TEST_SSO_KEY:key}
const ticket=issueHandoff('identity-1',key,now)
assert.equal(verifyHandoff(ticket,key,now),'identity-1')
assert.equal(verifyHandoff(ticket,key,now+45),null)
assert.equal(verifyHandoff(ticket,'b'.repeat(64),now),null)
assert.equal(verifyHandoff(ticket.slice(0,-1)+'?',key,now),null)
assert.equal(verifyHandoff(ticket,key,now-1),null)
const token=issueCustomerSession('identity-1',key,now)
const req=(value)=>new Request('https://propertyos-studio.amplify.app/customer',{headers:{cookie:CUSTOMER_COOKIE+'='+value}})
const a=customerPrincipal(req(token),env,now),b=customerPrincipal(req(issueCustomerSession('identity-2',key,now)),env,now)
assert(a && b && a!==b)
assert.notEqual(customerDataDir(a),customerDataDir(b))
assert.equal(customerPrincipal(req(token),env,now+3600),null)
assert.equal(customerPrincipal(req(token),{},now),null)
assert.equal(customerPrincipal(req(token.slice(0,-1)+'?'),env,now),null)
assert.equal(customerPrincipal(new Request('https://x.test',{headers:{cookie:'pascal_session=admin'}}),env,now),null)
for(const [path,method] of [['/customer','GET'],['/customer/abc','GET'],['/api/customer','POST'],['/api/scenes/abc','PUT'],['/api/scenes/abc/events','GET'],['/api/scenes/abc/thumbnail','POST']]) assert(customerPathAllowed(path,method))
for(const [path,method] of [['/backoffice','GET'],['/project/abc','GET'],['/settings','GET'],['/api/scenes','GET'],['/api/scenes','POST'],['/api/scenes/abc','DELETE'],['/api/scenes/abc/share','POST'],['/api/artifacts/abc','GET']]) assert(!customerPathAllowed(path,method))
console.log('PASS: signed handoff, expiry, tampering, distinct account workspaces, customer-only route allowlist')
