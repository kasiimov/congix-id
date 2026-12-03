import { createServer } from 'node:net';
import { appendFileSync, writeFileSync } from 'node:fs';
const LOG = process.env.MAIL_LOG ?? '/tmp/pgtest/mail.log';
writeFileSync(LOG, '');
const server = createServer((socket) => {
  let buffer = '';
  let inData = false;
  let data = '';
  socket.write('220 localhost ESMTP test\r\n');
  const pump = () => {
    for (;;) {
      if (inData) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end === -1) return;
        data += buffer.slice(0, end);
        buffer = buffer.slice(end + 5);
        inData = false;
        appendFileSync(LOG, '\n===== MESSAGE =====\n' + data + '\n');
        data = '';
        socket.write('250 2.0.0 OK queued\r\n');
        continue;
      }
      const idx = buffer.indexOf('\r\n');
      if (idx === -1) return;
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const cmd = line.split(' ')[0].toUpperCase();
      if (cmd === 'EHLO' || cmd === 'HELO') socket.write('250-localhost\r\n250-8BITMIME\r\n250 OK\r\n');
      else if (cmd === 'DATA') { inData = true; socket.write('354 End data with <CR><LF>.<CR><LF>\r\n'); }
      else if (cmd === 'QUIT') { socket.write('221 Bye\r\n'); socket.end(); return; }
      else socket.write('250 2.1.0 OK\r\n');
    }
  };
  socket.on('data', (chunk) => { buffer += chunk.toString('utf8'); pump(); });
  socket.on('error', () => {});
});
server.listen(Number(process.env.SMTP_PORT ?? 2525), '127.0.0.1', () => console.log('SMTP_READY'));
setInterval(() => {}, 1 << 30);
