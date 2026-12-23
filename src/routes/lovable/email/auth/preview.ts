import * as React from 'react'
import { render } from '@react-email/render'
import { createFileRoute } from '@tanstack/react-router'
import { SignupEmail } from '@/lib/email-templates/signup'
import { InviteEmail } from '@/lib/email-templates/invite'
import { MagicLinkEmail } from '@/lib/email-templates/magic-link'
import { RecoveryEmail } from '@/lib/email-templates/recovery'
import { EmailChangeEmail } from '@/lib/email-templates/email-change'
import { ReauthenticationEmail } from '@/lib/email-templates/reauthentication'

const EMAIL_TEMPLATES: Record<string, React.ComponentType<any>> = {
  signup: SignupEmail,
  invite: InviteEmail,
  magiclink: MagicLinkEmail,
  recovery: RecoveryEmail,
  email_change: EmailChangeEmail,
  reauthentication: ReauthenticationEmail,
}

// Configuration
const SITE_NAME = "ReviewGeniePro"

// Sample data for preview mode ONLY (not used in actual email sending).
// The sample email uses a fixed placeholder (RFC 6761 .test TLD) so preview
// tooling can always replace it with the actual recipient when sending tests.
const SAMPLE_PROJECT_URL = "https://reviewgeniepro.in"
const SAMPLE_EMAIL = "user@example.test"
const SAMPLE_TOKEN = "482916"
const SAMPLE_DATA: Record<string, object> = {
  signup: {
    siteName: SITE_NAME,
    siteUrl: SAMPLE_PROJECT_URL,
    recipient: SAMPLE_EMAIL,
    confirmationUrl: `${SAMPLE_PROJECT_URL}/auth`,
    token: SAMPLE_TOKEN,
  },
  magiclink: {
    siteName: SITE_NAME,
    confirmationUrl: `${SAMPLE_PROJECT_URL}/wallet`,
    token: SAMPLE_TOKEN,
  },
  recovery: {
    siteName: SITE_NAME,
    confirmationUrl: `${SAMPLE_PROJECT_URL}/reset-password`,
    token: SAMPLE_TOKEN,
  },
  invite: {
    siteName: SITE_NAME,
    siteUrl: SAMPLE_PROJECT_URL,
    confirmationUrl: `${SAMPLE_PROJECT_URL}/auth`,
    token: SAMPLE_TOKEN,
  },
  email_change: {
    siteName: SITE_NAME,
    oldEmail: SAMPLE_EMAIL,
    email: SAMPLE_EMAIL,
    newEmail: "new@example.test",
    confirmationUrl: `${SAMPLE_PROJECT_URL}/account`,
    token: SAMPLE_TOKEN,
  },
  reauthentication: {
    token: SAMPLE_TOKEN,
  },
}

export const Route = createFileRoute("/lovable/email/auth/preview")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = (process.env["INTERNAL_EMAIL_SECRET"] ?? "").trim()

        if (!apiKey) {
          return Response.json(
            { error: 'Server configuration error' },
            { status: 500 }
          )
        }

        // Constant-time Bearer token verification with dedicated INTERNAL_EMAIL_SECRET
        const authHeader = request.headers.get('Authorization') ?? ''
        const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
        const { createHash, timingSafeEqual } = await import('node:crypto')
        const digest = (v: string) => createHash('sha256').update(v, 'utf8').digest()
        if (!provided || !timingSafeEqual(digest(provided), digest(apiKey))) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 })
        }

        let type: string
        try {
          const body = await request.json()
          type = body.type
        } catch {
          return Response.json(
            { error: 'Invalid JSON in request body' },
            { status: 400 }
          )
        }

        const EmailTemplate = EMAIL_TEMPLATES[type]

        if (!EmailTemplate) {
          return Response.json(
            { error: `Unknown email type: ${type}` },
            { status: 400 }
          )
        }

        const sampleData = SAMPLE_DATA[type] || {}
        const html = await render(React.createElement(EmailTemplate, sampleData))

        return new Response(html, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      },
    },
  },
})
