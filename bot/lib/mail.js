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
    throw e;
  }
  console.log('[imap] connected');

  const lock = await client.getMailboxLock('INBOX');
  const items = [];
  try {
    for await (const msg of client.fetch({ seen: false }, { uid: true, source: true })) {
      items.push({ uid: msg.uid, source: msg.source });
    }
  } finally {
    lock.release();
  }
  console.log('[imap] fetched', items.length, 'unseen message(s)');

  for (const item of items) {
    let email;
    try {
      const parsed = await simpleParser(item.source);
      email = {
        uid: item.uid,
        from: (parsed.from && parsed.from.value && parsed.from.value[0] && parsed.from.value[0].address) || '',
        subject: parsed.subject || '',
        text: (parsed.text || '').toString(),
        inReplyTo: parsed.inReplyTo || '',
        references: Array.isArray(parsed.references) ? parsed.references.join(' ') : (parsed.references || ''),
        attachments: (parsed.attachments || []).map((a) => ({
          filename: a.filename,
          contentType: a.contentType,
          content: a.content,
        })),
      };
    } catch (e) {
      console.error('[imap] parse error:', e.message);
      await client.messageFlagsSet({ uid: item.uid }, ['\\Seen']);
      continue;
    }

    try {
      await onMessage(email);
    } catch (e) {
      console.error('[handler] error for', email.from, ':', e.message);
    }
    try {
      await client.messageFlagsSet({ uid: item.uid }, ['\\Seen']);
    } catch (e) {
      console.error('[imap] markSeen error:', e.message);
    }
  }

  console.log('[imap] closing');
  await client.close();
  console.log('[imap] closed');
}

module.exports = { makeTransport, sendMail, processInbox };
