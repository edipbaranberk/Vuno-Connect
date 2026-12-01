// Vuno Connect - Sosyal medya (Instagram, Facebook, X, TikTok, YouTube, Reddit) video indirme modülü
const { ipcMain, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const ALLOWED_VIDEO_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net|instagram\.com|facebook\.com|fbsbx\.com|twimg\.com|x\.com|twitter\.com|tiktok\.com|tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|tiktokv\.com|musical\.ly|byteoversea\.com|ibytedtos\.com|youtube\.com|youtu\.be|googlevideo\.com|reddit\.com|redd\.it|redditmedia\.com|threads\.net|threads\.com|linkedin\.com|licdn\.com)$/i;

function sanitizePart(str, fallback = 'video') {
  const clean = String(str || '')
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

const PLATFORM_ORIGINS = {
  instagram: 'https://www.instagram.com',
  facebook: 'https://www.facebook.com',
  x: 'https://x.com',
  tiktok: 'https://www.tiktok.com',
  youtube: 'https://www.youtube.com',
  ytmusic: 'https://music.youtube.com',
  reddit: 'https://www.reddit.com',
  threads: 'https://www.threads.com',
  linkedin: 'https://www.linkedin.com'
};

function guessImageExt(url, contentType = '') {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('image/png')) return '.png';
  if (ct.includes('image/webp')) return '.webp';
  if (ct.includes('image/gif')) return '.gif';
  if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return '.jpg';
  const m = String(url || '').split('?')[0].match(/\.(png|jpe?g|webp|gif)$/i);
  if (m) return '.' + m[1].toLowerCase().replace('jpeg', 'jpg');
  return '.jpg';
}

function buildFilename(meta = {}, extOverride = '') {
  const prefix = PLATFORM_ORIGINS[meta.platform] ? meta.platform : 'instagram';
  const isImage = meta.mediaType === 'image';
  const isAudio = meta.mediaType === 'audio';
  const ext = extOverride || (isImage ? '.jpg' : isAudio ? '.mp3' : '.mp4');
  const user = meta.username ? sanitizePart(meta.username, '') : '';
  const code = meta.shortcode ? sanitizePart(meta.shortcode, '') : '';
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '_',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0')
  ].join('');

  const parts = [prefix];
  if (isImage) parts.push('foto');
  if (user) parts.push(user);
  if (code) parts.push(code);
  else parts.push(stamp);
  return `${parts.join('_')}${ext}`;
}

function getUniqueSavePath(dir, filename) {
  const ext = path.extname(filename) || '.mp4';
  const base = path.basename(filename, ext);
  let candidate = path.join(dir, `${base}${ext}`);
  let n = 1;
  while (fs.existsSync(candidate) && n < 1000) {
    candidate = path.join(dir, `${base} (${n})${ext}`);
    n += 1;
  }
  return candidate;
}

function isAllowedUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return ALLOWED_VIDEO_HOSTS.test(u.hostname);
  } catch (_) {
    return false;
  }
}

function downloadWithYtDlp(pageUrl, savePath, audioOnly = false) {
  return new Promise((resolve, reject) => {
    const args = audioOnly
      ? [
          '--no-playlist',
          '-x',
          '--audio-format', 'mp3',
          '--audio-quality', '0',
          '--add-metadata',
          '-o', savePath,
          pageUrl
        ]
      : [
          '--no-playlist',
          '-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b',
          '--merge-output-format', 'mp4',
          '-o', savePath,
          pageUrl
        ];
    execFile('yt-dlp', args, { windowsHide: true, timeout: 10 * 60 * 1000 }, (err, _stdout, stderr) => {
      if (err) {
        const msg = err.code === 'ENOENT' ? 'yt-dlp-missing' : (stderr || err.message || 'yt-dlp-failed');
        const wrapped = new Error(msg);
        wrapped.code = err.code;
        return reject(wrapped);
      }
      if (!fs.existsSync(savePath)) {
        return reject(new Error('yt-dlp-no-output'));
      }
      resolve(savePath);
    });
  });
}

module.exports = function createInstagramDownloaderModule(ctx) {
  function setupInstagramDownloaderIpc() {
    ipcMain.handle('instagram:download-video', async (event, payload) => {
      const url = payload && typeof payload.url === 'string' ? payload.url.trim() : '';
      const meta = (payload && typeof payload.meta === 'object' && payload.meta) || {};

      const originBase = PLATFORM_ORIGINS[meta.platform] || PLATFORM_ORIGINS.instagram;

      if (!url || !isAllowedUrl(url)) {
        ctx.sendToMain('vuno:toast', { msg: 'Video adresi alınamadı', type: 'error' });
        return { ok: false, error: 'invalid-url' };
      }

      const isImage = meta.mediaType === 'image';
      const isAudio = meta.mediaType === 'audio';
      const downloadsDir = app.getPath('downloads');
      const requestedName = buildFilename(meta, isImage ? guessImageExt(url) : isAudio ? '.mp3' : '.mp4');
      let savePath = getUniqueSavePath(downloadsDir, requestedName);
      let finalFilename = path.basename(savePath);

      ctx.sendToMain('vuno:download-started', { filename: finalFilename });

      // YouTube, YouTube Music veya Reddit sayfa URL'i geldiyse önce yt-dlp ile indir, yoksa doğrudan MP4 yedeğine düş
      let effectiveUrl = url;
      const targetHost = new URL(url).hostname;
      const useYtDlp =
        ((meta.platform === 'youtube' || meta.platform === 'ytmusic') && /(^|\.)(youtube\.com|youtu\.be)$/i.test(targetHost)) ||
        (meta.platform === 'reddit' && /(^|\.)(reddit\.com|v\.redd\.it)$/i.test(targetHost));
      if (useYtDlp) {
        try {
          await downloadWithYtDlp(url, savePath, isAudio);
          ctx.sendToMain('vuno:download-complete', { filename: finalFilename, savePath });
          return { ok: true, filename: finalFilename, savePath };
        } catch (ytErr) {
          if (meta.fallbackDirectUrl && isAllowedUrl(meta.fallbackDirectUrl)) {
            effectiveUrl = meta.fallbackDirectUrl;
          } else {
            console.warn(`[${meta.platform}-download] hata:`, ytErr && ytErr.message ? ytErr.message : ytErr);
            const msg = ytErr && ytErr.code === 'ENOENT'
              ? 'HD video+ses indirme için sistemde yt-dlp bulunamadı'
              : 'Video indirilemedi';
            ctx.sendToMain('vuno:toast', { msg, type: 'error' });
            return { ok: false, error: ytErr && ytErr.message ? ytErr.message : 'yt-failed' };
          }
        }
      }

      let tmpPath = savePath + '.part';
      try {
        const ses = event.sender && !event.sender.isDestroyed() ? event.sender.session : null;
        const fetcher = ses && typeof ses.fetch === 'function' ? ses.fetch.bind(ses) : fetch;

        const res = await fetcher(effectiveUrl, {
          method: 'GET',
          redirect: 'follow',
          headers: {
            'User-Agent': ctx.CHROME_UA,
            'Referer': `${originBase}/`,
            'Origin': originBase
          }
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/json')) {
          throw new Error(`Beklenmeyen içerik türü: ${ct}`);
        }

        if (isImage) {
          const realExt = guessImageExt(effectiveUrl, ct);
          if (realExt && path.extname(savePath).toLowerCase() !== realExt) {
            savePath = getUniqueSavePath(downloadsDir, buildFilename(meta, realExt));
            finalFilename = path.basename(savePath);
          }
        }

        if (res.body && typeof Readable.fromWeb === 'function') {
          await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmpPath));
        } else {
          const buf = Buffer.from(await res.arrayBuffer());
          fs.writeFileSync(tmpPath, buf);
        }

        const stat = fs.statSync(tmpPath);
        if (!stat || stat.size < 1024) {
          throw new Error('İndirilen dosya boş veya bozuk');
        }

        fs.renameSync(tmpPath, savePath);
        tmpPath = null;

        ctx.sendToMain('vuno:download-complete', {
          filename: finalFilename,
          savePath
        });

        return { ok: true, filename: finalFilename, savePath };
      } catch (err) {
        if (tmpPath && fs.existsSync(tmpPath)) {
          try { fs.unlinkSync(tmpPath); } catch (_) {}
        }
        console.warn('[instagram-download] hata:', err && err.message ? err.message : err);
        ctx.sendToMain('vuno:toast', {
          msg: 'Video indirilemedi — tekrar deneyin',
          type: 'error'
        });
        return { ok: false, error: err && err.message ? err.message : 'download-failed' };
      }
    });
  }

  return { setupInstagramDownloaderIpc };
};
