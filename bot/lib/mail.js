'use strict';

const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const nodemailer = require('nodemailer');

function makeTransport(user, pass) {
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    auth: { user, pass },
  });
}

async function sendMail(transport, from, to, subject, text) {
  if (!to || (Array.isArray(to) && to.length === 0)) return;
  const recipients = Array.isArray(to) ? to.filter(Boolean) : [to];
  if (recipients.length === 0) return;
  await transport.sendMail({
    from,
    to: recipients.join(', '),
    subject,
    text,
  });
}

// Connect to Gmail IMAP, hand each unseen message to onMessage, then mark it seen.
async function processInbox(user, pass, onMessage) {
  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user, pass },
    logger: false,
  });
  try {
    await client.connect();
  } catch (e) {
    console.error('IMAP connect failed:', e.message);
    console.error('  responseText:', e.responseText);
    console.error('  serverResponseCode:', e.serverResponseCode);
    console.error('  authenticationFailed:', e.authenticationFailed);
    console.error('  code:', e.code);
    throw e;
  }
  const lock = await client.getMailboxLock('INBOX');
  try {
    for await (const msg of client.fetch({ seen: false }, { uid: true, source: true })) {
      const parsed = await simpleParser(msg.source);
      const email = {
        uid: msg.uid,
        from: (parsed.from && parsed.from.value && parsed.from.value[0] && parsed.from.value[0].address) || '',
        subject: parsed.subject || '',
        text: (parsed.text || '').toString(),
        attachments: (parsed.attachments || []).map((a) => ({
          filename: a.filename,
          contentType: a.contentType,
          content: a.content,
        })),
      };
      await onMessage(email);
      await client.messageFlagsSet({ uid: msg.uid }, ['\\Seen']);
    }
  } finally {
    lock.release();
    await client.logout();
  }
}

module.exports = { makeTransport, sendMail, processInbox };
