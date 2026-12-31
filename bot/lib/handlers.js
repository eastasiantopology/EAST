'use strict';

const fs = require('fs');
const path = require('path');
const recordings = require('./recordings');

function draftsDir(data) {
  return path.join(data.ROOT, 'pending');
}

function listDrafts(data) {
  const dir = draftsDir(data);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function writeDraft(data, draft) {
  const dir = draftsDir(data);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, draft.id + '.json'), JSON.stringify(draft, null, 2) + '\n');
}

function archiveDraft(data, draft) {
  const dir = draftsDir(data);
  const approved = path.join(dir, 'approved');
  fs.mkdirSync(approved, { recursive: true });
  const from = path.join(dir, draft.id + '.json');
  const to = path.join(approved, draft.id + '.json');
  if (fs.existsSync(from)) fs.renameSync(from, to);
}

const norm = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

// Strip quoted/forwarded content (lines starting with ">", and "On ... wrote:" attribution)
// so date parsing only sees the sender's actual new text — not dates from the quoted thread.
function stripQuoted(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue;                                // quoted line
    if (/^\s*On\b.*\bwrote\s*:?\s*$/i.test(line)) continue;          // "On <date>, <who> wrote:"
    out.push(line);
  }
  return out.join('\n').trim();
}

function findTalk(seminar, speaker, date) {
  const matches = [];
  for (const meeting of seminar.meetings || []) {
    if (date && meeting.date !== date) continue;
    for (const talk of meeting.talks || []) {
      if (!speaker || norm(talk.speaker) === norm(speaker) || norm(talk.speaker).includes(norm(speaker))) {
        matches.push({ meeting, talk });
      }
    }
  }
  return matches;
}

function newTalkId(meeting, speaker) {
  const base = (meeting.date || 'unknown') + '-' + (speaker || 'tba').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return base;
}

function makeId() {
  return 'draft-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function cleanEmailList(list) {
  const seen = new Set();
  const out = [];
  for (const e of list || []) {
    const em = String(e || '').trim().toLowerCase();
    if (!em || !em.includes('@')) continue;
    if (!seen.has(em)) { seen.add(em); out.push(em); }
  }
  return out;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
const currentYear = () => new Date().getFullYear();

// Normalize a date string to YYYY-MM-DD, or return null.
function normalizeDate(d) {
  if (!d) return null;
  const m = String(d).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return null;
  return m[1] + '-' + pad(parseInt(m[2], 10)) + '-' + pad(parseInt(m[3], 10));
}

// Deterministic fallback: extract a date from free text ("Dec 11", "December 11, 2026", "11 December", "2026-12-11").
function fallbackDate(text) {
  const s = String(text || '');
  let m = s.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (m) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
  m = s.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
  if (m) return m[3] + '-' + pad(+m[1]) + '-' + pad(+m[2]);
  m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(20\d{2}))?\b/i);
  if (m) return (m[3] || String(currentYear())) + '-' + pad(MONTHS[m[1].toLowerCase().slice(0, 3)]) + '-' + pad(+m[2]);
  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s*,?\s*(20\d{2}))?\b/i);
  if (m) return (m[3] || String(currentYear())) + '-' + pad(MONTHS[m[2].toLowerCase().slice(0, 3)]) + '-' + pad(+m[1]);
  return null;
}

async function handleEmail(email, ctx) {
  const { data, config, classify, reply, notifyAdmins, createIssue } = ctx;
  email.text = stripQuoted(email.text);
  const sender = data.normalizeEmail(email.from);
  const isOrganizer = (config.organizers || []).includes(sender);
  const isAdmin = (config.admins || []).includes(sender);
  const subscribers = data.loadSubscribers();
  const isSubscriber = subscribers.includes(sender);

  // Fast path: bare "subscribe" / "unsubscribe" (self) without needing the LLM.
  const rawText = (email.text || '').trim().toLowerCase();
  let parsed;
  if (/^(unsubscribe|退订|取消订阅)\s*$/i.test(rawText)) {
    parsed = { intent: 'UNSUBSCRIBE', payload: { emails: [] } };
  } else if (/^(subscribe|订阅)\s*$/i.test(rawText)) {
    parsed = { intent: 'SUBSCRIBE', payload: { emails: [] } };
  } else {
    try {
      parsed = await classify(email);
    } catch (e) {
      console.error('LLM error for', sender, e.message);
      return;
    }
  }

  const intent = (parsed && parsed.intent) || 'OTHER';
  const payload = (parsed && parsed.payload) || {};
  console.log('[intent]', intent, '| date=', payload.date || '', '| corr.date=', (payload.corrections && payload.corrections.date) || '');

  // Deterministic date fallback (safety net for natural-language dates like "Dec 11").
  if (intent === 'TALK' || intent === 'ZOOM' || intent === 'HOST') {
    payload.date = normalizeDate(payload.date) || fallbackDate(email.text) || null;
  } else if (intent === 'APPROVE') {
    if (!payload.corrections) payload.corrections = {};
    // Only apply an explicit, full date the LLM extracted; never scan the whole
    // email for spurious dates (this used to clobber a draft's correct date).
    if (payload.corrections.date) payload.corrections.date = normalizeDate(payload.corrections.date);
  }

  // OTHER / unrecognized: answer only known people, silently ignore strangers.
  if (intent === 'OTHER') {
    if (isOrganizer || isAdmin) await reply(sender, ctx.templates.help(config.settings || {}));
    return;
  }

  let allowed = false;
  switch (intent) {
    case 'TALK':
    case 'SLIDES':
    case 'RECORDING':
    case 'HOST':
      allowed = isOrganizer || isAdmin;
      break;
    case 'SUBSCRIBE':
      if ((payload.emails || []).length === 0) {
        // self-subscribe: organizer/admin, in the audience whitelist, or replying to a notification.
        const audience = data.loadAudience();
        const isReply = !!(email.inReplyTo || email.references || /^re:/i.test(email.subject || ''));
        allowed = isOrganizer || isAdmin || audience.includes(sender) || isReply;
      } else {
        // adding others: organizer/admin only
        allowed = isOrganizer || isAdmin;
      }
      break;
    case 'UNSUBSCRIBE':
      // removing others requires admin; removing self requires being a subscriber (or organizer/admin).
      allowed = (payload.emails || []).length > 0 ? isAdmin : (isSubscriber || isOrganizer || isAdmin);
      break;
    case 'APPROVE':
    case 'REJECT':
    case 'EDIT':
    case 'ZOOM':
      allowed = isAdmin;
      break;
    default:
      allowed = false;
  }

  if (!allowed) {
    if (isOrganizer || isAdmin || isSubscriber) await reply(sender, ctx.templates.notAuthorized());
    return;
  }

  switch (intent) {
    case 'TALK':
      await handleTalk(sender, payload, ctx);
      break;
    case 'SLIDES':
      await handleSlides(sender, payload, email, ctx);
      break;
    case 'RECORDING':
      await recordings.handleRecording(ctx, sender, payload, email);
      break;
    case 'SUBSCRIBE':
      await handleSubscribe(sender, payload, ctx);
      break;
    case 'UNSUBSCRIBE':
      await handleUnsubscribe(sender, payload, ctx);
      break;
    case 'APPROVE':
      await handleApprove(sender, payload, ctx);
      break;
    case 'REJECT':
      await handleReject(sender, payload, ctx);
      break;
    case 'EDIT':
      await handleEdit(sender, payload, ctx);
      break;
    case 'ZOOM':
      await handleZoom(sender, payload, ctx);
      break;
    case 'HOST':
      await handleHost(sender, payload, ctx);
      break;
    default:
      break;
  }
}

async function handleTalk(sender, payload, ctx) {
  const { data, reply, notifyAdmins } = ctx;
  const talks = (payload.talks || []).map((t) => ({
    speaker: t.speaker || '',
    affiliation: t.affiliation || '',
    homepage: t.homepage || '',
    startTime: t.startTime || '',
    endTime: t.endTime || '',
    timeZone: t.timeZone || '',
    title: t.title || '',
    abstract: t.abstract || '',
  }));
  if (talks.length === 0) {
    await reply(sender, ctx.templates.notAuthorized());
    return;
  }
  const draft = {
    id: makeId(),
    date: payload.date || null,
    label: payload.label || '',
    talks,
    submittedBy: sender,
    createdAt: Date.now(),
  };
  writeDraft(data, draft);
  await notifyAdmins(ctx.templates.draftNotice(draft));
  await reply(sender, 'Subject: [EAST] Draft received\n\nYour talk draft ' + draft.id + ' has been saved and sent to the admins for approval.');
}

async function handleSlides(sender, payload, email, ctx) {
  const { data, reply } = ctx;
  const seminar = data.loadSeminar();
  const found = findTalk(seminar, payload.speaker, payload.date);
  if (found.length === 0) {
    await reply(sender, "Subject: [EAST] Slides not matched\n\nCouldn't match the slides to an existing talk. Please mention the speaker's name and meeting date.");
    return;
  }
  const { talk } = found[0];

  const hasAttachment = email && email.attachments && email.attachments.length > 0;
  if (hasAttachment) {
    const att = email.attachments[0];
    const maxBytes = (ctx.config.settings.maxSlidesMB || 10) * 1024 * 1024;
    if (att.content && att.content.length > maxBytes) {
      await reply(sender, "Subject: [EAST] Slides too large\n\nThe attachment exceeds the size limit.");
      return;
    }
    const filename = data.sanitizeFilename(att.filename);
    const rel = 'assets/slides/' + filename;
    const dest = path.join(data.ROOT, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, att.content);
    talk.slides = rel;
    data.saveSeminar(seminar);
    await reply(sender, ctx.templates.slidesAppliedNotice(talk, filename));
  } else if (payload.link) {
    if (!Array.isArray(talk.papers)) talk.papers = [];
    if (!talk.papers.some((p) => p.url === payload.link)) {
      talk.papers.push({ title: 'Talk slides', url: payload.link });
    }
    data.saveSeminar(seminar);
    await reply(sender, ctx.templates.slidesAppliedNotice(talk, ''));
  } else {
    await reply(sender, "Subject: [EAST] Slides\n\nPlease attach the slides file, or include a link.");
  }
}

async function handleSubscribe(sender, payload, ctx) {
  const { data, reply } = ctx;
  const emails = cleanEmailList(payload.emails);
  // empty email list = self-subscribe (the sender subscribes themself)
  const addList = emails.length > 0 ? emails : [sender];
  const list = data.loadSubscribers();
  const added = [];
  for (const em of addList) {
    if (!list.includes(em)) { list.push(em); added.push(em); }
  }
  if (added.length === 0) {
    await reply(sender, "Subject: [EAST] Subscribe\n\nYou are already on the mailing list.");
    return;
  }
  list.sort();
  data.saveSubscribers(list);
  await reply(sender, ctx.templates.subscribedNotice(added));
}

async function handleUnsubscribe(sender, payload, ctx) {
  const { data, reply } = ctx;
  let emails = cleanEmailList(payload.emails);
  if (emails.length === 0) emails = [sender];
  const list = data.loadSubscribers();
  const removed = [];
  for (const em of emails) {
    const i = list.indexOf(em);
    if (i >= 0) { list.splice(i, 1); removed.push(em); }
  }
  data.saveSubscribers(list);
  await reply(sender, ctx.templates.unsubscribedNotice(removed.length ? removed : emails));
}

async function handleApprove(sender, payload, ctx) {
  const { data, reply, config } = ctx;
  const drafts = listDrafts(data);
  if (drafts.length === 0) {
    await reply(sender, "Subject: [EAST] Nothing to approve\n\nThere are no pending drafts.");
    return;
  }
  let draft;
  if (payload.draftId) {
    draft = drafts.find((d) => d.id === payload.draftId);
  } else {
    draft = drafts[drafts.length - 1];
  }
  if (!draft) {
    await reply(sender, "Subject: [EAST] Draft not found\n\nDraft id not found.");
    return;
  }

  // Apply any corrections the approver requested before publishing.
  const corr = payload.corrections || {};
  if (corr.date) draft.date = corr.date;
  if (corr.label) draft.label = corr.label;
  const talkFields = ['speaker', 'affiliation', 'homepage', 'startTime', 'endTime', 'title', 'abstract'];
  const target = draft.talks && draft.talks[0];
  if (target) {
    for (const f of talkFields) {
      if (corr[f]) target[f] = corr[f];
    }
  }

  // A meeting must have a valid date before it can be published.
  if (!draft.date || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
    await reply(sender, "Subject: [EAST] Missing date\n\nThis draft has no valid date, so it cannot be published yet. Reply with: approve, date = YYYY-MM-DD");
    return;
  }

  const seminar = data.loadSeminar();
  seminar.meetings = seminar.meetings || [];
  let meeting = seminar.meetings.find((m) => m.date === draft.date);
  if (!meeting) {
    const dz = (config.settings && config.settings.defaultZoom) || {};
    meeting = {
      date: draft.date,
      label: draft.label || 'Seminar meeting',
      orderConfirmed: false,
      host: '',
      time: '',
      timeZone: '',
      joinUrl: dz.joinUrl || '',
      meetingId: dz.meetingId || '',
      passcode: dz.passcode || '',
      breakMinutes: 15,
      talks: [],
    };
    seminar.meetings.push(meeting);
    seminar.meetings.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }
  for (const t of draft.talks) {
    const existing = meeting.talks.find((x) => norm(x.speaker) === norm(t.speaker) && t.speaker);
    if (existing) {
      Object.assign(existing, {
        speaker: t.speaker || existing.speaker,
        affiliation: t.affiliation || existing.affiliation,
        homepage: t.homepage || existing.homepage,
        startTime: t.startTime || existing.startTime,
        endTime: t.endTime || existing.endTime,
        timeZone: t.timeZone || existing.timeZone,
        title: t.title || existing.title,
        abstract: t.abstract || existing.abstract,
      });
    } else {
      meeting.talks.push({
        id: newTalkId(meeting, t.speaker),
        speaker: t.speaker,
        homepage: t.homepage || '',
        affiliation: t.affiliation || '',
        title: t.title || '',
        abstract: t.abstract || '',
        startTime: t.startTime || '',
        endTime: t.endTime || '',
        timeZone: t.timeZone || '',
        durationMinutes: 45,
        slides: '',
        papers: [],
        youtube: '',
        bilibili: '',
      });
    }
  }
  data.saveSeminar(seminar);
  archiveDraft(data, draft);

  if (draft.submittedBy && draft.submittedBy !== sender) {
    await reply(draft.submittedBy, ctx.templates.draftApprovedNotice(draft));
  }
  await reply(sender, ctx.templates.draftApprovedNotice(draft));
}

async function handleReject(sender, payload, ctx) {
  const { data, reply } = ctx;
  const drafts = listDrafts(data);
  if (drafts.length === 0) {
    await reply(sender, "Subject: [EAST] Nothing to reject\n\nThere are no pending drafts.");
    return;
  }
  let draft;
  if (payload.draftId) draft = drafts.find((d) => d.id === payload.draftId);
  else draft = drafts[drafts.length - 1];
  if (!draft) {
    await reply(sender, "Subject: [EAST] Draft not found\n\nDraft id not found.");
    return;
  }
  const dir = path.join(data.ROOT, 'pending', 'rejected');
  fs.mkdirSync(dir, { recursive: true });
  const from = path.join(data.ROOT, 'pending', draft.id + '.json');
  const to = path.join(dir, draft.id + '.json');
  if (fs.existsSync(from)) fs.renameSync(from, to);

  if (draft.submittedBy && draft.submittedBy !== sender) {
    await reply(draft.submittedBy, ctx.templates.draftRejectedNotice(draft));
  }
  await reply(sender, ctx.templates.draftRejectedNotice(draft));
}

async function handleZoom(sender, payload, ctx) {
  const { data, reply } = ctx;
  const seminar = data.loadSeminar();
  const meeting = (seminar.meetings || []).find((m) => m.date === payload.date);
  if (!meeting) {
    await reply(sender, "Subject: [EAST] Meeting not found\n\nCouldn't find a meeting on that date: " + (payload.date || '?'));
    return;
  }
  if (payload.joinUrl) meeting.joinUrl = payload.joinUrl;
  if (payload.meetingId) meeting.meetingId = payload.meetingId;
  if (payload.passcode) meeting.passcode = payload.passcode;
  data.saveSeminar(seminar);
  await reply(sender, "Subject: [EAST] Zoom updated\n\nZoom info updated for meeting on " + meeting.date + ".");
}

async function handleHost(sender, payload, ctx) {
  const { data, reply } = ctx;
  const seminar = data.loadSeminar();
  let meeting;
  if (payload.date) {
    meeting = (seminar.meetings || []).find((m) => m.date === payload.date);
  } else {
    const today = new Date().toISOString().slice(0, 10);
    meeting = (seminar.meetings || [])
      .filter((m) => m.date && m.date >= today)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  }
  if (!meeting) {
    await reply(sender, "Subject: [EAST] Host update\n\nCouldn't find the meeting to update.");
    return;
  }
  if (!payload.host) {
    await reply(sender, "Subject: [EAST] Host update\n\nPlease specify the host's name.");
    return;
  }
  meeting.host = payload.host;
  data.saveSeminar(seminar);
  await reply(sender, "Subject: [EAST] Host updated\n\nThe host for " + meeting.date + " is now " + meeting.host + ".");
}

async function handleEdit(sender, payload, ctx) {
  const { reply, createIssue } = ctx;
  const title = payload.title || 'Website change request';
  const description = (payload.description || '') + '\n\nSubmitted by: ' + sender;
  const issueUrl = await createIssue(title, description);
  await reply(sender, ctx.templates.editIssueNotice(issueUrl));
}

module.exports = { handleEmail };
