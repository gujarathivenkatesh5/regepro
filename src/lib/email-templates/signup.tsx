import * as React from 'react'

import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Link,
  Preview,
  Text,
  Img,
  Section,
} from '@react-email/components'

interface SignupEmailProps {
  siteName: string
  siteUrl: string
  recipient: string
  confirmationUrl: string
}

export const SignupEmail = ({
  siteName,
  siteUrl,
  recipient,
  confirmationUrl,
}: SignupEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head>
      <style>{darkModeCss}</style>
    </Head>
    <Preview>Confirm your email for {siteName}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Section style={{ margin: "0 0 28px" }}><Img src="https://reviewgeniepro.in/android-chrome-192x192.png" width="40" height="40" alt="ReviewGeniePro" style={{ display: "inline-block", verticalAlign: "middle", borderRadius: "10px" }} /><Text style={{ display: "inline-block", verticalAlign: "middle", color: "#101827", fontSize: "20px", fontWeight: "bold", margin: "0 0 0 10px" }}>ReviewGenie<span style={{ color: "#5574FF" }}>Pro</span></Text></Section>
        <Heading style={h1}>Confirm your email</Heading>
        <Text style={text}>
          Thanks for signing up for{' '}
          <Link href={siteUrl} style={link}>
            <strong>{siteName}</strong>
          </Link>
          !
        </Text>
        <Text style={text}>
          Please confirm your email address (
          <Link href={`mailto:${recipient}`} style={link}>
            {recipient}
          </Link>
          ) by clicking the button below:
        </Text>
        <Button className="dm-btn" style={button} href={confirmationUrl}>
          Verify Email
        </Button>
        <Text style={footer}>
          If you didn't create an account, you can safely ignore this email.
        </Text>
      </Container>
    </Body>
  </Html>
)

export default SignupEmail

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
const link = { color: 'inherit', textDecoration: 'underline' }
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
