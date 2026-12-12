'use strict';

const fs = require('fs');
const path = require('path');

const norm = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

// Convert LaTeX-ish text to plain text for YouTube title/description.
function plainText(s) {
  return String(s || '')
    .replace(/\\[a-zA-Z]+/g, '')   // \mathrm, \mathcal, ...
    .replace(/[${}]/g, '')          // $, {, }
    .replace(/\s+/g, ' ')
    .trim();
}

const SEA = 'https://cloud.tsinghua.edu.cn';

async function listShare(token, dirPath = '/') {
  const url = `${SEA}/api/v2.1/share-links/${token}/dirents/?path=${encodeURIComponent(dirPath)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Seafile list failed: ' + res.status);
  const j = await res.json();
  return j.dirent_list || [];
}

async function downloadFile(token, filePath, dest) {
  const url = `${SEA}/d/${token}/files/?p=${encodeURIComponent(filePath)}&dl=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Seafile download failed: ' + res.status);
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
    throw new Error('OAuth token failed: ' + JSON.stringify(j).slice(0, 300));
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
    throw new Error('YouTube init failed: ' + initRes.status + ' ' + (await initRes.text()).slice(0, 300));
  }

  const buf = fs.readFileSync(filePath);
  const upRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4' },
    body: buf,
  });
  const respText = await upRes.text();
  if (upRes.status !== 200 && upRes.status !== 201) {
    throw new Error('YouTube upload failed: ' + upRes.status + ' ' + respText.slice(0, 300));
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

async function runRecordings(ctx, state) {
  const { data, config } = ctx;
  const settings = config.settings || {};
  const rec = settings.recordings || {};
  const tokens = rec.shareTokens || [];
  if (tokens.length === 0) return;

  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    console.log('[recordings] YouTube credentials not set; skipping');
    return;
  }

  state.uploadedVideos = state.uploadedVideos || [];
  const seminar = data.loadSeminar();
  const accessToken = await getAccessToken(clientId, clientSecret, refreshToken);

  for (const token of tokens) {
    let files;
    try {
      files = await listShare(token);
    } catch (e) {
      console.log('[recordings] list error:', e.message);
      continue;
    }
    const videos = files.filter((f) => !f.is_dir && /\.(mp4|mov|m4v|webm)$/i.test(f.file_name || ''));
    for (const f of videos) {
      const key = token + ':' + f.file_path;
      if (state.uploadedVideos.includes(key)) continue;

      const speakerName = String(f.file_name).replace(/\.(mp4|mov|m4v|webm)$/i, '').trim();
      const talk = findTalkBySpeaker(seminar, speakerName);
      if (!talk) {
        console.log('[recordings] no matching talk for "' + speakerName + '"; skipping');
        continue;
      }

      const title = plainText(talk.title) ? plainText(talk.title) + ' — ' + talk.speaker : talk.speaker;
      const description = [
        'Speaker: ' + talk.speaker + (talk.affiliation ? ' (' + talk.affiliation + ')' : ''),
        talk.abstract ? '\n\nAbstract:\n' + plainText(talk.abstract) : '',
        '\n\nEast Asian Seminar on Topology (EAST)\n' + (settings.siteUrl || ''),
      ].join('');

      const dest = path.join(data.ROOT, 'tmp', f.file_name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      try {
        console.log('[recordings] downloading', f.file_name);
        await downloadFile(token, f.file_path, dest);
        console.log('[recordings] uploading to YouTube:', f.file_name);
        const videoId = await uploadToYouTube(accessToken, dest, title, description, rec.privacyStatus);
        talk.youtube = 'https://youtu.be/' + videoId;
        data.saveSeminar(seminar);
        state.uploadedVideos.push(key);
        console.log('[recordings] uploaded:', f.file_name, '->', videoId);
      } catch (e) {
        console.log('[recordings] error for', f.file_name, ':', e.message);
      } finally {
        try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch {}
      }
    }
  }
}

module.exports = { runRecordings };
