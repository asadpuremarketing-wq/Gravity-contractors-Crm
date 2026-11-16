// Sends email through an SMTP account (by default Gmail, using an app password set in Settings → Email).
// Used by the local server and the Vercel version. Tests set MAIL_CAPTURE_DIR to capture messages instead of sending.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

let n = 0;
export async function sendMailNode(smtp, message) {
  const attachments = (message.attachments || []).map(a => ({ ...a, content: Buffer.from(a.content) }));
  if (process.env.MAIL_CAPTURE_DIR) {
    mkdirSync(process.env.MAIL_CAPTURE_DIR, { recursive: true });
    const file = join(process.env.MAIL_CAPTURE_DIR, `${Date.now()}-${++n}.json`);
    writeFileSync(file, JSON.stringify({ smtp: { host: smtp.host, port: smtp.port, user: smtp.user }, ...message, attachments: attachments.map(a => ({ filename: a.filename, contentType: a.contentType, cid: a.cid, base64: a.content.toString('base64') })) }));
    return { messageId: `captured-${n}` };
  }
  const { default: nodemailer } = await import('nodemailer');
  const port = Number(smtp.port) || 465;
  const transport = nodemailer.createTransport({
    host: smtp.host, port, secure: port === 465, auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000
  });
  return transport.sendMail({ ...message, attachments });
}
