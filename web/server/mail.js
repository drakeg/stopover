// Email over SMTP, so any provider works. Without SMTP_URL and a site address the app
// still works: accounts are usable right away and password resets need the CLI.
import nodemailer from 'nodemailer'

export function siteUrl() {
  const v = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
  return v ? v.replace(/\/+$/, '') : null
}

export const mailEnabled = () => Boolean(process.env.SMTP_URL && process.env.MAIL_FROM && siteUrl())

let transport
const COPY = {
  confirm: { path: '/confirm', subject: 'Confirm your email', line: 'Open this link to confirm your email and finish creating your account:', life: '24 hours' },
  reset: { path: '/reset', subject: 'Reset your password', line: 'Open this link to choose a new password:', life: '1 hour' },
  email: { path: '/confirm', subject: 'Confirm your new email', line: 'Open this link to use this address for your account:', life: '24 hours' },
}

// The token sits after "#", so it never reaches server logs or a Referer header.
export const tokenLink = (kind, token, base = siteUrl()) => `${base}${COPY[kind].path}#token=${token}`

export async function sendMail(to, subject, text) {
  transport ??= nodemailer.createTransport(process.env.SMTP_URL)
  await transport.sendMail({ from: process.env.MAIL_FROM, to: { name: '', address: to }, subject: subject.replace(/[\r\n]+/g, ' '), text })
}

export async function sendToken(kind, to, token, appName) {
  const { subject, line, life } = COPY[kind]
  await sendMail(to, `${subject}: ${appName}`,
    `${line}\n\n${tokenLink(kind, token)}\n\nThe link works once and expires in ${life}. If you didn't ask for this, ignore this email.\n\n${appName}`)
}
