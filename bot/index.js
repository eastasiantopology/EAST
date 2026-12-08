'use strict';

const { execSync } = require('child_process');

const data = require('./lib/data');
const llm = require('./lib/llm');
const mail = require('./lib/mail');
const templates = require('./lib/templates');
const handlers = require('./lib/handlers');
const notify = require('./lib/notify');

const USER = process.env.GMAIL_ADDRESS || '';
const PASS = process.env.GMAIL_APP_PASSWORD || '';
const LLM_KEY = process.env.LLM_API_KEY || '';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const REPO = process.env.GITHUB_REPOSITORY || 'eastasiantopology/EAST';
const DRYRUN = process.env.DRYRUN === '1';

async function createIssue(title, body) {
  if (!GITHUB_TOKEN) return '(issue creation skipped: GITHUB_TOKEN not set)';
  const res = await fetch('https://api.github.com/repos/' + REPO + '/issues', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + GITHUB_TOKEN,
      'Content-Type': 'application/json',
      'User-Agent': 'east-bot',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ title, body }),
  });
  const j = await res.json();
  return j.html_url || '(issue created)';
}

function commitChanges() {
  if (DRYRUN) {
    console.log('[dry-run] skipping git commit');
    return;
  }
  try {
    const status = execSync('git status --porcelain', { cwd: data.ROOT, encoding: 'utf8' }).trim();
    console.log('[commit] status bytes:', status.length);
    if (!status) {
      console.log('No changes to commit.');
      return;
    }
    execSync('git config user.name "github-actions[bot]"', { cwd: data.ROOT });
    execSync('git config user.email "41898282+github-actions[bot]@users.noreply.github.com"', { cwd: data.ROOT });
    execSync('git add -A', { cwd: data.ROOT });
    execSync('git commit -m "bot: auto update"', { cwd: data.ROOT });
    execSync('git push', { cwd: data.ROOT });
    console.log('Committed and pushed changes.');
  } catch (e) {
    console.error('git commit failed:', e && e.message, '| stderr:', e && e.stderr ? String(e.stderr).slice(0, 300) : '');
  }
}

async function main() {
  const config = data.loadConfig();

  if (!USER || !PASS) {
    console.error('GMAIL_ADDRESS / GMAIL_APP_PASSWORD not set; skipping inbox and mail.');
  }

  let transport = null;
  let send = async () => {};
  if (USER && PASS) {
    transport = mail.makeTransport(USER, PASS);
    send = async (to, subject, text) => mail.sendMail(transport, USER, to, subject, text);
  }

  const reply = async (to, templateStr) => {
    const { subject, text } = templates.splitMail(templateStr);
    await send(to, subject, text);
  };

  const ctx = {
    data,
    config,
    classify: (email) => llm.classify(LLM_KEY, email),
    reply,
    notifyAdmins: async (templateStr) => {
      const admins = config.admins || [];
      if (admins.length === 0) return;
      const { subject, text } = templates.splitMail(templateStr);
      await send(admins, subject, text);
    },
    createIssue,
    sendToSubscribers: async (subject, text) => {
      const subs = data.loadSubscribers();
      if (subs.length === 0) return;
      await send(subs, subject, text);
    },
    templates,
  };

  if (USER && PASS) {
    const state = data.loadState();
    const intervalHours = (config.settings && config.settings.emailIntervalHours) || 8;
    const intervalMs = intervalHours * 3600 * 1000;
    const due = !state.lastEmailAt || (Date.now() - state.lastEmailAt) >= intervalMs;

    if (due) {
      console.log('[main] email processing due — before processInbox');
      await Promise.race([
        mail.processInbox(USER, PASS, (email) => handlers.handleEmail(email, ctx)),
        new Promise((_, rej) => setTimeout(() => rej(new Error('processInbox timed out after 90s')), 90000)),
      ]);
      state.lastEmailAt = Date.now();
      data.saveState(state);
      console.log('[main] after processInbox');
    } else {
      const mins = Math.round((intervalMs - (Date.now() - state.lastEmailAt)) / 60000);
      console.log('[main] skipping email processing (next check in ~' + mins + ' min)');
    }
  }

  notify.runReminders(ctx);
  console.log('[main] after reminders');

  if (transport && typeof transport.close === 'function') transport.close();

  console.log('[main] before commitChanges');
  commitChanges();
  console.log('[main] after commitChanges');
}

main().catch((e) => {
  console.error('FATAL:', e && e.stack ? e.stack : e);
  process.exit(1);
});
