import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { AppCard } from '@/components/app-shell'
import { resolvePublicUrl } from '@/lib/public-url'
import { safeNextPath } from '@/lib/safe-next-path'
import { LoginForm } from './login-form'

export const dynamic = 'force-dynamic'
export function generateMetadata(): Metadata {
  return { title: process.env.AMPLIFY_APP_NAME === 'propertyos-studio' ? 'Sign in · PropertyOS Studio' : 'Sign in · Pascal' }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const studio = process.env.PASCAL_AUTH === 'decoratus'
  const propertyOS = process.env.AMPLIFY_APP_NAME === 'propertyos-studio'
  const { next } = await searchParams
  const origin = resolvePublicUrl(
    new Request('http://localhost/login', { headers: await headers() }),
  )
  return (
    <AppCard brandName={propertyOS ? 'PropertyOS Studio' : undefined}>
      <h1 className="mt-6 font-semibold text-lg">
        {propertyOS ? 'Sign in to your studio' : studio ? 'Decoratus Design Studio' : 'Sign in to this editor'}
      </h1>
      <p className="mt-1 text-muted-foreground text-sm">
        {studio ? (
          <>
            Private staging for the designated owner. Enter your verified Design Studio account
            password.{' '}
            <a href="https://decoratus.co.uk/studio/" className="underline">
              Register or manage your account
            </a>
          </>
        ) : (
          'Enter the admin password set for this instance.'
        )}
      </p>
      <LoginForm next={safeNextPath(next || (studio || propertyOS ? '/customer' : undefined), origin)} />
    </AppCard>
  )
}
