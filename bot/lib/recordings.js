'use strict';

const fs = require('fs');
const path = require('path');

const norm = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

// Convert LaTeX-ish text to plain text for YouTube title/description.
function plainText(s) {
  return String(s || '')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/[${}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Normalize a download link (Google Drive / Dropbox / direct) to a direct-download URL.
function normalizeLink(link) {
  let l = String(link || '').trim();
  const gd = l.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([a-zA-Z0-9_-]{20,})/);
  if (gd) {
    return 'https://drive.usercontent.google.com/download?id=' + gd[1] + '&export=download&confirm=t';
  }
  if (/dropbox\.com/.test(l)) {
    if (l.includes('?')) l = l.replace(/([?&])dl=0/, '$1dl=1');
    else l = l.replace(/dl=0$/, 'dl=1');
    return l;
  }
  return l;
}

function normalizeBilibiliLink(link) {
  const m = String(link || '').match(/(BV[0-9A-Za-z]+)/);
  if (m) return 'https://www.bilibili.com/video/' + m[1];
  return String(link || '').trim();
}

async function downloadFromLink(link, dest) {
  const url = normalizeLink(link);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error('download failed: ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return dest;
}

async function getAccessToken(clientId, clientSecret, refreshToken) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const j = await res.json();
  if (!res.ok || !j.access_token) {
    throw new Error('OAuth token failed: ' + JSON.stringify(j).slice(0, 200));
  }
  return j.access_token;
}

async function uploadToYouTube(accessToken, filePath, title, description, privacyStatus) {
  const metadata = {
    snippet: { title, description },
    status: { privacyStatus: privacyStatus || 'unlisted' },
  };
  const initRes = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + accessToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(metadata),
    }
  );
  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube init failed: ' + initRes.status + ' ' + (await initRes.text()).slice(0, 200));
  }

  const buf = fs.readFileSync(filePath);
  const upRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4' },
    body: buf,
  });
  const respText = await upRes.text();
  if (upRes.status !== 200 && upRes.status !== 201) {
    throw new Error('YouTube upload failed: ' + upRes.status + ' ' + respText.slice(0, 200));
  }
  return JSON.parse(respText).id;
}

function findTalkBySpeaker(seminar, name) {
  const n = norm(name);
  for (const meeting of seminar.meetings || []) {
    for (const talk of meeting.talks || []) {
      const ts = norm(talk.speaker);
      if (ts && (ts === n || ts.includes(n) || n.includes(ts))) return talk;
    }
  }
  return null;
}

async function getUploadsPlaylistId(accessToken, handle) {
  const h = String(handle || '').replace(/^@/, '');
  const res = await fetch('https://www.googleapis.com/youtube/v3/channels?part=contentDetails&forHandle=' + encodeURIComponent(h), {
    headers: { 'Authorization': 'Bearer ' + accessToken },
  });
  const j = await res.json();
  if (!res.ok || !j.items || j.items.length === 0) {
    throw new Error('channel not found: ' + JSON.stringify(j).slice(0, 200));
  }
  return j.items[0].contentDetails.relatedPlaylists.uploads;
}

async function listRecentVideos(accessToken, uploadsPlaylistId, max = 20) {
  const res = await fetch('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=' + encodeURIComponent(uploadsPlaylistId) + '&maxResults=' + max, {
    headers: { 'Authorization': 'Bearer ' + accessToken },
  });
  const j = await res.json();
  if (!res.ok) throw new Error('list videos failed: ' + JSON.stringify(j).slice(0, 200));
  return (j.items || []).map((item) => ({
    videoId: item.snippet.resourceId.videoId,
    title: item.snippet.title,
  }));
}

function findTalkByVideoTitle(seminar, title) {
  const t = norm(title);
  let best = null;
  for (const meeting of seminar.meetings || []) {
    for (const talk of meeting.talks || []) {
      const ts = norm(talk.speaker);
      if (ts && t.includes(ts)) return talk;
      const tn = norm(plainText(talk.title));
      if (tn && tn.length > 6 && t.includes(tn)) best = best || talk;
    }
  }
  return best;
}

// Poll the YouTube channel for newly uploaded videos and link them to talks.
async function syncYouTube(ctx, state) {
  const { data, config } = ctx;
  const settings = config.settings || {};
  const handle = (settings.youtube && settings.youtube.channelHandle) || (settings.recordings && settings.recordings.channelHandle) || '';
  if (!handle) return;

  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    console.log('[youtube-sync] credentials not set; skipping');
    return;
  }

  state.syncedVideos = state.syncedVideos || [];
  const seminar = data.loadSeminar();
  try {
    const accessToken = await getAccessToken(clientId, clientSecret, refreshToken);
    const uploadsId = await getUploadsPlaylistId(accessToken, handle);
    const videos = await listRecentVideos(accessToken, uploadsId, 20);
    let changed = false;
    for (const v of videos) {
      if (state.syncedVideos.includes(v.videoId)) continue;
      const talk = findTalkByVideoTitle(seminar, v.title);
      if (talk && !talk.youtube) {
        talk.youtube = 'https://youtu.be/' + v.videoId;
        console.log('[youtube-sync] matched video "' + v.title + '" -> ' + talk.speaker);
        changed = true;
      }
      state.syncedVideos.push(v.videoId);
    }
    if (changed) data.saveSeminar(seminar);
  } catch (e) {
    console.log('[youtube-sync] error:', e.message);
  }
}

// Handle a "recording" email: download video from link, upload to YouTube,
// and (if a slides attachment is present) also attach the slides — then update the site.
async function handleRecording(ctx, sender, payload, email) {
  const { data, reply, config } = ctx;
  const settings = config.settings || {};
  const privacyStatus = (settings.recordings && settings.recordings.privacyStatus) || 'unlisted';

  const link = String(payload.link || '').trim();
  const hasAttachment = email && email.attachments && email.attachments.length > 0;

  if (!link && !hasAttachment) {
    await reply(sender, 'Subject: [EAST] Recording\n\nPlease include a video link and/or a slides attachment.');
    return;
  }

  const seminar = data.loadSeminar();
  const talk = findTalkBySpeaker(seminar, payload.speaker);
  if (!talk) {
    await reply(sender, 'Subject: [EAST] Recording\n\nCould not match a talk for speaker "' + (payload.speaker || '') + '".');
    return;
  }

  const results = [];

  // 1. slides attachment (if any)
  if (hasAttachment) {
    const att = email.attachments[0];
    const maxBytes = (settings.maxSlidesMB || 10) * 1024 * 1024;
    if (att.content && att.content.length > maxBytes) {
      results.push('Slides skipped (attachment too large)');
    } else {
      try {
        const filename = data.sanitizeFilename(att.filename);
        const rel = 'assets/slides/' + filename;
        const dest = path.join(data.ROOT, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, att.content);
        talk.slides = rel;
        results.push('Slides added: ' + filename);
      } catch (e) {
        results.push('Slides failed: ' + e.message);
      }
    }
  }

  // 2. video link (if any)
  if (link) {
    if (/bilibili\.com\/video\//i.test(link)) {
      // Bilibili video link: just store it on the talk (no upload needed).
      talk.bilibili = normalizeBilibiliLink(link);
      results.push('Bilibili link added: ' + talk.bilibili);
    } else {
      const clientId = process.env.YOUTUBE_CLIENT_ID;
      const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
      const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN;
      if (!clientId || !clientSecret || !refreshToken) {
        results.push('Video upload skipped (YouTube credentials not configured)');
      } else {
        const title = plainText(talk.title) ? plainText(talk.title) + ' — ' + talk.speaker : talk.speaker;
        const description = [
          'Speaker: ' + talk.speaker + (talk.affiliation ? ' (' + talk.affiliation + ')' : ''),
          talk.abstract ? '\n\nAbstract:\n' + plainText(talk.abstract) : '',
          '\n\nEast Asian Seminar on Topology (EAST)\n' + (settings.siteUrl || ''),
        ].join('');
        const dest = path.join(data.ROOT, 'tmp', 'recording-' + Date.now() + '.mp4');
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        try {
          console.log('[recordings] downloading from link');
          await downloadFromLink(link, dest);
          console.log('[recordings] uploading to YouTube');
          const accessToken = await getAccessToken(clientId, clientSecret, refreshToken);
          const videoId = await uploadToYouTube(accessToken, dest, title, description, privacyStatus);
          talk.youtube = 'https://youtu.be/' + videoId;
          results.push('Video uploaded: https://youtu.be/' + videoId);
        } catch (e) {
          console.error('[recordings] error:', e.message);
          results.push('Video upload failed: ' + e.message);
        } finally {
          try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch {}
        }
      }
    }
  }

  data.saveSeminar(seminar);
  await reply(sender, 'Subject: [EAST] Recording update\n\n' + results.join('\n') + '\n\nThe website has been updated.');
}

module.exports = { handleRecording, syncYouTube };
