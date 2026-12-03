import { config } from './config';
import { Mail, sendMail } from './mailer';

export function sendVerificationEmail(email: string, token: string): Promise<void> {
  const mail: Mail = {
    to: email,
    subject: 'Confirm your Congix ID email',
    text: [
      'Confirm your email address by opening this link:',
      `${config.appUrl}/verify-email?token=${encodeURIComponent(token)}`,
      '',
      'If you did not create this account, you can ignore this email.',
    ].join('\n'),
  };
  return sendMail(mail);
}

export function sendPasswordResetEmail(email: string, token: string): Promise<void> {
  const mail: Mail = {
    to: email,
    subject: 'Reset your Congix ID password',
    text: [
      'Set a new password by opening this link:',
      `${config.appUrl}/reset-password?token=${encodeURIComponent(token)}`,
      '',
      'The link expires in 30 minutes. If you did not ask for a reset, ignore this email.',
    ].join('\n'),
  };
  return sendMail(mail);
}
