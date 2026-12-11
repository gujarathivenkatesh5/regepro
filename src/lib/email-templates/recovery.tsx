import * as React from 'react'

import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Text,
  Img,
  Section,
} from '@react-email/components'

interface RecoveryEmailProps {
  siteName: string
  confirmationUrl: string
}

export const RecoveryEmail = ({
  siteName,
  confirmationUrl,
}: RecoveryEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head>
      <style>{darkModeCss}</style>
    </Head>
    <Preview>Reset your password for {siteName}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Section style={{ margin: "0 0 28px" }}><Img src="https://reviewgeniepro.in/android-chrome-192x192.png" width="40" height="40" alt="ReviewGeniePro" style={{ display: "inline-block", verticalAlign: "middle", borderRadius: "10px" }} /><Text style={{ display: "inline-block", verticalAlign: "middle", color: "#101827", fontSize: "20px", fontWeight: "bold", margin: "0 0 0 10px" }}>ReviewGenie<span style={{ color: "#5574FF" }}>Pro</span></Text></Section>
        <Heading style={h1}>Reset your password</Heading>
        <Text style={text}>
          We received a request to reset your password for {siteName}. Click
          the button below to choose a new password.
        </Text>
        <Button className="dm-btn" style={button} href={confirmationUrl}>
          Reset Password
        </Button>
        <Text style={footer}>
          If you didn't request a password reset, you can safely ignore this
          email. Your password will not be changed.
        </Text>
      </Container>
    </Body>
  </Html>
)

export default RecoveryEmail

const main = { backgroundColor: '#ffffff', fontFamily: "Manrope, Arial, sans-serif" }
const container = { padding: '28px 25px', borderTop: '4px solid #5574FF' }
const h1 = {
  fontSize: '22px',
  fontWeight: 'bold' as const,
  color: '#101827',
  margin: '0 0 20px',
}
const text = {
  fontSize: '14px',
  color: '#4b5568',
  lineHeight: '1.5',
  margin: '0 0 25px',
}
const button = {
  backgroundColor: '#5574FF',
  color: '#ffffff',
  fontSize: '14px',
  border: '1px solid #5574FF',
  borderRadius: '12px',
  padding: '12px 20px',
  textDecoration: 'none',
}
const footer = { fontSize: '12px', color: '#999999', margin: '30px 0 0' }
// Rendered as a text child, which React may HTML-escape: keep this CSS free of >, &, and quotes.
const darkModeCss = `
  @media (prefers-color-scheme: dark) {
    .dm-btn { background-color: #5cc8e6 !important; color: #0d1b2a !important; }
  }
  [data-ogsc] .dm-btn { background-color: #5cc8e6 !important; color: #0d1b2a !important; }
  [data-ogsb] .dm-btn { background-color: #5cc8e6 !important; color: #0d1b2a !important; }
`
