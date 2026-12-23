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

interface SignupEmailProps {
  siteName: string
  siteUrl: string
  recipient: string
  confirmationUrl: string
  token?: string
}

export const SignupEmail = ({
  siteName,
  siteUrl,
  recipient,
  confirmationUrl,
  token,
}: SignupEmailProps) => (
  <EmailLayout
    previewText={
      token
        ? `Confirm your ${siteName} account — code ${token}`
        : `Confirm your email for ${siteName}`
    }
    badge="Welcome"
    heading="Confirm your email"
    footerSafetyNote="If you did not create this account, you can safely ignore this email."
  >
    <Text className="dm-text" style={emailBodyText}>
      Thanks for signing up for{' '}
      <Link href={siteUrl} className="dm-link" style={emailInlineLink}>
        {siteName}
      </Link>
      . Please confirm your email address (
      <Link href={`mailto:${recipient}`} className="dm-link" style={emailInlineLink}>
        {recipient}
      </Link>
      ) to activate your account.
    </Text>

    <EmailActionButton href={confirmationUrl}>Verify Email</EmailActionButton>

    {token ? (
      <EmailOtpBox
        code={token}
        label="Or enter this verification code"
        hint="Type this code on the confirmation screen if you opened this email on another device."
      />
    ) : null}

    <EmailFallbackLink href={confirmationUrl} />

    <EmailNotice>
      Confirming your email keeps your business data and notifications secure.
    </EmailNotice>
  </EmailLayout>
)

export default SignupEmail
