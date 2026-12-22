/* All seminar content lives in seminar-data.js. */
(() => {
  'use strict';

  const data = window.SEMINAR;
  const main = document.getElementById('main');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let motionChoice = null;
  let motionFinished = false;
  const paths = {
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 11h18"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9m-10 4h6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    pause: '<path d="M8 5v14m8-14v14" stroke-width="3"/>',
    play: '<path d="m8 5 11 7-11 7z"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
    external: '<path d="M14 4h6v6m0-6L10 14m-1-8H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    youtube: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>',
    bilibili: '<rect x="2.5" y="6" width="19" height="14" rx="3"/><path d="m7 2 4 4m6-4-4 4m-6 5v2m8-2v2m-5 2q1.5 1.5 3 0"/>',
    file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6"/>',
    paper: '<path d="M4 4h6c2 0 2 1 2 2 0-1 0-2 2-2h6v14h-6c-1 0-2 .5-2 1.5 0-1-1-1.5-2-1.5H4zm8 2v13"/>'
  };
  function icon(name, extra = '') {
    return '<svg class="icon ' + extra + '" viewBox="0 0 24 24" aria-hidden="true">' + paths[name] + '</svg>';
  }
  const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => escapes[c]);

  function allowedUrl(value, local = false) {
    if (!value) return '';
    try {
      if (local && /^\.?\/?[\w-][\w./% -]*$/u.test(value) && !value.startsWith('/') && !value.includes('..')) return esc(value);
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) ? esc(url.href) : '';
    } catch { return ''; }
  }
  function resource(url, label, symbol, local = false) {
    const target = allowedUrl(url, local);
    return target ? '<a class="text-icon" href="' + target + '">' + icon(symbol) + ' ' + esc(label) + '</a>' : '';
  }
  function datestring(date, options) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(new Date(date + 'T12:00:00Z'));
  }
  const fullDate = date => datestring(date, { day: 'numeric', month: 'long', year: 'numeric' });
  const shortDate = date => datestring(date, { day: 'numeric', month: 'short', year: 'numeric' });
  function today() {
    const date = new Date();
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }
  const meetings = [...data.meetings].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const talks = meetings.slice().reverse().flatMap(meeting => meeting.talks.map(talk => ({ meeting, talk })));
  const talkUrl = talk => '#talk/' + encodeURIComponent(talk.id);
  const talkName = talk => talk.title || 'Title TBA';
  const speakerName = talk => talk.speaker || 'Speaker TBA';
  const typeset = element => window.renderSeminarMath(element);
  let lastQuery = '', lastYear = '';

  document.querySelectorAll('[data-brand]').forEach(el => { el.textContent = data.shortName; });
  document.querySelector('meta[name="description"]').content = data.description;
  function pageHeader(label, title, intro = '') {
    return '<header class="page-header"><div class="eyebrow">' + esc(label) + '</div><h1>' + esc(title) + '</h1>' +
      (intro ? '<p class="lede">' + esc(intro) + '</p>' : '') + '</header>';
  }
  function channel(name, label) {
    const url = allowedUrl(data.channels[name]);
    return '<div class="channel">' + icon(name) + (url ? '<a href="' + url + '">' + label + ' channel</a>' : '<strong>' + label + '</strong><small>Coming soon</small>') + '</div>';
  }
  function meetingDate(meeting) {
    return '<time datetime="' + esc(meeting.date) + '">' +
      datestring(meeting.date, { weekday: 'long' }) + ', ' + fullDate(meeting.date) + '</time>';
  }
  function meetingMetadata(meeting) {
    const joinUrl = allowedUrl(meeting.joinUrl);
    const join = joinUrl ? '<a class="text-icon" href="' + joinUrl + '">Join meeting ' + icon('external') + '</a>' : 'TBA';
    const zone = meeting.timeZone ? ' · ' + esc(meeting.timeZone) : '';
    const host = meeting.host ? '<dt>Host</dt><dd>' + esc(meeting.host) + '</dd>' : '';
    const id = meeting.meetingId ? '<dt>Meeting ID</dt><dd>' + esc(meeting.meetingId) + '</dd>' : '';
    const pass = meeting.passcode ? '<dt>Passcode</dt><dd>' + esc(meeting.passcode) + '</dd>' : '';
    return '<dl class="agenda-meta">' +
      '<div><dt>Meeting time</dt><dd>' + esc(meeting.time || 'TBA') + zone + '</dd></div>' +
      '<div><dt>Meeting link</dt><dd>' + join + '</dd>' + host + '</div>' +
      '<div>' + id + pass + '</div>' +
      '</dl>';
  }
  function abstractText(talk) {
    const text = (talk.abstract || '').trim();
    return text ? text.split(/\n\s*\n/u).map(p => '<p>' + esc(p) + '</p>').join('') : '<p class="quiet">Abstract TBA.</p>';
  }
  function abstractDisclosure(talk) {
    return '<details class="agenda-abstract"><summary>Abstract<span class="sr-only"> for ' + esc(speakerName(talk)) + '</span></summary>' +
      '<div class="abstract math-text">' + abstractText(talk) + '</div></details>';
  }
  function talkTime(talk) {
    if (!talk.startTime && !talk.endTime) return 'Time TBA';
    return esc(talk.startTime || 'TBA') + '–' + esc(talk.endTime || 'TBA');
  }
  function addHours(hhmm, hours) {
    if (!hhmm) return '';
    const m = String(hhmm).match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return '';
    const total = ((parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + hours * 60) % 1440 + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }
  function timeInZone(dateStr, hhmm, zone) {
    if (!hhmm || !zone || !dateStr) return '';
    const d = new Date(dateStr + 'T' + hhmm + ':00+08:00');
    if (isNaN(d)) return '';
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    } catch { return ''; }
  }
  function zoneLabel(zone) {
    return String(zone || '').split('/').pop().replace(/_/g, ' ');
  }
  function agendaTime(talk, meeting) {
    if (!talk.startTime && !talk.endTime) return 'Time TBA';
    const primary = esc(talk.startTime || 'TBA') + '–' + esc(talk.endTime || 'TBA');
    let out = primary + ' China';
    const js = addHours(talk.startTime, 1);
    const je = addHours(talk.endTime, 1);
    if (js && je) out += ' · ' + js + '–' + je + ' Japan & Korea';
    if (talk.timeZone && meeting && meeting.date) {
      const rs = timeInZone(meeting.date, talk.startTime, talk.timeZone);
      const re = timeInZone(meeting.date, talk.endTime, talk.timeZone);
      if (rs && re) out += ' · ' + rs + '–' + re + ' ' + zoneLabel(talk.timeZone);
    }
    return out;
  }
  function agendaTalk(talk, meeting) {
    const url = allowedUrl(talk.homepage);
    const name = esc(speakerName(talk));
    const identity = url ? '<a class="text-icon" href="' + url + '" aria-label="Personal homepage of ' + name + '">' + name + ' ' + icon('external') + '</a>' : name;
    return '<div class="agenda-talk"><div class="agenda-content"><h4 class="agenda-speaker">' + identity + '</h4>' +
      (talk.affiliation ? '<p class="agenda-affiliation">' + esc(talk.affiliation) + '</p>' : '') +
      '<p class="agenda-title"><a href="' + talkUrl(talk) + '">' + esc(talkName(talk)) + '</a></p>' + abstractDisclosure(talk) +
      '</div><div class="agenda-time"><strong>' + agendaTime(talk, meeting) + '</strong>' +
      (talk.durationMinutes > 0 ? '<span class="agenda-duration">' + esc(talk.durationMinutes) + ' min</span>' : '') + '</div></div>';
  }
  function meetingCard(meeting) {
    const rows = meeting.talks.map((talk, index) => {
      const next = meeting.talks[index + 1];
      let intermission = '';
      if (next && meeting.breakMinutes > 0) {
        const range = talk.endTime && next.startTime ? '<span class="agenda-break-time">' + esc(talk.endTime) + '–' + esc(next.startTime) + '</span> ' : '';
        intermission = '<div class="agenda-break">' + range + '<span>Break and discussion</span> <span class="agenda-duration">' +
          esc(meeting.breakMinutes) + ' min</span></div>';
      }
      return agendaTalk(talk, meeting) + intermission;
    }).join('');
    const pendingOrder = meeting.orderConfirmed === false && !meeting.talks.some(talk => talk.startTime || talk.endTime);
    return '<article class="agenda"><header class="agenda-header"><div class="agenda-heading"><h3>' + esc(meeting.label || 'Seminar meeting') +
      '</h3><p class="agenda-date">' + meetingDate(meeting) + '</p></div></header>' + rows +
      (pendingOrder ? '<p class="agenda-order">Speaker order to be confirmed.</p>' : '') + meetingMetadata(meeting) + '</article>';
  }
  function meetingFormat() {
    if (!data.format) return '';
    const slots = data.format.slots.map(slot =>
      '<tr><th scope="row">' + esc(slot.speakerRegion) + '</th><td>' + esc(slot.china) + '</td><td>' + esc(slot.japanKorea) + '</td></tr>'
    ).join('');
    return '<p class="quiet">If you wish to be added to the email list, please contact any one of the <a href="#organizers">organizers</a>.</p>' +
      '<details class="series-times"><summary>Possible Friday time slots</summary><table aria-label="Proposed Friday times by speaker location">' +
      '<thead><tr><th scope="col">Speaker based in</th><th scope="col">China <small>(UTC+8)</small></th>' +
      '<th scope="col">Japan and Korea <small>(UTC+9)</small></th></tr></thead><tbody>' + slots + '</tbody></table></details>';
  }
  function updateMotion() {
    const hero = main.querySelector('.series-hero');
    if (!hero) return;
    const control = hero.querySelector('.motion-control');
    if (motionFinished) {
      hero.dataset.motion = 'finished';
      control.innerHTML = icon('play') + 'Replay animation';
      return;
    }
    const playing = motionChoice ?? !reducedMotion.matches;
    hero.dataset.motion = playing ? 'playing' : 'paused';
    control.innerHTML = playing
      ? icon('pause') + 'Pause animation'
      : icon('play') + 'Play animation';
  }
  reducedMotion.addEventListener('change', () => {
    motionChoice = null;
    updateMotion();
  });
  function overview() {
    const next = meetings.find(meeting => meeting.date >= today());
    const title = esc(data.name)
      .replace(/(^|\s)([A-Z])/gu, '$1<span class="name-initial">$2</span>')
      .replace(/ (on .+)$/u, ' <em>$1</em>');
    return '<section class="series-hero" aria-labelledby="hero-title"><div class="landscape" aria-hidden="true"><img class="handscroll" src="./assets/east-handscroll-v5.png" alt="" draggable="false"></div>' +
      '<div class="wrap hero-inner"><div class="hero-copy"><div class="eyebrow">Online seminar series</div>' +
      '<h1 id="hero-title" aria-label="' + esc(data.name) + '">' + title + '</h1><p class="mission">' + esc(data.description) + ' ' + esc(data.mission) + '</p>' +
      (data.format ? '<p class="cadence">' + esc(data.format.description) + '</p>' : '') + '<div class="actions">' +
      '<a class="button primary" href="#schedule">' + icon('calendar') + 'Next meeting</a>' +
      '<a class="button" href="#archive">' + icon('archive') + 'Talk archive</a></div></div></div>' +
      '<button type="button" class="motion-control">Play animation</button></section>' +
      '<section id="schedule" class="wrap next-section" tabindex="-1"><div class="section-head"><h2 class="block-title">Next meeting</h2>' +
      '<a class="subtle-link" href="#archive">All talks</a></div>' +
      (next ? meetingCard(next) : '<p class="empty">' + esc(data.nextMeetingNote || 'The next meeting has yet to be announced.') + '</p>') +
      meetingFormat() + '</section>';
  }
  function archiveRow({ meeting, talk }, showSchedule = false) {
    const href = talkUrl(talk);
    const time = showSchedule && (talk.startTime || talk.endTime) ? '<span class="archive-time"> · ' + talkTime(talk) +
      (meeting.timeZone ? ' ' + esc(meeting.timeZone) : '') + '</span>' : '';
    return '<article class="archive-row"><time datetime="' + esc(meeting.date) + '">' + shortDate(meeting.date) + '</time><div><h3><a href="' + href + '">' +
      esc(talkName(talk)) + '</a></h3><p class="quiet">' + esc(speakerName(talk)) + (talk.affiliation ? ' · ' + esc(talk.affiliation) : '') + time + '</p>' +
      (showSchedule ? abstractDisclosure(talk) : '') + '</div>' +
      '<a class="row-open" href="' + href + '" aria-label="Talk details for ' + esc(speakerName(talk)) + '">' + icon('next') + '</a></article>';
  }
  function archive() {
    const years = [...new Set(talks.map(({ meeting }) => meeting.date.slice(0, 4)))];
    return '<section class="page">' + pageHeader('Seminar programme', 'Talk archive', 'Search all seminar talks by speaker, title or abstract.') +
      '<div class="tools" role="search"><label class="search-field">' + icon('search') +
      '<span class="sr-only">Search talks</span><input type="search" id="query" placeholder="Search talks…" value="' + esc(lastQuery) + '"></label>' +
      '<label class="select-wrap"><span class="sr-only">Filter by year</span><select class="year-select" id="year"><option value="">All years</option>' +
      years.map(year => '<option' + (year === lastYear ? ' selected' : '') + '>' + esc(year) + '</option>').join('') +
      '</select>' + icon('next') + '</label></div><p class="result-count" role="status" aria-live="polite"></p><div id="results"></div></section>';
  }
  const normalize = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  function filterArchive() {
    lastQuery = document.getElementById('query').value;
    lastYear = document.getElementById('year').value;
    const terms = normalize(lastQuery.trim()).split(/\s+/u).filter(Boolean);
    const matches = talks.filter(({ meeting, talk }) => {
      if (lastYear && !meeting.date.startsWith(lastYear + '-')) return false;
      const index = normalize([talkName(talk), speakerName(talk), talk.affiliation, talk.abstract, meeting.label, meeting.date, fullDate(meeting.date)].join(' '));
      return terms.every(term => index.includes(term));
    });
    document.querySelector('.result-count').textContent = matches.length + (matches.length === 1 ? ' talk' : ' talks');
    const results = document.getElementById('results');
    results.innerHTML = matches.length ? matches.map(item => archiveRow(item, true)).join('') : '<p class="empty">No talks match your search.</p>';
    typeset(results);
  }
  function organizers() {
    const familyName = person => person.familyName || person.name.trim().split(/\s+/u).pop();
    const sorted = [...data.organizers].sort((a, b) =>
      familyName(a).localeCompare(familyName(b), 'en') || a.name.localeCompare(b.name, 'en')
    );
    const people = sorted.map(person => {
      const email = esc(person.email);
      return '<article class="person"><h2>' + esc(person.name) + '</h2><p>' + esc(person.affiliation) + '</p><div class="person-links">' +
        resource(person.homepage, 'Personal homepage', 'external') +
        (email ? '<a class="person-email" href="mailto:' + email + '">' + email + '</a>' : '') + '</div></article>';
    });
    return '<section class="page">' + pageHeader('Seminar committee', 'Organizers') + '<div class="people">' + people.join('') + '</div></section>';
  }
  function recordings() {
    const entries = talks.filter(({ talk }) => talk.youtube || talk.bilibili);
    return '<section class="page">' + pageHeader('Seminar library', 'Recordings', 'Seminar videos are collected here as they become available.') +
      '<div class="recording-channels">' + channel('youtube', 'YouTube') + channel('bilibili', 'Bilibili') + '</div><h2 class="block-title">Recorded talks</h2>' +
      (entries.length ? entries.map(item => archiveRow(item) + '<div class="resources">' + videoLinks(item.talk) + '</div>').join('') : '<p class="empty">No recordings have been posted yet.</p>') + '</section>';
  }
  function videoLinks(talk) {
    return resource(talk.youtube, 'Watch on YouTube', 'youtube') + resource(talk.bilibili, 'Watch on Bilibili', 'bilibili');
  }
  function talkDetail({ meeting, talk }) {
    const homepage = allowedUrl(talk.homepage);
    const speaker = homepage ? '<a class="text-icon" href="' + homepage + '">' + esc(speakerName(talk)) + icon('external') + '</a>' : '<strong>' + esc(speakerName(talk)) + '</strong>';
    const links = resource(talk.slides, 'Talk slides', 'file', true) + videoLinks(talk) + (talk.papers || []).map(paper => resource(paper.url, paper.title || 'Related paper', 'paper')).join('');
    return '<article class="page talk-detail"><a class="text-icon back" href="#archive">' + icon('next') + 'Talk archive</a>' +
      pageHeader(meeting.label || 'Seminar talk', talkName(talk)) + '<div class="detail-speaker">' + speaker + '<span class="quiet">' + esc(talk.affiliation) + '</span></div>' +
      '<div class="talk-schedule"><p class="detail-meta">' + meetingDate(meeting) + '</p>' +
      '<p class="detail-meta"><strong>Talk time</strong> · ' + (talk.startTime || talk.endTime ? talkTime(talk) : 'TBA') +
      (meeting.timeZone && (talk.startTime || talk.endTime) ? ' ' + esc(meeting.timeZone) : '') +
      (talk.durationMinutes > 0 ? ' · ' + esc(talk.durationMinutes) + ' min' : '') + '</p>' + meetingMetadata(meeting) + '</div>' +
      '<section class="detail-section"><h2>Abstract</h2><div class="abstract math-text">' + abstractText(talk) + '</div></section>' +
      '<section class="detail-section"><h2>Talk materials</h2>' + (links ? '<div class="resources">' + links + '</div>' : '<p class="quiet">Slides and recordings have yet to be posted.</p>') + '</section></article>';
  }
  function positionView(hash, fromNavigation) {
    if (hash === 'schedule') {
      const schedule = document.getElementById('schedule');
      schedule.focus({ preventScroll: true });
      schedule.scrollIntoView({ block: 'start' });
    } else if (fromNavigation) {
      main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }
  function render(fromNavigation = false) {
    const hash = location.hash.slice(1);
    if (hash === 'main' && main.querySelector('section,article')) { main.focus(); return; }
    const view = ['archive', 'organizers', 'recordings'].includes(hash) ? hash : hash.startsWith('talk/') ? 'talk' : 'overview';
    if (view === 'overview' && main.classList.contains('overview-main')) {
      positionView(hash, fromNavigation);
      return;
    }
    const item = view === 'talk' ? talks.find(({ talk }) => talkUrl(talk) === location.hash) : null;
    const screens = { overview, archive, organizers, recordings };
    main.classList.toggle('overview-main', view === 'overview');
    main.innerHTML = view === 'talk' ? (item ? talkDetail(item) : '<section class="page"><h1>Talk not found</h1><a href="#archive">Return to the talk archive</a></section>') : screens[view]();
    document.querySelectorAll('nav a').forEach(link => {
      if (link.hash === '#' + (view === 'talk' ? 'archive' : view)) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const titles = { archive: 'Talk archive', organizers: 'Organizers', recordings: 'Recordings', talk: item ? (item.talk.title || speakerName(item.talk)) : 'Talk not found' };
    document.title = view === 'overview' ? data.name + ' (' + data.shortName + ')' : titles[view] + ' · ' + data.shortName;
    if (view === 'overview') {
      const scroll = main.querySelector('.handscroll');
      scroll.addEventListener('animationend', event => {
        if (event.animationName === 'follow-handscroll') {
          motionFinished = true;
          updateMotion();
        }
      });
      if (scroll.complete && scroll.naturalWidth) scroll.classList.add('ready');
      else scroll.addEventListener('load', () => scroll.classList.add('ready'), { once: true });
      updateMotion();
      main.querySelector('.motion-control').addEventListener('click', () => {
        motionChoice = main.querySelector('.series-hero').dataset.motion !== 'playing';
        motionFinished = false;
        updateMotion();
      });
    }
    if (view === 'archive') {
      document.getElementById('query').addEventListener('input', filterArchive);
      document.getElementById('year').addEventListener('change', filterArchive);
      filterArchive();
    }
    typeset(main);
    positionView(hash, fromNavigation);
  }
  window.addEventListener('hashchange', () => render(true));
  render();
})();
