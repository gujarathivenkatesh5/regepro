import * as React from 'react'

import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from '@react-email/components'
import { BRAND, ICON_QUERY } from '@/lib/brand'
import { COMPANY } from '@/lib/company'

export interface EmailLayoutProps {
  previewText: string
  badge?: string
  heading: string
  footerSafetyNote: string
  children: React.ReactNode
}

const SITE_ORIGIN = BRAND.website.replace(/\/+$/, '')
const LOGO_URL = `${SITE_ORIGIN}/android-chrome-192x192.png${ICON_QUERY}`

export function EmailLayout({
  previewText,
  badge,
  heading,
  footerSafetyNote,
  children,
}: EmailLayoutProps) {
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <style>{emailCss}</style>
      </Head>
      <Preview>{previewText}</Preview>
      <Body className="dm-body" style={body}>
        <Container style={outer}>
          <Container className="dm-card" style={card}>
            <Section style={accentBar} />
            <Section style={cardInner}>
              <Section style={headerRow}>
                <Img
                  src={LOGO_URL}
                  width="38"
                  height="38"
                  alt={BRAND.name}
                  style={logoImg}
                />
                <Text className="dm-heading" style={wordmark}>
                  ReviewGenie<span style={{ color: '#5574FF' }}>Pro</span>
                </Text>
              </Section>

              {badge ? (
                <Text className="dm-badge" style={badgeStyle}>
                  {badge}
                </Text>
              ) : null}

              <Heading className="dm-heading" style={h1}>
                {heading}
              </Heading>

              {children}

              <Hr className="dm-divider" style={divider} />
              <Text className="dm-muted" style={safetyText}>
                {footerSafetyNote}
              </Text>
            </Section>
          </Container>

          <Section style={footerSection}>
            <Text className="dm-muted" style={footerLine}>
              Need help? Email{' '}
              <Link href={`mailto:${COMPANY.email}`} className="dm-link" style={footerLink}>
                {COMPANY.email}
              </Link>{' '}
              or call{' '}
              <Link href="tel:+918885288817" className="dm-link" style={footerLink}>
                {COMPANY.phone}
              </Link>
              .
            </Text>
            <Text className="dm-muted" style={footerSub}>
              <Link href={SITE_ORIGIN} className="dm-link" style={footerLink}>
                {BRAND.name}
              </Link>{' '}
              · {BRAND.tagline} · {COMPANY.city}, {COMPANY.country}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  )
}

export function EmailActionButton({
  href,
  children,
}: {
  href: string
  children: React.ReactNode
}) {
  return (
    <Section style={{ margin: '22px 0 18px' }}>
      <Button className="dm-btn" style={button} href={href}>
        {children}
      </Button>
    </Section>
  )
}

export function EmailOtpBox({
  code,
  label = 'Or enter this 6-digit code',
  hint,
  actionUrl,
  actionLabel,
}: {
  code: string
  label?: string
  hint?: string
  actionUrl?: string
  actionLabel?: string
}) {
  return (
    <Section className="dm-otp-box" style={otpBox}>
      <Text className="dm-muted" style={otpLabel}>
        {label}
      </Text>
      <Text className="dm-heading" style={otpCode}>
        {code}
      </Text>
      {hint ? (
        <Text className="dm-muted" style={otpHint}>
          {hint}
        </Text>
      ) : null}
      {actionUrl && actionLabel ? (
        <Text style={otpActionWrap}>
          <Link href={actionUrl} className="dm-link" style={otpActionLink}>
            {actionLabel} →
          </Link>
        </Text>
      ) : null}
    </Section>
  )
}

export function EmailFallbackLink({
  href,
  label = 'If the button does not work, copy and paste this link into your browser:',
}: {
  href: string
  label?: string
}) {
  return (
    <Section className="dm-inset" style={insetBox}>
      <Text className="dm-muted" style={fallbackLabel}>
        {label}
      </Text>
      <Link href={href} className="dm-link" style={fallbackUrl}>
        {href}
      </Link>
    </Section>
  )
}

export function EmailNotice({
  children,
  tone = 'info',
}: {
  children: React.ReactNode
  tone?: 'info' | 'warning'
}) {
  return (
    <Section
      className={tone === 'warning' ? 'dm-warn' : 'dm-notice'}
      style={tone === 'warning' ? noticeWarning : noticeInfo}
    >
      <Text style={tone === 'warning' ? noticeWarningText : noticeInfoText}>
        {children}
      </Text>
    </Section>
  )
}

export const emailBodyText = {
  fontSize: '15px',
  color: '#334155',
  lineHeight: '1.6',
  margin: '0 0 14px',
}

export const emailInlineLink = {
  color: '#3d5afe',
  textDecoration: 'underline',
  fontWeight: '600' as const,
}

const body = {
  backgroundColor: '#f3f5fb',
  fontFamily:
    "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif",
  margin: '0',
  padding: '28px 14px',
}

const outer = {
  maxWidth: '560px',
  margin: '0 auto',
}

const card = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '16px',
  overflow: 'hidden' as const,
  maxWidth: '560px',
}

const accentBar = {
  height: '4px',
  backgroundColor: '#5574FF',
  backgroundImage: 'linear-gradient(90deg, #5574FF 0%, #26D9E8 100%)',
}

const cardInner = {
  padding: '28px 28px 24px',
}

const headerRow = {
  margin: '0 0 20px',
}

const logoImg = {
  display: 'inline-block',
  verticalAlign: 'middle',
  borderRadius: '10px',
  border: '0',
}

const wordmark = {
  display: 'inline-block',
  verticalAlign: 'middle',
  color: '#101827',
  fontSize: '20px',
  fontWeight: '700' as const,
  letterSpacing: '-0.02em',
  margin: '0 0 0 10px',
}

const badgeStyle = {
  display: 'inline-block',
  margin: '0 0 12px',
  padding: '4px 10px',
  borderRadius: '999px',
  backgroundColor: '#eef2ff',
  border: '1px solid #dbe4ff',
  color: '#3d5afe',
  fontSize: '11px',
  fontWeight: '700' as const,
  letterSpacing: '0.04em',
  textTransform: 'uppercase' as const,
}

const h1 = {
  fontSize: '22px',
  lineHeight: '1.3',
  fontWeight: '700' as const,
  letterSpacing: '-0.02em',
  color: '#101827',
  margin: '0 0 14px',
}

const button = {
  backgroundColor: '#5574FF',
  color: '#ffffff',
  fontSize: '15px',
  fontWeight: '600' as const,
  borderRadius: '11px',
  padding: '13px 26px',
  textDecoration: 'none',
  display: 'inline-block',
}

const otpBox = {
  backgroundColor: '#f8faff',
  border: '1.5px dashed #93a8ff',
  borderRadius: '12px',
  padding: '16px 18px',
  margin: '16px 0 18px',
  textAlign: 'center' as const,
}

const otpLabel = {
  fontSize: '11px',
  fontWeight: '700' as const,
  letterSpacing: '0.06em',
  textTransform: 'uppercase' as const,
  color: '#475569',
  margin: '0 0 8px',
}

const otpCode = {
  fontFamily:
    "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace",
  fontSize: '28px',
  lineHeight: '1.2',
  fontWeight: '700' as const,
  letterSpacing: '0.28em',
  color: '#101827',
  margin: '0',
}

const otpHint = {
  fontSize: '12px',
  color: '#64748b',
  margin: '8px 0 0',
}

const otpActionWrap = {
  margin: '10px 0 0',
}

const otpActionLink = {
  fontSize: '13px',
  fontWeight: '600' as const,
  color: '#3d5afe',
  textDecoration: 'underline',
}

const insetBox = {
  backgroundColor: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: '10px',
  padding: '12px 14px',
  margin: '14px 0 16px',
}

const fallbackLabel = {
  fontSize: '12px',
  color: '#64748b',
  margin: '0 0 4px',
}

const fallbackUrl = {
  fontSize: '12px',
  color: '#3d5afe',
  wordBreak: 'break-all' as const,
  textDecoration: 'underline',
}

const noticeInfo = {
  backgroundColor: '#f0f9ff',
  border: '1px solid #bae6fd',
  borderRadius: '10px',
  padding: '11px 14px',
  margin: '14px 0 0',
}

const noticeInfoText = {
  fontSize: '13px',
  lineHeight: '1.5',
  color: '#0c4a6e',
  margin: '0',
}

const noticeWarning = {
  backgroundColor: '#fffbeb',
  border: '1px solid #fde68a',
  borderRadius: '10px',
  padding: '11px 14px',
  margin: '14px 0 0',
}

const noticeWarningText = {
  fontSize: '13px',
  lineHeight: '1.5',
  color: '#92400e',
  margin: '0',
}

const divider = {
  borderColor: '#e2e8f0',
  margin: '22px 0 14px',
}

const safetyText = {
  fontSize: '12px',
  lineHeight: '1.55',
  color: '#64748b',
  margin: '0',
}

const footerSection = {
  padding: '16px 12px 0',
  textAlign: 'center' as const,
}

const footerLine = {
  fontSize: '12px',
  lineHeight: '1.5',
  color: '#64748b',
  margin: '0 0 4px',
}

const footerSub = {
  fontSize: '11px',
  lineHeight: '1.5',
  color: '#94a3b8',
  margin: '0',
}

const footerLink = {
  color: '#3d5afe',
  textDecoration: 'underline',
}

// Rendered as a text child, which React may HTML-escape: keep this CSS free of >, &, and quotes.
const emailCss = `
  @media (prefers-color-scheme: dark) {
    .dm-body { background-color: #0b1220 !important; }
    .dm-card { background-color: #111a2e !important; border-color: #24324d !important; }
    .dm-heading { color: #f1f5f9 !important; }
    .dm-text { color: #cbd5e1 !important; }
    .dm-muted { color: #94a3b8 !important; }
    .dm-link { color: #7dd3fc !important; }
    .dm-badge { background-color: #1e293b !important; border-color: #334155 !important; color: #93c5fd !important; }
    .dm-btn { background-color: #5cc8e6 !important; color: #0b1220 !important; }
    .dm-otp-box { background-color: #0f172a !important; border-color: #5cc8e6 !important; }
    .dm-inset { background-color: #0f172a !important; border-color: #24324d !important; }
    .dm-notice { background-color: #0c2638 !important; border-color: #164e63 !important; }
    .dm-warn { background-color: #2d2007 !important; border-color: #78350f !important; }
    .dm-divider { border-color: #24324d !important; }
  }
  [data-ogsc] .dm-body { background-color: #0b1220 !important; }
  [data-ogsc] .dm-card { background-color: #111a2e !important; border-color: #24324d !important; }
  [data-ogsc] .dm-heading { color: #f1f5f9 !important; }
  [data-ogsc] .dm-text { color: #cbd5e1 !important; }
  [data-ogsc] .dm-muted { color: #94a3b8 !important; }
  [data-ogsc] .dm-link { color: #7dd3fc !important; }
  [data-ogsc] .dm-btn { background-color: #5cc8e6 !important; color: #0b1220 !important; }
  [data-ogsc] .dm-otp-box { background-color: #0f172a !important; border-color: #5cc8e6 !important; }
  [data-ogsb] .dm-btn { background-color: #5cc8e6 !important; color: #0b1220 !important; }
`
