'use strict';

// Split a template string whose first line is "Subject: ..." into subject + body.
function splitMail(str) {
  const lines = String(str).split('\n');
  let subject = '';
  let start = 0;
  if (lines[0] && lines[0].startsWith('Subject: ')) {
    subject = lines[0].slice('Subject: '.length);
    start = 1;
  }
  const text = lines.slice(start).join('\n').trim() + '\n';
  return { subject, text };
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T12:00:00Z');
  if (isNaN(d)) return dateStr;
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

function addHours(hhmm, hours) {
  if (!hhmm) return '';
  const m = String(hhmm).match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const total = ((parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + hours * 60) % 1440 + 1440) % 1440;
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

function talkTime(talk, meeting) {
  const range = [talk.startTime, talk.endTime].filter(Boolean).join('\u2013');
  if (!range) return 'Time TBA';
  let out = range + ' China';
  const js = addHours(talk.startTime, 1);
  const je = addHours(talk.endTime, 1);
  if (js && je) out += ' \u00b7 ' + js + '\u2013' + je + ' Japan & Korea';
  if (talk.timeZone && meeting && meeting.date) {
    try {
      const f = (hhmm) => new Intl.DateTimeFormat('en-GB', { timeZone: talk.timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(meeting.date + 'T' + hhmm + ':00+08:00'));
      out += ' \u00b7 ' + f(talk.startTime) + '\u2013' + f(talk.endTime) + ' ' + String(talk.timeZone).split('/').pop().replace(/_/g, ' ');
    } catch {}
  }
  return out;
}

function programme(meeting) {
  const rows = (meeting.talks || []).map((t, i) => {
    return 'Talk ' + (i + 1) + ' \u00b7 ' + talkTime(t, meeting) + '\n' +
      (t.speaker || 'Speaker TBA') + (t.affiliation ? ' (' + t.affiliation + ')' : '') + '\n' +
      (t.title || 'Title TBA') + '\n' +
      (t.abstract || 'Abstract TBA');
  });
  return rows.join('\n\n');
}

// 48h-before-meeting reminder sent to subscribers.
function reminder(meeting, settings) {
  const siteUrl = settings.siteUrl || '';
  const lines = [
    'Subject: [EAST] Reminder \u2014 seminar this ' + formatDate(meeting.date),
    '',
    'Hi there,',
    '',
    'This is a reminder that the next EAST seminar is coming up in about 48 hours.',
    '',
    'WHEN',
    formatDate(meeting.date),
    (meeting.time ? meeting.time + ' \u00b7 ' : '') + (meeting.timeZone || ''),
    '',
    'HOW TO JOIN',
    'Zoom: ' + (meeting.joinUrl || 'TBA'),
    'Meeting ID: ' + (meeting.meetingId || 'TBA'),
    'Passcode: ' + (meeting.passcode || 'TBA'),
    '',
    'PROGRAMME',
    '',
    programme(meeting),
    '',
    'Full details: ' + siteUrl,
    '',
    'Best regards,',
    'EAST organizers',
    '',
    '---',
    'This is an automated message, please do not reply to this address. If you have any questions, or know anyone that would like to get notifications from us, please contact one of the organizers. If you wish to unsubscribe, reply to this email with "unsubscribe".',
  ];
  return lines.join('\n');
}

// Draft notification sent to admins.
function draftNotice(draft) {
  const talks = (draft.talks || []).map((t, i) =>
    'Talk ' + (i + 1) + '\n' +
    'SPEAKER: ' + (t.speaker || '') + '\n' +
    'AFFILIATION: ' + (t.affiliation || '') + '\n' +
    'TIME: ' + ([t.startTime, t.endTime].filter(Boolean).join('\u2013') || 'TBA') + ' China\n' +
    'TITLE: ' + (t.title || 'TBA') + '\n' +
    'ABSTRACT: ' + (t.abstract || 'TBA')
  ).join('\n\n');

  return [
    'Subject: [EAST] Talk draft awaiting approval (' + draft.id + ')',
    '',
    'A new talk draft was submitted and needs approval.',
    '',
    'DRAFT ID: ' + draft.id,
    'DATE: ' + (draft.date || 'TBA'),
    'LABEL: ' + (draft.label || ''),
    '',
    talks,
    '',
    'To approve, reply to this email with:  APPROVE ' + draft.id,
    '(Any admin can approve; one approval is enough.)',
  ].join('\n');
}

function draftApprovedNotice(draft) {
  return [
    'Subject: [EAST] Talk draft approved and published (' + draft.id + ')',
    '',
    'Draft ' + draft.id + ' was approved and is now live on the website.',
  ].join('\n');
}

function draftRejectedNotice(draft) {
  return [
    'Subject: [EAST] Talk draft rejected (' + draft.id + ')',
    '',
    'Draft ' + draft.id + ' was rejected and will not be published.',
  ].join('\n');
}

function slidesAppliedNotice(talk, filename) {
  return [
    'Subject: [EAST] Slides added',
    '',
    'Slides were added for: ' + (talk.speaker || '(unknown)') + (filename ? ' (' + filename + ')' : '') + '.',
    'The website has been updated.',
  ].join('\n');
}

function subscribedNotice(emails) {
  return [
    'Subject: [EAST] Subscribed',
    '',
    'Added to the mailing list: ' + emails.join(', '),
  ].join('\n');
}

function unsubscribedNotice(emails) {
  return [
    'Subject: [EAST] Unsubscribed',
    '',
    'Removed from the mailing list: ' + emails.join(', '),
  ].join('\n');
}

function editIssueNotice(issueUrl) {
  return [
    'Subject: [EAST] Website change request received',
    '',
    'Your website change request has been recorded as a GitHub issue:',
    issueUrl,
  ].join('\n');
}

function notAuthorized() {
  return [
    'Subject: [EAST] Not authorized',
    '',
    'Sorry, this email address is not authorized for that action. If you think this is a mistake, please contact an EAST organizer.',
  ].join('\n');
}

function help(settings) {
  return [
    'Subject: [EAST] How to use this address',
    '',
    'This address is used to update the EAST seminar website and mailing list.',
    '',
    'Organizers can email:',
    '  - talk information (natural language; parsed and sent for approval)',
    '    Please include the DATE (required, e.g. "December 11"), speaker, title, abstract, and time.',
    '    If you have the speaker\'s homepage URL, include it too — the bot does not search for it automatically.',
    '  - slides as an attachment or link',
    '  - "subscribe someone@example.com" to add a subscriber',
    'Admins can also:',
    '  - reply "APPROVE <id>" to approve a draft (or "APPROVE, date = YYYY-MM-DD" to correct it)',
    '  - reply "REJECT <id>" to discard a draft',
    '  - update a meeting\'s Zoom link / meeting id / passcode',
    '  - request website changes',
    'Subscribers can reply "unsubscribe" to remove themselves.',
    '',
    'Site: ' + (settings.siteUrl || ''),
  ].join('\n');
}

module.exports = {
  splitMail,
  reminder,
  draftNotice,
  draftApprovedNotice,
  draftRejectedNotice,
  slidesAppliedNotice,
  subscribedNotice,
  unsubscribedNotice,
  editIssueNotice,
  notAuthorized,
  help,
};
