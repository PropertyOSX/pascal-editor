import { NextResponse } from 'next/server'
import { DECORATUS_ORIGIN, verifyHandoff } from '@/lib/decoratus-handoff'
import { customerCookie, issueCustomerSession } from '@/lib/decoratus-customer-auth'
import { sessionCookie } from '@/lib/self-host-auth'
export const dynamic='force-dynamic'

export async function POST(request: Request) {
  const key=process.env.PROPERTYOS_TEST_SSO_KEY
  const origin=request.headers.get('origin')
  if(!key || origin!==DECORATUS_ORIGIN) return new NextResponse(null,{status:403})
  if(Number(request.headers.get('content-length'))>4096) return new NextResponse(null,{status:413})
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return new NextResponse(null,{status:415})
  const form=await request.formData().catch(()=>null)
  const ticket=form?.get('ticket')
  const subject=typeof ticket==='string'?verifyHandoff(ticket,key):null
  if(!subject) return new NextResponse(null,{status:403})
  const response=new NextResponse(null,{status:303,headers:{Location:'/customer','Cache-Control':'no-store'}})
  response.headers.append('Set-Cookie',sessionCookie(request,'',0))
  response.headers.append('Set-Cookie',customerCookie(issueCustomerSession(subject,key)))
  return response
}
