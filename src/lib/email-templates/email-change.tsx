import * as React from 'react'
import { Link, Section, Text } from '@react-email/components'
import {
  EmailActionButton,
  EmailFallbackLink,
  EmailLayout,
  EmailNotice,
  EmailOtpBox,
  emailBodyText,
  emailInlineLink,
} from './EmailLayout'

interface EmailChangeEmailProps {
  siteName: string
  // oldEmail is the user's current address (HookData.OldEmail). For the
  // NEW-recipient half of a secure email_change fanout, `email` equals the
  // recipient (NEW), so the "from" line must render oldEmail to read
  // "from OLD to NEW" instead of "from NEW to NEW".
  oldEmail: string
  email: string
  newEmail: string
  confirmationUrl: string
  token?: string
  verifyUrl?: string
}

export const EmailChangeEmail = ({
  siteName,
  oldEmail,
  newEmail,
  confirmationUrl,
  token,
  verifyUrl,
}: EmailChangeEmailProps) => (
  <EmailLayout
    previewText={`Confirm your email change for ${siteName}`}
    badge="Account Security"
    heading="Confirm your email change"
    footerSafetyNote="If you did not request this change, please reset your password and contact support immediately."
  >
    <Text className="dm-text" style={emailBodyText}>
      A request was made to change the sign-in email for your{' '}
      <strong>{siteName}</strong> account:
    </Text>

    <Section className="dm-inset" style={changeCard}>
      <Text className="dm-muted" style={changeRow}>
        Current email:{' '}
        <Link href={`mailto:${oldEmail}`} className="dm-link" style={emailInlineLink}>
          {oldEmail}
        </Link>
      </Text>
      <Text className="dm-muted" style={{ ...changeRow, marginBottom: '0' }}>
        New email:{' '}
        <Link href={`mailto:${newEmail}`} className="dm-link" style={emailInlineLink}>
          {newEmail}
        </Link>
      </Text>
    </Section>

    <EmailActionButton href={confirmationUrl}>
      Confirm Email Change
    </EmailActionButton>

    {token ? (
      <EmailOtpBox
        code={token}
        label="Or enter this 6-digit confirmation code"
        {...(verifyUrl
          ? { actionUrl: verifyUrl, actionLabel: 'Enter Confirmation Code' }
          : {})}
      />
    ) : null}

    <EmailFallbackLink href={confirmationUrl} />

    <EmailNotice tone="warning">
      Do not confirm this change if you did not initiate it yourself.
    </EmailNotice>
  </EmailLayout>
)

const changeCard = {
  backgroundColor: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: '10px',
  padding: '12px 14px',
  margin: '6px 0 4px',
}

const changeRow = {
  fontSize: '14px',
  color: '#334155',
  lineHeight: '1.5',
  margin: '0 0 6px',
}

export default EmailChangeEmail
