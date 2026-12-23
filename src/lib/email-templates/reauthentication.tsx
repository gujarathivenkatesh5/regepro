import * as React from 'react'
import { Text } from '@react-email/components'
import {
  EmailLayout,
  EmailNotice,
  EmailOtpBox,
  emailBodyText,
} from './EmailLayout'

interface ReauthenticationEmailProps {
  token: string
}

export const ReauthenticationEmail = ({ token }: ReauthenticationEmailProps) => (
  <EmailLayout
    previewText={`Your verification code is ${token}`}
    badge="Verification"
    heading="Confirm your identity"
    footerSafetyNote="If you did not request this verification code, someone may be trying to access your account — consider changing your password."
  >
    <Text className="dm-text" style={emailBodyText}>
      Enter the one-time verification code below to confirm this sensitive
      action on your ReviewGeniePro account:
    </Text>

    <EmailOtpBox
      code={token}
      label="Your one-time code"
      hint="This code expires shortly and works only once."
    />

    <EmailNotice tone="warning">
      Never share this code with anyone. ReviewGeniePro support will never ask
      you to read out a verification code.
    </EmailNotice>
  </EmailLayout>
)

export default ReauthenticationEmail
