import { redirect } from 'next/navigation'
import BackOfficePage from './backoffice/page'

export const dynamic = 'force-dynamic'

// Only the PropertyOS Studio deployment changes its default entrypoint.
// The original editor remains available locally and at /backoffice.
export default async function HomePage() {
  if (process.env.AMPLIFY_APP_NAME === 'propertyos-studio') redirect('/customer')
  return <BackOfficePage />
}
