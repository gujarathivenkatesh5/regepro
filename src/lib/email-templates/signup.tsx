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
  verifyUrl?: string
}

export const SignupEmail = ({
  siteName,
  siteUrl,
  recipient,
  confirmationUrl,
  token,
  verifyUrl,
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
        label="Or enter this 6-digit verification code"
        hint="Opened this email on another device? Open the verification screen below and enter the code:"
        {...(verifyUrl
          ? { actionUrl: verifyUrl, actionLabel: 'Enter Verification Code' }
          : {})}
      />
    ) : null}

    <EmailFallbackLink href={confirmationUrl} />

    <EmailNotice>
      Confirming your email keeps your business data and notifications secure.
    </EmailNotice>
  </EmailLayout>
)

export default SignupEmail
