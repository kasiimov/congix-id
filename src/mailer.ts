import nodemailer, { Transporter } from 'nodemailer';
import { config } from './config';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!config.smtp) {
    return null;
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
  }

  return transporter;
}

export async function sendMail(mail: Mail): Promise<void> {
  const transport = getTransporter();

  if (!transport) {
    // Development transport: the message is written to the log so the link can
    // be picked up locally. Production without SMTP is rejected by config.
    console.log(`[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}\n${mail.text}`);
    return;
  }

  await transport.sendMail({
    from: config.mailFrom,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
  });
}
