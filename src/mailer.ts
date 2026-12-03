export interface Mail {
  to: string;
  subject: string;
  text: string;
}

const isProduction = process.env.NODE_ENV === 'production';

/**
 * Development transport: the message is written to the log, so links can be
 * picked up locally. There is no SMTP transport yet, and production must not
 * print token links into logs, so there it only warns that nothing was sent.
 */
export async function sendMail(mail: Mail): Promise<void> {
  if (isProduction) {
    console.warn(`[mail] No SMTP transport configured; message to ${mail.to} was not delivered.`);
    return;
  }

  console.log(`[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}\n${mail.text}`);
}
