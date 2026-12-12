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

// Handle a "recording" email: download from link, upload to YouTube, update the site.
async function handleRecording(ctx, sender, payload) {
  const { data, reply, config } = ctx;
  const settings = config.settings || {};
  const privacyStatus = (settings.recordings && settings.recordings.privacyStatus) || 'unlisted';

  const link = String(payload.link || '').trim();
  if (!link) {
    await reply(sender, 'Subject: [EAST] Recording\n\nPlease include a link to the video file (Google Drive / Dropbox / direct link).');
    return;
  }

  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    await reply(sender, 'Subject: [EAST] Recording\n\nYouTube credentials are not configured yet.');
    return;
  }

  const seminar = data.loadSeminar();
  const talk = findTalkBySpeaker(seminar, payload.speaker);
  if (!talk) {
    await reply(sender, 'Subject: [EAST] Recording\n\nCould not match a talk for speaker "' + (payload.speaker || '') + '".');
    return;
  }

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
    data.saveSeminar(seminar);
    await reply(sender, 'Subject: [EAST] Recording uploaded\n\nThe recording is now on YouTube:\nhttps://youtu.be/' + videoId + '\n\nThe website has been updated.');
  } catch (e) {
    console.error('[recordings] error:', e.message);
    await reply(sender, 'Subject: [EAST] Recording failed\n\nCould not upload the recording: ' + e.message);
  } finally {
    try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch {}
  }
}

module.exports = { handleRecording };
