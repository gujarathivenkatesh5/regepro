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

interface MagicLinkEmailProps {
  siteName: string
  confirmationUrl: string
  token?: string
  verifyUrl?: string
}

export const MagicLinkEmail = ({
  siteName,
  confirmationUrl,
  token,
  verifyUrl,
}: MagicLinkEmailProps) => (
  <EmailLayout
    previewText={
      token
        ? `Your ${siteName} sign-in code is ${token}`
        : `Your sign-in link for ${siteName}`
    }
    badge="One-Tap Sign In"
    heading="Sign in to your account"
    footerSafetyNote="If you did not request this sign-in link, you can safely ignore this email."
  >
    <Text className="dm-text" style={emailBodyText}>
      Use the button below to sign in to <strong>{siteName}</strong> without a
      password{token ? ', or enter the 6-digit code on the sign-in screen' : ''}.
    </Text>

    <EmailActionButton href={confirmationUrl}>Sign In</EmailActionButton>

    {token ? (
      <EmailOtpBox
        code={token}
        label="Or enter this 6-digit sign-in code"
        hint="Handy if you are signing in on a different phone or browser tab:"
        {...(verifyUrl
          ? { actionUrl: verifyUrl, actionLabel: 'Enter Sign-In Code' }
          : {})}
      />
    ) : null}

    <EmailFallbackLink href={confirmationUrl} />

    <EmailNotice>
      This link{token ? ' and code' : ''} expire shortly and can only be used
      once.
    </EmailNotice>
  </EmailLayout>
)

export default MagicLinkEmail
