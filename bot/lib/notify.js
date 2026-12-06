'use strict';

const templates = require('./templates');

function meetingStartMs(meeting) {
  const first = (meeting.talks || [])[0];
  const start = (first && first.startTime) || '00:00';
  const ms = Date.parse(meeting.date + 'T' + start + ':00+08:00');
  return isNaN(ms) ? null : ms;
}

function runReminders(ctx) {
  const { data, config, sendToSubscribers } = ctx;
  const seminar = data.loadSeminar();
  const state = data.loadState();
  state.notified = state.notified || [];
  const leadMs = (config.settings.reminderHours || 48) * 3600 * 1000;
  const now = Date.now();
  let changed = false;

  for (const meeting of seminar.meetings || []) {
    const ms = meetingStartMs(meeting);
    if (ms == null) continue;
    const diff = ms - now;
    if (diff > 0 && diff <= leadMs && !state.notified.includes(meeting.date)) {
      const { subject, text } = templates.splitMail(templates.reminder(meeting, config.settings || {}));
      sendToSubscribers(subject, text);
      state.notified.push(meeting.date);
      changed = true;
    }
  }

  if (changed) data.saveState(state);
}

module.exports = { runReminders };
