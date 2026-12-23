import * as React from 'react'
import { Link, Text } from '@react-email/components'
import {
  EmailActionButton,
  EmailFallbackLink,
  EmailLayout,
  EmailNotice,
  EmailOtpBox,
  emailBodyText,
  emailInlineLink,
} from './EmailLayout'

interface InviteEmailProps {
  siteName: string
  siteUrl: string
  confirmationUrl: string
  token?: string
  verifyUrl?: string
}

export const InviteEmail = ({
  siteName,
  siteUrl,
  confirmationUrl,
  token,
  verifyUrl,
}: InviteEmailProps) => (
  <EmailLayout
    previewText={`You've been invited to join ${siteName}`}
    badge="Invitation"
    heading="You've been invited"
    footerSafetyNote="If you were not expecting this invitation, you can safely ignore this email."
  >
    <Text className="dm-text" style={emailBodyText}>
      You have been invited to join{' '}
      <Link href={siteUrl} className="dm-link" style={emailInlineLink}>
        {siteName}
      </Link>
      . Click the button below to accept the invitation and finish setting up
      your account.
    </Text>

    <EmailActionButton href={confirmationUrl}>
      Accept Invitation
    </EmailActionButton>

    {token ? (
      <EmailOtpBox
        code={token}
        label="Or enter this 6-digit invite code"
        hint="Use this code only on the official ReviewGeniePro page below:"
        {...(verifyUrl
          ? { actionUrl: verifyUrl, actionLabel: 'Enter Invite Code' }
          : {})}
      />
    ) : null}

    <EmailFallbackLink href={confirmationUrl} />

    <EmailNotice>
      This invitation link is private to your email address and expires
      automatically for security.
    </EmailNotice>
  </EmailLayout>
)

export default InviteEmail
