import * as React from 'react'
import { Text } from '@react-email/components'
import {
  EmailActionButton,
  EmailFallbackLink,
  EmailLayout,
  EmailNotice,
  EmailOtpBox,
  emailBodyText,
} from './EmailLayout'

interface RecoveryEmailProps {
  siteName: string
  confirmationUrl: string
  token?: string
}

export const RecoveryEmail = ({
  siteName,
  confirmationUrl,
  token,
}: RecoveryEmailProps) => (
  <EmailLayout
    previewText={
      token
        ? `Reset your ${siteName} password — code ${token}`
        : `Reset your password for ${siteName}`
    }
    badge="Password Reset"
    heading="Reset your password"
    footerSafetyNote="If you did not request a password reset, you can safely ignore this email. Your password has not been changed."
  >
    <Text className="dm-text" style={emailBodyText}>
      We received a request to reset your password for{' '}
      <strong>{siteName}</strong>. Click the button below to choose a new
      password{token ? ', or enter the verification code on the reset page' : ''}.
    </Text>

    <EmailActionButton href={confirmationUrl}>Reset Password</EmailActionButton>

    {token ? (
      <EmailOtpBox
        code={token}
        label="Or enter this reset code"
        hint="Type this code on the Sign in / Forgot password page or at /reset-password."
      />
    ) : null}

    <EmailFallbackLink href={confirmationUrl} />

    <EmailNotice>
      This reset link{token ? ' and code' : ''} expire after a short time and
      can only be used once. For your security, never share this email with
      anyone.
    </EmailNotice>
  </EmailLayout>
)

export default RecoveryEmail
