import * as React from 'react'
import { render } from '@react-email/render'
import { createFileRoute } from '@tanstack/react-router'
import { SignupEmail } from '@/lib/email-templates/signup'
import { InviteEmail } from '@/lib/email-templates/invite'
import { MagicLinkEmail } from '@/lib/email-templates/magic-link'
import { RecoveryEmail } from '@/lib/email-templates/recovery'
import { EmailChangeEmail } from '@/lib/email-templates/email-change'
import { ReauthenticationEmail } from '@/lib/email-templates/reauthentication'

// Configuration
const SITE_NAME = "ReviewGeniePro"

// Sample data for preview mode ONLY (not used in actual email sending).
// The sample email uses a fixed placeholder (RFC 6761 .test TLD) so preview
// tooling can always replace it with the actual recipient when sending tests.
const SAMPLE_PROJECT_URL = "https://reviewgeniepro.in"
const SAMPLE_EMAIL = "user@example.test"
const SAMPLE_TOKEN = "482916"

function createSampleEmailElement(type: string): React.ReactElement | null {
  switch (type) {
    case "signup":
      return React.createElement(SignupEmail, {
        siteName: SITE_NAME,
        siteUrl: SAMPLE_PROJECT_URL,
        recipient: SAMPLE_EMAIL,
        confirmationUrl: `${SAMPLE_PROJECT_URL}/auth`,
        token: SAMPLE_TOKEN,
      })
    case "magiclink":
      return React.createElement(MagicLinkEmail, {
        siteName: SITE_NAME,
        confirmationUrl: `${SAMPLE_PROJECT_URL}/wallet`,
        token: SAMPLE_TOKEN,
      })
    case "recovery":
      return React.createElement(RecoveryEmail, {
        siteName: SITE_NAME,
        confirmationUrl: `${SAMPLE_PROJECT_URL}/reset-password`,
        token: SAMPLE_TOKEN,
      })
    case "invite":
      return React.createElement(InviteEmail, {
        siteName: SITE_NAME,
        siteUrl: SAMPLE_PROJECT_URL,
        confirmationUrl: `${SAMPLE_PROJECT_URL}/auth`,
        token: SAMPLE_TOKEN,
      })
    case "email_change":
      return React.createElement(EmailChangeEmail, {
        siteName: SITE_NAME,
        oldEmail: SAMPLE_EMAIL,
        email: SAMPLE_EMAIL,
        newEmail: "new@example.test",
        confirmationUrl: `${SAMPLE_PROJECT_URL}/account`,
        token: SAMPLE_TOKEN,
      })
    case "reauthentication":
      return React.createElement(ReauthenticationEmail, {
        token: SAMPLE_TOKEN,
      })
    default:
      return null
  }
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

        const element = createSampleEmailElement(type)

        if (!element) {
          return Response.json(
            { error: `Unknown email type: ${type}` },
            { status: 400 }
          )
        }

        const html = await render(element)

        return new Response(html, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      },
    },
  },
})
