// Vuno Connect - Instagram & Facebook video algılama ve yüzen indirme baloncuğu (main world kodu)
// Yalnızca instagram.com, facebook.com ve messenger.com webview'larında enjekte edilir.

const INSTAGRAM_VIDEO_MAIN_WORLD = `(() => {
  if (window.__vunoIgVideoReady) return;
  window.__vunoIgVideoReady = true;

  const IS_FACEBOOK = /(^|\\.)(facebook\\.com|fb\\.com|messenger\\.com)$/i.test(location.hostname || '');
  const IS_X = /(^|\\.)(x\\.com|twitter\\.com)$/i.test(location.hostname || '');
  const IS_TIKTOK = /(^|\\.)tiktok\\.com$/i.test(location.hostname || '');
  const IS_YTMUSIC = /^music\\.youtube\\.com$/i.test(location.hostname || '');
  const IS_YOUTUBE = /(^|\\.)youtube\\.com$/i.test(location.hostname || '');
  const IS_REDDIT = /(^|\\.)reddit\\.com$/i.test(location.hostname || '');
  const IS_THREADS = /(^|\\.)threads\\.(net|com)$/i.test(location.hostname || '');
  const IS_LINKEDIN = /(^|\\.)linkedin\\.com$/i.test(location.hostname || '');
  const PLATFORM = IS_FACEBOOK ? 'facebook' : IS_X ? 'x' : IS_TIKTOK ? 'tiktok' : IS_YTMUSIC ? 'ytmusic' : IS_YOUTUBE ? 'youtube' : IS_REDDIT ? 'reddit' : IS_THREADS ? 'threads' : IS_LINKEDIN ? 'linkedin' : 'instagram';

  /* -------------------- Medya Önbelleği (GraphQL / API / SSR) -------------------- */

  const registry = {
    byId: new Map(),
    byCode: new Map(),
    byThumb: new Map(),
    recent: []
  };
  const MAX_CACHE = 250;
  const scannedScripts = new WeakSet();

  function normThumbKey(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const clean = url.split('?')[0];
      const seg = clean.substring(clean.lastIndexOf('/') + 1);
      return seg && seg.length > 8 ? seg : '';
    } catch (_) {
      return '';
    }
  }

  function decodeXmlUrl(u) {
    if (!u || typeof u !== 'string') return '';
    return u
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/\\\\u0026/g, '&')
      .replace(/\\\\\\//g, '/');
  }

  function extractDashVideoUrl(manifest) {
    if (!manifest || typeof manifest !== 'string') return '';
    try {
      // Video AdaptationSet içindeki en yüksek bant genişliğine sahip mp4 BaseURL'ini seç
      const repRegex = /<Representation[^>]*mimeType=["']video\\/mp4["'][^>]*>([\\s\\S]*?)<\\/Representation>/gi;
      let bestUrl = '';
      let bestBw = -1;
      let m;
      while ((m = repRegex.exec(manifest)) !== null) {
        const tag = m[0];
        const bwMatch = tag.match(/bandwidth=["'](\\d+)["']/i);
        const bw = bwMatch ? Number(bwMatch[1]) : 0;
        const baseMatch = tag.match(/<BaseURL[^>]*>([^<]+)<\\/BaseURL>/i);
        if (baseMatch && baseMatch[1]) {
          const url = decodeXmlUrl(baseMatch[1].trim());
          if (/^https?:\\/\\//i.test(url) && bw >= bestBw) {
            bestBw = bw;
            bestUrl = url;
          }
        }
      }
      if (bestUrl) return bestUrl;
      const anyBase = manifest.match(/<BaseURL[^>]*>(https?:\\/\\/[^<]+)<\\/BaseURL>/i);
      if (anyBase && anyBase[1]) return decodeXmlUrl(anyBase[1].trim());
    } catch (_) {}
    return '';
  }

  function pickBestVideoUrl(obj) {
    if (!obj || typeof obj !== 'object') return '';
    if (Array.isArray(obj.video_versions) && obj.video_versions.length > 0) {
      let best = null;
      let bestScore = -1;
      for (const v of obj.video_versions) {
        if (!v || typeof v.url !== 'string' || !/^https?:\\/\\//i.test(v.url)) continue;
        const score = (Number(v.width) || 0) * (Number(v.height) || 0);
        if (score >= bestScore) {
          bestScore = score;
          best = v.url;
        }
      }
      if (best) return best;
    }

    // Facebook Comet (2025/2026) progressive_urls dizisi (HD öncelikli)
    if (Array.isArray(obj.progressive_urls) && obj.progressive_urls.length > 0) {
      let hd = '';
      let sd = '';
      for (const item of obj.progressive_urls) {
        if (!item || typeof item.progressive_url !== 'string' || !/^https?:\\/\\//i.test(item.progressive_url)) continue;
        const q = String((item.metadata && item.metadata.quality) || item.quality || '').toUpperCase();
        if (q === 'HD' || q.includes('HD')) hd = item.progressive_url;
        else if (!sd) sd = item.progressive_url;
      }
      if (hd) return hd;
      if (sd) return sd;
    }

    // X (Twitter) video_info.variants (en yüksek bitrate mp4)
    const variants = (obj.video_info && Array.isArray(obj.video_info.variants)) ? obj.video_info.variants : (Array.isArray(obj.variants) ? obj.variants : null);
    if (variants && variants.length > 0) {
      let bestUrl = '';
      let bestBitrate = -1;
      for (const v of variants) {
        if (!v || typeof v.url !== 'string' || !/^https?:\\/\\//i.test(v.url)) continue;
        const ct = String(v.content_type || '').toLowerCase();
        if (ct && !ct.includes('mp4')) continue;
        if (!ct && !/\\.mp4(\\?|$)/i.test(v.url)) continue;
        const br = Number(v.bitrate) || 0;
        if (br >= bestBitrate) {
          bestBitrate = br;
          bestUrl = v.url;
        }
      }
      if (bestUrl) return bestUrl;
    }

    // TikTok bitrateInfo / PlayAddr / playAddr / downloadAddr
    if (Array.isArray(obj.bitrateInfo) && obj.bitrateInfo.length > 0) {
      for (const bi of obj.bitrateInfo) {
        const list = bi && bi.PlayAddr && Array.isArray(bi.PlayAddr.UrlList) ? bi.PlayAddr.UrlList : null;
        if (list) {
          const hit = list.find((u) => typeof u === 'string' && /^https?:\\/\\//i.test(u));
          if (hit) return hit;
        }
      }
    }

    const directFields = [
      'browser_native_hd_url',
      'playable_url_quality_hd',
      'hd_src_no_ratelimit',
      'hd_src',
      'video_url',
      'playable_url',
      'browser_native_sd_url',
      'sd_src_no_ratelimit',
      'sd_src',
      'progressive_url',
      'downloadAddr',
      'playAddr'
    ];
    for (const f of directFields) {
      if (typeof obj[f] === 'string' && /^https?:\\/\\//i.test(obj[f])) {
        return obj[f];
      }
    }

    const dashFields = ['video_dash_manifest', 'dash_manifest', 'dash_manifest_xml_string'];
    for (const df of dashFields) {
      if (typeof obj[df] === 'string' && obj[df].includes('<BaseURL')) {
        const dash = extractDashVideoUrl(obj[df]);
        if (dash) return dash;
      }
    }

    return '';
  }

  function registerMedia(entry) {
    if (!entry || !entry.url) return;
    if (entry.id) {
      registry.byId.set(entry.id, entry);
      if (registry.byId.size > MAX_CACHE) registry.byId.delete(registry.byId.keys().next().value);
    }
    if (entry.code) {
      registry.byCode.set(entry.code, entry);
      if (registry.byCode.size > MAX_CACHE) registry.byCode.delete(registry.byCode.keys().next().value);
    }
    if (entry.thumbs) {
      for (const tk of entry.thumbs) {
        registry.byThumb.set(tk, entry);
        if (registry.byThumb.size > MAX_CACHE * 2) registry.byThumb.delete(registry.byThumb.keys().next().value);
      }
    }
    registry.recent.push(entry);
    if (registry.recent.length > MAX_CACHE) registry.recent.shift();
  }

  function extractMediaFromObject(root, maxNodes = 22000) {
    if (!root || typeof root !== 'object') return;
    const stack = [root];
    const seen = new WeakSet();
    let visited = 0;

    while (stack.length > 0 && visited < maxNodes) {
      const cur = stack.pop();
      if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
      seen.add(cur);
      visited++;

      if (!Array.isArray(cur)) {
        const videoUrl = pickBestVideoUrl(cur);
        if (videoUrl) {
          const rawId = cur.video_id || cur.videoId || cur.pk || cur.id || cur.media_id || '';
          const id = rawId ? String(rawId).split('_')[0] : '';
          const code = typeof cur.code === 'string' ? cur.code : (typeof cur.shortcode === 'string' ? cur.shortcode : '');
          const username =
            (cur.user && cur.user.username) ||
            (cur.owner && (cur.owner.username || cur.owner.name)) ||
            (Array.isArray(cur.actors) && cur.actors[0] && cur.actors[0].name) ||
            (typeof cur.username === 'string' ? cur.username : '') ||
            '';

          const thumbs = [];
          const pushThumb = (u) => {
            const k = normThumbKey(u);
            if (k) thumbs.push(k);
          };
          if (cur.image_versions2 && Array.isArray(cur.image_versions2.candidates)) {
            for (const c of cur.image_versions2.candidates) if (c && c.url) pushThumb(c.url);
          }
          if (cur.display_url) pushThumb(cur.display_url);
          if (cur.thumbnail_url) pushThumb(cur.thumbnail_url);
          if (cur.cover_frame_url) pushThumb(cur.cover_frame_url);
          if (cur.thumbnail_src) pushThumb(cur.thumbnail_src);
          if (cur.first_frame_thumbnail) pushThumb(cur.first_frame_thumbnail);
          if (cur.preferred_thumbnail && cur.preferred_thumbnail.image && cur.preferred_thumbnail.image.uri) {
            pushThumb(cur.preferred_thumbnail.image.uri);
          }
          if (cur.thumbnailImage && cur.thumbnailImage.uri) pushThumb(cur.thumbnailImage.uri);
          if (cur.previewImage && cur.previewImage.uri) pushThumb(cur.previewImage.uri);

          registerMedia({ url: videoUrl, id, code, username, thumbs, ts: Date.now() });
        }

        const keys = Object.keys(cur);
        for (let i = 0; i < keys.length; i++) {
          const val = cur[keys[i]];
          if (val && typeof val === 'object') stack.push(val);
        }
      } else {
        for (let i = 0; i < cur.length; i++) {
          const val = cur[i];
          if (val && typeof val === 'object') stack.push(val);
        }
      }
    }
  }

  function ingestJsonText(text) {
    if (!text || typeof text !== 'string') return;
    if (
      !text.includes('video_versions') &&
      !text.includes('video_url') &&
      !text.includes('playable_url') &&
      !text.includes('browser_native_hd_url') &&
      !text.includes('browser_native_sd_url') &&
      !text.includes('progressive_url') &&
      !text.includes('hd_src') &&
      !text.includes('sd_src') &&
      !text.includes('video_info') &&
      !text.includes('playAddr') &&
      !text.includes('downloadAddr') &&
      !text.includes('dash_manifest')
    ) {
      return;
    }
    try {
      // Instagram bazı GraphQL yanıtlarında birden fazla satır JSON (NDJSON) veya "for (;;);" öneki kullanır
      const cleaned = text.replace(/^for\\s*\\(;;\\);\\s*/, '').trim();
      if (!cleaned) return;
      if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
        try {
          extractMediaFromObject(JSON.parse(cleaned));
          return;
        } catch (_) {
          // NDJSON olabilir — satır satır dene
          const lines = cleaned.split('\\n');
          for (const line of lines) {
            const l = line.trim();
            if (!l || (!l.startsWith('{') && !l.startsWith('['))) continue;
            try { extractMediaFromObject(JSON.parse(l)); } catch (_) {}
          }
        }
      }
    } catch (_) {}
  }

  function scanSsrScripts() {
    try {
      const scripts = document.querySelectorAll('script[type="application/json"]');
      for (const s of scripts) {
        if (scannedScripts.has(s)) continue;
        scannedScripts.add(s);
        const txt = s.textContent || '';
        if (txt.length > 50) ingestJsonText(txt);
      }
    } catch (_) {}
  }

  // fetch dinleyici (pasif, sayfayı yavaşlatmaz)
  try {
    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = function (...args) {
        const p = origFetch.apply(this, args);
        try {
          const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
          const interesting = /graphql|\\/api\\/v1\\/|\\/i\\/api\\/|__a=1|clips|feed|stories|media|recommend|item_list|TweetDetail|HomeTimeline/i.test(reqUrl);
          if (interesting) {
            p.then((res) => {
              if (!res || !res.ok) return;
              const ct = (res.headers && res.headers.get('content-type')) || '';
              if (!ct || /json|javascript|text/i.test(ct)) {
                res.clone().text().then((t) => setTimeout(() => ingestJsonText(t), 0)).catch(() => {});
              }
            }).catch(() => {});
          }
        } catch (_) {}
        return p;
      };
    }
  } catch (_) {}

  // XHR dinleyici
  try {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__vunoUrl = typeof url === 'string' ? url : '';
      return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      try {
        if (this.__vunoUrl && /graphql|\\/api\\/v1\\/|\\/i\\/api\\/|__a=1|clips|feed|stories|media|recommend|item_list|TweetDetail|HomeTimeline/i.test(this.__vunoUrl)) {
          this.addEventListener('load', () => {
            try {
              if (this.responseType === '' || this.responseType === 'text') {
                const t = this.responseText;
                if (t) setTimeout(() => ingestJsonText(t), 0);
              }
            } catch (_) {}
          });
        }
      } catch (_) {}
      return origSend.apply(this, args);
    };
  } catch (_) {}

  /* -------------------- React Fiber & DOM'dan Video Çözümleme -------------------- */

  function shortcodeToMediaId(shortcode) {
    if (!shortcode || typeof shortcode !== 'string') return '';
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    try {
      let id = 0n;
      for (const ch of shortcode) {
        const idx = alphabet.indexOf(ch);
        if (idx < 0) return '';
        id = id * 64n + BigInt(idx);
      }
      return id.toString();
    } catch (_) {
      return '';
    }
  }

  function searchPropsForMedia(obj, depth, seen, hints) {
    if (!obj || typeof obj !== 'object' || depth > 5 || seen.has(obj)) return null;
    if (obj instanceof Node || obj === window || obj === document) return null;
    seen.add(obj);

    const url = pickBestVideoUrl(obj);
    if (url) {
      const code = typeof obj.code === 'string' ? obj.code : (typeof obj.shortcode === 'string' ? obj.shortcode : hints.shortcode);
      const rawId = obj.pk || obj.id || obj.media_id || '';
      const id = rawId ? String(rawId).split('_')[0] : hints.mediaId;
      const username =
        (obj.user && obj.user.username) ||
        (obj.owner && obj.owner.username) ||
        (typeof obj.username === 'string' ? obj.username : '') ||
        hints.username;
      return { url, shortcode: code || '', mediaId: id || '', username: username || '' };
    }

    if (!hints.shortcode && (typeof obj.code === 'string' || typeof obj.shortcode === 'string')) {
      const c = obj.code || obj.shortcode;
      if (/^[A-Za-z0-9_-]{6,20}$/.test(c)) hints.shortcode = c;
    }
    if (!hints.mediaId && (obj.video_id || obj.videoId || obj.pk || obj.media_id)) {
      const id = String(obj.video_id || obj.videoId || obj.pk || obj.media_id).split('_')[0];
      if (/^\\d{8,25}$/.test(id)) hints.mediaId = id;
    }
    if (!hints.username) {
      const u = (obj.user && obj.user.username) || (obj.owner && (obj.owner.username || obj.owner.name));
      if (typeof u === 'string' && u.length > 0 && u.length < 50) hints.username = u;
    }

    const keys = Array.isArray(obj) ? null : Object.keys(obj);
    if (keys) {
      // Önce yüksek olasılıklı anahtarları tara (Instagram + Facebook Comet)
      const priority = [
        'videoDeliveryResponseFragment', 'videoDeliveryResponseResult', 'videoDeliveryLegacyFields',
        'videoPlayerProps', 'selectedVideo', 'video_data', 'implementations',
        'media', 'post', 'item', 'clip', 'node', 'video', 'videoData', 'data', 'story',
        'xdt_shortcode_media', 'original_media'
      ];
      for (const pk of priority) {
        if (pk in obj && obj[pk] && typeof obj[pk] === 'object') {
          const found = searchPropsForMedia(obj[pk], depth + 1, seen, hints);
          if (found) return found;
        }
      }
      for (let i = 0; i < Math.min(keys.length, 30); i++) {
        const k = keys[i];
        if (k.startsWith('_') || k === 'children' || k === 'ref') continue;
        const v = obj[k];
        if (v && typeof v === 'object') {
          const found = searchPropsForMedia(v, depth + 1, seen, hints);
          if (found) return found;
        }
      }
    } else {
      for (let i = 0; i < Math.min(obj.length, 15); i++) {
        const found = searchPropsForMedia(obj[i], depth + 1, seen, hints);
        if (found) return found;
      }
    }
    return null;
  }

  function inspectReactFiber(videoEl) {
    const hints = { shortcode: '', mediaId: '', username: '' };
    const seen = new WeakSet();
    let el = videoEl;

    for (let up = 0; up < 10 && el; up++) {
      try {
        const keys = Object.keys(el);
        const fiberKey = keys.find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
        const propsKey = keys.find((k) => k.startsWith('__reactProps$'));

        if (propsKey && el[propsKey]) {
          const res = searchPropsForMedia(el[propsKey], 0, seen, hints);
          if (res) return res;
        }

        if (fiberKey && el[fiberKey]) {
          let fiber = el[fiberKey];
          for (let step = 0; step < 45 && fiber; step++) {
            if (fiber.memoizedProps) {
              const res = searchPropsForMedia(fiber.memoizedProps, 0, seen, hints);
              if (res) return res;
            }
            fiber = fiber.return;
          }
        }
      } catch (_) {}
      el = el.parentElement;
    }

    return { url: '', ...hints };
  }

  function collectDomHints(videoEl) {
    const hints = { shortcode: '', mediaId: '', username: '', thumbs: [] };
    try {
      if (videoEl.poster) {
        const k = normThumbKey(videoEl.poster);
        if (k) hints.thumbs.push(k);
      }

      // Video kapsayıcısını bul (article, section veya yakın büyük kapsayıcı)
      const container =
        videoEl.closest('article') ||
        videoEl.closest('[role="dialog"]') ||
        videoEl.closest('section') ||
        videoEl.parentElement?.parentElement?.parentElement?.parentElement ||
        document.body;

      if (container) {
        // Poster/thumbnail resimleri
        const imgs = container.querySelectorAll('img[src]');
        for (const img of imgs) {
          const k = normThumbKey(img.src);
          if (k) hints.thumbs.push(k);
        }

        // Kısa kod / video ID linkleri (/reel/XXX/, /p/XXX/, /videos/123/, /watch/?v=123)
        const links = container.querySelectorAll('a[href]');
        for (const a of links) {
          const href = a.getAttribute('href') || '';
          const m = href.match(/^\\/(?:reel|reels|p|tv)\\/([A-Za-z0-9_-]{6,25})(?:\\/|\\?|$)/);
          if (m) {
            if (IS_FACEBOOK && /^\\d{8,25}$/.test(m[1]) && !hints.mediaId) hints.mediaId = m[1];
            else if (!hints.shortcode) hints.shortcode = m[1];
          }
          if (IS_FACEBOOK && !hints.mediaId) {
            const vm = href.match(/(?:\\/videos\\/|\\/reel\\/|\\/watch\\/?\\?[^#]*v=)(\\d{8,25})/);
            if (vm) hints.mediaId = vm[1];
          }
          if (!hints.username && !IS_FACEBOOK) {
            const um = href.match(/^\\/([A-Za-z0-9._]{2,30})\\/?$/);
            if (um && !['explore', 'reels', 'direct', 'accounts', 'stories', 'p', 'reel'].includes(um[1])) {
              hints.username = um[1];
            }
          }
        }
      }

      // URL yolundan çıkarım
      const path = location.pathname || '';
      const pm = path.match(/^\\/(?:reel|reels|p|tv)\\/([A-Za-z0-9_-]{6,25})(?:\\/|$)/);
      if (pm) {
        if (IS_FACEBOOK && /^\\d{8,25}$/.test(pm[1]) && !hints.mediaId) hints.mediaId = pm[1];
        else if (!hints.shortcode) hints.shortcode = pm[1];
      }

      if (IS_FACEBOOK && !hints.mediaId) {
        const fbVid = (location.pathname + location.search).match(/(?:\\/videos\\/|\\/reel\\/|v=)(\\d{8,25})/);
        if (fbVid) hints.mediaId = fbVid[1];
      }

      const sm = path.match(/^\\/stories\\/([A-Za-z0-9._]+)\\/(\\d+)/);
      if (sm) {
        if (!hints.username) hints.username = sm[1];
        if (!hints.mediaId) hints.mediaId = sm[2];
      }

      if (IS_X && !hints.mediaId) {
        const xm = (location.pathname || '').match(/\\/status\\/(\\d{10,25})/);
        if (xm) hints.mediaId = xm[1];
      }

      if (IS_TIKTOK) {
        const tm = (location.pathname || '').match(/\\/@([A-Za-z0-9._]+)\\/video\\/(\\d{10,25})/);
        if (tm) {
          if (!hints.username) hints.username = tm[1];
          if (!hints.mediaId) hints.mediaId = tm[2];
        }
      }
    } catch (_) {}
    return hints;
  }

  async function fetchFromInstagramApi(mediaId, shortcode) {
    const id = mediaId || shortcodeToMediaId(shortcode);
    if (id) {
      try {
        const res = await fetch(\`https://www.instagram.com/api/v1/media/\${id}/info/\`, {
          credentials: 'include',
          headers: {
            'x-ig-app-id': '936619743392459',
            'x-requested-with': 'XMLHttpRequest'
          }
        });
        if (res.ok) {
          const data = await res.json();
          const item = data && Array.isArray(data.items) ? data.items[0] : null;
          if (item) {
            const url = pickBestVideoUrl(item);
            if (url) {
              return {
                url,
                username: (item.user && item.user.username) || '',
                shortcode: item.code || shortcode || ''
              };
            }
          }
        }
      } catch (_) {}
    }

    if (shortcode) {
      try {
        const res = await fetch(\`https://www.instagram.com/p/\${shortcode}/?__a=1&__d=dis\`, {
          credentials: 'include',
          headers: { 'x-ig-app-id': '936619743392459' }
        });
        if (res.ok) {
          const data = await res.json();
          extractMediaFromObject(data);
          const found = registry.byCode.get(shortcode);
          if (found && found.url) return found;
        }
      } catch (_) {}
    }

    return null;
  }

  function findPerformanceMp4Fallback() {
    try {
      const entries = performance.getEntriesByType('resource');
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i] && entries[i].name;
        if (!name || !/^https?:\\/\\//i.test(name)) continue;
        if (!/(cdninstagram\\.com|fbcdn\\.net|video\\.twimg\\.com|tiktokcdn|tiktokv\\.com|byteoversea)/i.test(name)) continue;
        if (!/(\\.mp4|video_mp4|mime_type=video_mp4)/i.test(name)) continue;
        // DASH segment parametrelerini (bytestart/byteend) temizle
        try {
          const u = new URL(name);
          u.searchParams.delete('bytestart');
          u.searchParams.delete('byteend');
          return u.toString();
        } catch (_) {
          return name;
        }
      }
    } catch (_) {}
    return '';
  }

  function resolveYouTubeVideo(videoEl) {
    try {
      let videoId = '';
      let title = '';
      let fallbackDirectUrl = '';

      const player = document.getElementById('movie_player') || videoEl.closest('.html5-video-player');
      if (player && typeof player.getVideoData === 'function') {
        const vd = player.getVideoData();
        if (vd && vd.video_id) videoId = String(vd.video_id);
        if (vd && vd.title) title = String(vd.title);
      }

      if (!videoId) {
        const path = location.pathname || '';
        const sm = path.match(/^\\/shorts\\/([A-Za-z0-9_-]{8,15})/);
        if (sm) videoId = sm[1];
      }
      if (!videoId) {
        try {
          const v = new URLSearchParams(location.search).get('v');
          if (v && /^[A-Za-z0-9_-]{8,15}$/.test(v)) videoId = v;
        } catch (_) {}
      }
      if (!videoId) {
        const link = videoEl.closest('ytd-reel-video-renderer, ytd-rich-item-renderer, ytd-video-renderer')?.querySelector('a[href*="/watch?v="], a[href*="/shorts/"]');
        const href = link ? (link.getAttribute('href') || '') : '';
        const lm = href.match(/(?:v=|\\/shorts\\/)([A-Za-z0-9_-]{8,15})/);
        if (lm) videoId = lm[1];
      }

      // Yedek: yt-dlp yoksa doğrudan progressive MP4 (varsa)
      try {
        const pr = (player && typeof player.getPlayerResponse === 'function' ? player.getPlayerResponse() : null) || window.ytInitialPlayerResponse;
        const formats = pr && pr.streamingData && Array.isArray(pr.streamingData.formats) ? pr.streamingData.formats : [];
        let best = null;
        let bestH = -1;
        for (const f of formats) {
          if (f && typeof f.url === 'string' && /^https?:\\/\\//i.test(f.url) && (!f.mimeType || f.mimeType.includes('video/mp4'))) {
            const h = Number(f.height) || 0;
            if (h >= bestH) { bestH = h; best = f.url; }
          }
        }
        if (best) fallbackDirectUrl = best;
        if (!title && pr && pr.videoDetails && pr.videoDetails.title) title = String(pr.videoDetails.title);
      } catch (_) {}

      if (IS_YTMUSIC && !title) {
        const barTitle = document.querySelector('ytmusic-player-bar .title');
        if (barTitle && barTitle.textContent) title = barTitle.textContent.trim();
      }
      if (!title) {
        title = (document.title || '').replace(/\\s*-\\s*YouTube(?:\\s*Music)?$/i, '').trim();
      }

      const isShort = /^\\/shorts\\//i.test(location.pathname || '');
      const pageUrl = videoId
        ? (isShort ? \`https://www.youtube.com/shorts/\${videoId}\` : \`https://www.youtube.com/watch?v=\${videoId}\`)
        : location.href;

      if (!videoId && !fallbackDirectUrl) return null;
      return {
        url: pageUrl,
        meta: {
          platform: IS_YTMUSIC ? 'ytmusic' : 'youtube',
          mediaType: IS_YTMUSIC ? 'audio' : 'video',
          username: title,
          shortcode: videoId,
          fallbackDirectUrl
        }
      };
    } catch (_) {
      return null;
    }
  }

  function closestAcrossShadow(el, selector) {
    let cur = el;
    while (cur) {
      if (cur.nodeType === 1) {
        const hit = cur.closest(selector);
        if (hit) return hit;
      }
      const root = cur.getRootNode && cur.getRootNode();
      cur = root && root.host ? root.host : null;
    }
    return null;
  }

  function resolveRedditVideo(videoEl) {
    try {
      const post = closestAcrossShadow(videoEl, 'shreddit-post, article');
      const player = closestAcrossShadow(videoEl, 'shreddit-player-2, shreddit-player');

      let permalink = post ? (post.getAttribute('permalink') || '') : '';
      if (!permalink && post) {
        const a = post.querySelector('a[href*="/comments/"]');
        if (a) permalink = a.getAttribute('href') || '';
      }
      let pageUrl = '';
      if (permalink) {
        pageUrl = permalink.startsWith('http') ? permalink : \`https://www.reddit.com\${permalink}\`;
      } else if (/\\/comments\\//i.test(location.pathname || '')) {
        pageUrl = location.href;
      }

      const contentHref = post ? (post.getAttribute('content-href') || '') : '';
      if (!pageUrl && /^https?:\\/\\/v\\.redd\\.it\\//i.test(contentHref)) {
        pageUrl = contentHref;
      }

      let fallbackDirectUrl = '';
      const directSrc = videoEl.currentSrc || videoEl.src || '';
      if (/^https?:\\/\\//i.test(directSrc) && /\\.mp4(\\?|$)/i.test(directSrc)) {
        fallbackDirectUrl = directSrc;
      } else if (player) {
        const pSrc = player.getAttribute('src') || '';
        if (/^https?:\\/\\//i.test(pSrc) && /\\.mp4(\\?|$)/i.test(pSrc)) fallbackDirectUrl = pSrc;
        if (!fallbackDirectUrl) {
          const pkg = player.getAttribute('packaged-media-json');
          if (pkg) {
            try {
              const parsed = JSON.parse(pkg);
              const mp4s = parsed?.playbackMp4s?.permutations || [];
              let best = null;
              let bestDim = -1;
              for (const p of mp4s) {
                const s = p && p.source;
                if (s && s.url && (s.dimensions?.width || 0) * (s.dimensions?.height || 0) >= bestDim) {
                  bestDim = (s.dimensions?.width || 0) * (s.dimensions?.height || 0);
                  best = s.url;
                }
              }
              if (best) fallbackDirectUrl = best;
            } catch (_) {}
          }
        }
      }

      const title = (post && (post.getAttribute('post-title') || post.getAttribute('aria-label'))) || '';
      const idMatch = (pageUrl || '').match(/\\/comments\\/([a-z0-9]+)/i);
      const shortcode = idMatch ? idMatch[1] : '';

      if (!pageUrl && !fallbackDirectUrl) return null;
      return {
        url: pageUrl || fallbackDirectUrl,
        meta: {
          platform: 'reddit',
          username: title,
          shortcode,
          fallbackDirectUrl
        }
      };
    } catch (_) {
      return null;
    }
  }

  function resolveLinkedInVideo(videoEl) {
    try {
      const dsHost = videoEl.closest('[data-sources]') || videoEl;
      const rawDs = dsHost && dsHost.getAttribute ? dsHost.getAttribute('data-sources') : '';
      let bestUrl = '';
      if (rawDs) {
        try {
          const list = JSON.parse(rawDs);
          if (Array.isArray(list)) {
            let bestBr = -1;
            for (const item of list) {
              if (!item || typeof item.src !== 'string' || !/^https?:\\/\\//i.test(item.src)) continue;
              const type = String(item.type || '').toLowerCase();
              if (type && !type.includes('mp4')) continue;
              const br = Number(item['data-bitrate'] || item.bitrate) || 0;
              if (br >= bestBr) { bestBr = br; bestUrl = item.src; }
            }
          }
        } catch (_) {}
      }
      if (!bestUrl) {
        const direct = videoEl.currentSrc || videoEl.src || '';
        if (/^https?:\\/\\//i.test(direct)) bestUrl = direct;
      }
      if (!bestUrl) {
        const entries = performance.getEntriesByType('resource');
        for (let i = entries.length - 1; i >= 0; i--) {
          const n = entries[i] && entries[i].name;
          if (n && /licdn\\.com/i.test(n) && /mp4/i.test(n)) { bestUrl = n; break; }
        }
      }
      if (!bestUrl) return null;
      return { url: bestUrl, meta: { platform: 'linkedin', mediaType: 'video' } };
    } catch (_) {
      return null;
    }
  }

  async function resolveVideoForElement(videoEl) {
    if (!videoEl) return null;

    if (IS_YOUTUBE) {
      return resolveYouTubeVideo(videoEl);
    }
    if (IS_REDDIT) {
      return resolveRedditVideo(videoEl);
    }
    if (IS_LINKEDIN) {
      return resolveLinkedInVideo(videoEl);
    }

    // 1. Doğrudan https:// kaynaklı video
    const directSrc = videoEl.currentSrc || videoEl.src || '';
    if (/^https?:\\/\\//i.test(directSrc)) {
      const domHints = collectDomHints(videoEl);
      return { url: directSrc, meta: { platform: PLATFORM, username: domHints.username, shortcode: domHints.shortcode || domHints.mediaId } };
    }

    // 2. React Fiber üzerinden doğrudan video_versions / video_url / progressive_urls
    const fiberResult = inspectReactFiber(videoEl);
    if (fiberResult && fiberResult.url) {
      return {
        url: fiberResult.url,
        meta: { platform: PLATFORM, username: fiberResult.username, shortcode: fiberResult.shortcode || fiberResult.mediaId }
      };
    }

    // 3. SSR scriptlerini ve DOM ipuçlarını birleştirip önbellekte ara
    scanSsrScripts();
    const domHints = collectDomHints(videoEl);
    const mediaId = fiberResult.mediaId || domHints.mediaId;
    const shortcode = fiberResult.shortcode || domHints.shortcode;
    const username = fiberResult.username || domHints.username;

    if (mediaId && registry.byId.has(mediaId)) {
      const hit = registry.byId.get(mediaId);
      return { url: hit.url, meta: { platform: PLATFORM, username: hit.username || username, shortcode: hit.code || shortcode || mediaId } };
    }
    if (shortcode && registry.byCode.has(shortcode)) {
      const hit = registry.byCode.get(shortcode);
      return { url: hit.url, meta: { platform: PLATFORM, username: hit.username || username, shortcode: hit.code || shortcode } };
    }
    for (const tk of domHints.thumbs) {
      if (registry.byThumb.has(tk)) {
        const hit = registry.byThumb.get(tk);
        return { url: hit.url, meta: { platform: PLATFORM, username: hit.username || username, shortcode: hit.code || shortcode || mediaId } };
      }
    }

    // 4. Oturum çerezleriyle Instagram API'den canlı çek (yalnızca Instagram)
    if (PLATFORM === 'instagram' && (mediaId || shortcode)) {
      const apiHit = await fetchFromInstagramApi(mediaId, shortcode);
      if (apiHit && apiHit.url) {
        return { url: apiHit.url, meta: { platform: PLATFORM, username: apiHit.username || username, shortcode: apiHit.shortcode || shortcode } };
      }
    }

    // 5. Son çare: tarayıcı ağ kaynaklarından mp4
    const perfUrl = findPerformanceMp4Fallback();
    if (perfUrl) {
      return { url: perfUrl, meta: { platform: PLATFORM, username, shortcode: shortcode || mediaId } };
    }

    return null;
  }

  /* -------------------- Fotoğraf Çözümleme (Yüksek Çözünürlük) -------------------- */

  function pickBestImageUrl(img) {
    if (!img) return '';
    // Reddit gönderisinde orijinal i.redd.it varsa preview yerine onu kullan
    if (IS_REDDIT) {
      const post = closestAcrossShadow(img, 'shreddit-post, article');
      const contentHref = post ? (post.getAttribute('content-href') || '') : '';
      if (/^https?:\\/\\/i\\.redd\\.it\\//i.test(contentHref)) {
        return contentHref;
      }
    }

    let bestUrl = '';
    const srcset = img.getAttribute('srcset') || '';
    if (srcset) {
      let bestW = -1;
      const parts = srcset.split(',');
      for (const p of parts) {
        const seg = p.trim().split(/\\s+/);
        if (!seg[0] || !/^https?:\\/\\//i.test(seg[0])) continue;
        const wMatch = seg[1] && seg[1].match(/^(\\d+(?:\\.\\d+)?)[wx]$/i);
        const w = wMatch ? parseFloat(wMatch[1]) : 0;
        if (w >= bestW) {
          bestW = w;
          bestUrl = seg[0];
        }
      }
    }

    if (!bestUrl) {
      bestUrl = img.currentSrc || img.src || '';
    }
    if (!/^https?:\\/\\//i.test(bestUrl)) return '';

    // X (Twitter) fotoğraflarında orijinal kaliteye yükselt (name=orig)
    if (IS_X && /pbs\\.twimg\\.com\\/media\\//i.test(bestUrl)) {
      try {
        const u = new URL(bestUrl);
        u.searchParams.set('name', 'orig');
        return u.toString();
      } catch (_) {}
    }

    return bestUrl;
  }

  function isDownloadablePhoto(img) {
    if (!img || img.tagName !== 'IMG' || !img.isConnected) return false;
    if (IS_YOUTUBE) return false; // YouTube'da sadece videolarda baloncuk çıksın
    const src = img.currentSrc || img.src || '';
    if (!/^https?:\\/\\//i.test(src)) return false;
    if (/\\.svg(\\?|$)|emoji|twemoji|profile_images|avatar/i.test(src)) return false;
    const r = img.getBoundingClientRect();
    if (r.width < 190 || r.height < 190) return false;
    if ((img.naturalWidth || 0) < 220 || (img.naturalHeight || 0) < 180) return false;
    // Oynayan bir videonun posteri/kaplamasıysa fotoğraf baloncuğu çıkarma
    const playing = findBestPlayingVideo();
    if (playing) {
      const vr = playing.getBoundingClientRect();
      const overlapX = Math.max(0, Math.min(r.right, vr.right) - Math.max(r.left, vr.left));
      const overlapY = Math.max(0, Math.min(r.bottom, vr.bottom) - Math.max(r.top, vr.top));
      if (overlapX * overlapY > (r.width * r.height) * 0.35) return false;
    }
    return true;
  }

  function resolveImageForElement(imgEl) {
    const url = pickBestImageUrl(imgEl);
    if (!url) return null;
    let username = '';
    let shortcode = '';
    if (IS_REDDIT) {
      const post = closestAcrossShadow(imgEl, 'shreddit-post, article');
      username = (post && (post.getAttribute('post-title') || post.getAttribute('subreddit-name'))) || '';
    } else {
      const domHints = collectDomHints(imgEl);
      username = domHints.username || '';
      shortcode = domHints.shortcode || '';
    }
    return {
      url,
      meta: {
        platform: PLATFORM,
        mediaType: 'image',
        username,
        shortcode
      }
    };
  }

  /* -------------------- Yüzen İndirme Baloncuğu UI (Shadow DOM) -------------------- */

  let hostEl = null;
  let bubbleBtn = null;
  let tooltipEl = null;
  let activeVideo = null;
  let activeImage = null;
  let activeKind = 'video'; // 'video' | 'image'
  let hideTimer = null;
  let isHoveringBubble = false;
  let isDownloading = false;
  let rafId = null;

  function createIconSvg(kind) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const add = (tag, attrs) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.appendChild(el);
    };
    if (kind === 'loading') {
      svg.setAttribute('class', 'spin');
      svg.setAttribute('stroke-width', '2.4');
      add('path', { d: 'M21 12a9 9 0 1 1-6.219-8.56' });
    } else if (kind === 'done') {
      svg.setAttribute('stroke-width', '2.5');
      add('path', { d: 'M20 6L9 17l-5-5' });
    } else if (kind === 'error') {
      svg.setAttribute('stroke-width', '2.4');
      add('circle', { cx: '12', cy: '12', r: '9' });
      add('path', { d: 'M12 8v4' });
      add('path', { d: 'M12 16h.01' });
    } else {
      svg.setAttribute('stroke-width', '2.2');
      add('path', { d: 'M12 3v12' });
      add('path', { d: 'M7 10l5 5 5-5' });
      add('path', { d: 'M5 20h14' });
    }
    return svg;
  }

  function ensureBubble() {
    if (hostEl && document.documentElement.contains(hostEl)) return;
    hostEl = document.createElement('div');
    hostEl.id = '__vuno-ig-dl-host';
    hostEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    const shadow = hostEl.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = \`
      .wrap {
        position: fixed;
        top: 0;
        left: 0;
        width: 42px;
        height: 42px;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
        opacity: 0;
        transform: scale(0.86);
        transition: opacity 180ms ease, transform 180ms cubic-bezier(.2,.8,.2,1);
        will-change: transform, opacity;
      }
      .wrap.visible {
        opacity: 1;
        transform: scale(1);
      }
      .tip {
        position: absolute;
        right: 50px;
        top: 50%;
        pointer-events: none;
        background: rgba(14, 14, 22, 0.86);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        color: #f4f4fa;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.1px;
        padding: 6px 10px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
        white-space: nowrap;
        opacity: 0;
        transform: translate(6px, -50%);
        transition: opacity 160ms ease, transform 160ms ease;
      }
      .wrap.hover .tip,
      .wrap[data-state="loading"] .tip,
      .wrap[data-state="done"] .tip,
      .wrap[data-state="error"] .tip {
        opacity: 1;
        transform: translate(0, -50%);
      }
      .btn {
        pointer-events: auto;
        width: 42px;
        height: 42px;
        border-radius: 50%;
        border: 1px solid rgba(255, 255, 255, 0.22);
        background: rgba(18, 18, 28, 0.72);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        outline: none;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.14);
        transition: transform 160ms ease, background 180ms ease, border-color 180ms ease, box-shadow 180ms ease;
      }
      .btn:hover {
        transform: scale(1.08);
        background: \${IS_FACEBOOK
          ? 'linear-gradient(135deg, rgba(24, 119, 242, 0.94), rgba(12, 93, 199, 0.94))'
          : IS_X
            ? 'linear-gradient(135deg, rgba(35, 35, 42, 0.96), rgba(10, 10, 14, 0.96))'
            : IS_TIKTOK
              ? 'linear-gradient(135deg, rgba(37, 244, 238, 0.92), rgba(254, 44, 85, 0.92))'
              : IS_YOUTUBE
                ? 'linear-gradient(135deg, rgba(255, 0, 0, 0.94), rgba(204, 0, 0, 0.94))'
                : IS_REDDIT
                  ? 'linear-gradient(135deg, rgba(255, 69, 0, 0.94), rgba(217, 58, 0, 0.94))'
                  : IS_LINKEDIN
                    ? 'linear-gradient(135deg, rgba(10, 102, 194, 0.94), rgba(0, 65, 130, 0.94))'
                    : 'linear-gradient(135deg, rgba(225, 48, 108, 0.92), rgba(131, 58, 180, 0.92))'};
        border-color: rgba(255, 255, 255, 0.42);
        box-shadow: \${IS_FACEBOOK
          ? '0 10px 28px rgba(24, 119, 242, 0.44)'
          : IS_X
            ? '0 10px 28px rgba(255, 255, 255, 0.22)'
            : IS_TIKTOK
              ? '0 10px 28px rgba(254, 44, 85, 0.44)'
              : IS_YOUTUBE
                ? '0 10px 28px rgba(255, 0, 0, 0.44)'
                : IS_REDDIT
                  ? '0 10px 28px rgba(255, 69, 0, 0.44)'
                  : IS_LINKEDIN
                    ? '0 10px 28px rgba(10, 102, 194, 0.44)'
                    : '0 10px 28px rgba(225, 48, 108, 0.42)'};
      }
      .btn:active {
        transform: scale(0.95);
      }
      .wrap[data-state="loading"] .btn {
        background: rgba(30, 30, 46, 0.9);
        cursor: wait;
      }
      .wrap[data-state="done"] .btn {
        background: rgba(16, 185, 129, 0.92);
        border-color: rgba(167, 243, 208, 0.6);
        box-shadow: 0 8px 24px rgba(16, 185, 129, 0.45);
      }
      .wrap[data-state="error"] .btn {
        background: rgba(239, 68, 68, 0.92);
        border-color: rgba(254, 202, 202, 0.55);
      }
      .btn svg {
        width: 20px;
        height: 20px;
        display: block;
      }
      .spin {
        animation: vunoSpin 0.85s linear infinite;
      }
      @keyframes vunoSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
    \`;

    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    wrap.dataset.state = 'idle';

    tooltipEl = document.createElement('div');
    tooltipEl.className = 'tip';
    tooltipEl.textContent = 'Videoyu İndir';

    bubbleBtn = document.createElement('button');
    bubbleBtn.className = 'btn';
    bubbleBtn.type = 'button';
    bubbleBtn.setAttribute('aria-label', 'Videoyu İndir');
    bubbleBtn.replaceChildren(createIconSvg('idle'));

    const stopEv = (e) => {
      e.stopPropagation();
      e.preventDefault();
    };
    bubbleBtn.addEventListener('pointerdown', stopEv, true);
    bubbleBtn.addEventListener('mousedown', stopEv, true);
    bubbleBtn.addEventListener('mouseup', stopEv, true);
    bubbleBtn.addEventListener('dblclick', stopEv, true);

    bubbleBtn.addEventListener('mouseenter', () => {
      isHoveringBubble = true;
      wrap.classList.add('hover');
      clearHideTimer();
    });
    bubbleBtn.addEventListener('mouseleave', () => {
      isHoveringBubble = false;
      wrap.classList.remove('hover');
      if (activeKind === 'image' || (activeVideo && activeVideo.paused)) scheduleHide(1600);
    });

    bubbleBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (isDownloading || (!activeVideo && !activeImage)) return;

      isDownloading = true;
      const kind = activeKind;
      setBubbleState('loading', 'İndiriliyor...');
      const targetVideo = activeVideo;
      const targetImage = activeImage;

      try {
        const resolved = kind === 'image' && targetImage
          ? resolveImageForElement(targetImage)
          : await resolveVideoForElement(targetVideo);
        if (!resolved || !resolved.url) {
          setBubbleState('error', kind === 'image' ? 'Fotoğraf bulunamadı' : 'Video bulunamadı');
          setTimeout(() => resetBubbleState(), 2400);
          return;
        }
        if (!window.__vunoBridge || typeof window.__vunoBridge.downloadInstagramVideo !== 'function') {
          setBubbleState('error', 'Köprü hatası');
          setTimeout(() => resetBubbleState(), 2400);
          return;
        }
        const res = await window.__vunoBridge.downloadInstagramVideo({
          url: resolved.url,
          meta: resolved.meta || {}
        });
        if (res && res.ok) {
          setBubbleState('done', 'İndirildi');
          setTimeout(() => resetBubbleState(), 2200);
        } else {
          setBubbleState('error', 'İndirilemedi');
          setTimeout(() => resetBubbleState(), 2400);
        }
      } catch (_) {
        setBubbleState('error', 'İndirilemedi');
        setTimeout(() => resetBubbleState(), 2400);
      } finally {
        isDownloading = false;
      }
    });

    wrap.appendChild(tooltipEl);
    wrap.appendChild(bubbleBtn);
    shadow.appendChild(style);
    shadow.appendChild(wrap);
    document.documentElement.appendChild(hostEl);
  }

  function getWrap() {
    return hostEl && hostEl.shadowRoot ? hostEl.shadowRoot.querySelector('.wrap') : null;
  }

  function setBubbleState(state, label) {
    const wrap = getWrap();
    if (!wrap || !bubbleBtn || !tooltipEl) return;
    wrap.dataset.state = state;
    tooltipEl.textContent = label || 'Videoyu İndir';
    bubbleBtn.replaceChildren(createIconSvg(state));
  }

  function defaultVideoLabel() {
    return IS_YTMUSIC ? 'Müziği İndir (MP3)' : 'Videoyu İndir';
  }

  function resetBubbleState() {
    if (!isDownloading) setBubbleState('idle', activeKind === 'image' ? 'Fotoğrafı İndir' : defaultVideoLabel());
  }

  function getVisibleArea(video) {
    if (!video || !video.isConnected) return 0;
    const r = video.getBoundingClientRect();
    if (r.width < 130 || r.height < 130) return 0;
    const x1 = Math.max(0, r.left);
    const y1 = Math.max(0, r.top);
    const x2 = Math.min(window.innerWidth, r.right);
    const y2 = Math.min(window.innerHeight, r.bottom);
    if (x2 <= x1 || y2 <= y1) return 0;
    return (x2 - x1) * (y2 - y1);
  }

  function collectAllVideos() {
    const out = Array.from(document.querySelectorAll('video'));
    if (IS_REDDIT) {
      const players = document.querySelectorAll('shreddit-player-2, shreddit-player');
      for (const p of players) {
        if (p.shadowRoot) {
          const vs = p.shadowRoot.querySelectorAll('video');
          for (const v of vs) out.push(v);
        }
      }
    }
    return out;
  }

  function findBestPlayingVideo() {
    const videos = collectAllVideos();
    let best = null;
    let bestArea = 0;
    for (const v of videos) {
      if (v.paused || v.ended || v.readyState < 2) continue;
      if (IS_YTMUSIC) {
        // YouTube Music'te "Şarkı" modunda <video> gizli (0x0) olabilir, yine de yakala
        const area = getVisibleArea(v) || 1;
        if (area >= bestArea) {
          bestArea = area;
          best = v;
        }
        continue;
      }
      const area = getVisibleArea(v);
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    return best;
  }

  function clearHideTimer() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function scheduleHide(delay = 3200) {
    clearHideTimer();
    hideTimer = setTimeout(() => {
      hideTimer = null;
      if (isHoveringBubble || isDownloading) return;
      const playing = findBestPlayingVideo();
      if (playing) {
        activeKind = 'video';
        activeVideo = playing;
        activeImage = null;
        if (tooltipEl && !isDownloading) tooltipEl.textContent = 'Videoyu İndir';
        positionBubble();
        return;
      }
      const wrap = getWrap();
      if (wrap) wrap.classList.remove('visible');
      activeVideo = null;
      activeImage = null;
      stopLoop();
    }, delay);
  }

  function positionBubble() {
    const wrap = getWrap();
    const target = activeKind === 'image' ? activeImage : activeVideo;
    if (!wrap || !target) return;

    const btnSize = 42;
    const rightMargin = 14;
    let area = getVisibleArea(target);

    // YouTube Music'te <video> gizliyse albüm kapağına veya oynatma çubuğunun sağ üstüne sabitle
    if (area <= 0 && IS_YTMUSIC && activeKind === 'video') {
      const songImg = document.querySelector('#song-image img, #song-media-window');
      const imgArea = songImg ? getVisibleArea(songImg) : 0;
      if (imgArea > 0) {
        const r = songImg.getBoundingClientRect();
        const left = Math.max(10, Math.min(window.innerWidth - btnSize - 10, r.right - btnSize - rightMargin));
        const top = Math.max(10, Math.min(window.innerHeight - btnSize - 90, r.top + 14));
        wrap.style.left = \`\${Math.round(left)}px\`;
        wrap.style.top = \`\${Math.round(top)}px\`;
        wrap.classList.add('visible');
        return;
      }
      wrap.style.left = \`\${Math.max(10, window.innerWidth - btnSize - 18)}px\`;
      wrap.style.top = \`\${Math.max(10, window.innerHeight - btnSize - 92)}px\`;
      wrap.classList.add('visible');
      return;
    }

    if (area <= 0) {
      if (!isHoveringBubble && !isDownloading) {
        wrap.classList.remove('visible');
      }
      return;
    }

    const r = target.getBoundingClientRect();
    const isStory = /^\\/stories\\//i.test(location.pathname || '');
    const topOffset = isStory ? 60 : 14;

    const visRight = Math.min(window.innerWidth - 10, r.right);
    const visTop = Math.max(10, r.top);

    const left = Math.max(10, visRight - btnSize - rightMargin);
    const top = Math.min(window.innerHeight - btnSize - 12, visTop + topOffset);

    wrap.style.left = \`\${Math.round(left)}px\`;
    wrap.style.top = \`\${Math.round(top)}px\`;
    wrap.classList.add('visible');
  }

  function startLoop() {
    if (rafId) return;
    const tick = () => {
      if (!activeVideo && !activeImage && !isDownloading) {
        rafId = null;
        return;
      }
      if (activeKind === 'video') {
        const currentPlaying = findBestPlayingVideo();
        if (currentPlaying && currentPlaying !== activeVideo && !isHoveringBubble && !isDownloading) {
          activeVideo = currentPlaying;
          clearHideTimer();
        }
      }
      positionBubble();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function activateForVideo(v) {
    if (!v || v.tagName !== 'VIDEO') return;
    if (!IS_YTMUSIC && getVisibleArea(v) <= 0) return;
    ensureBubble();
    clearHideTimer();
    activeKind = 'video';
    activeVideo = v;
    activeImage = null;
    if (tooltipEl && !isDownloading) tooltipEl.textContent = defaultVideoLabel();
    positionBubble();
    startLoop();
  }

  function activateForImage(img) {
    if (!isDownloadablePhoto(img)) return;
    ensureBubble();
    clearHideTimer();
    activeKind = 'image';
    activeImage = img;
    if (tooltipEl && !isDownloading) tooltipEl.textContent = 'Fotoğrafı İndir';
    positionBubble();
    startLoop();
  }

  function eventVideoTarget(e) {
    const first = e && typeof e.composedPath === 'function' ? e.composedPath()[0] : null;
    const t = first || (e && e.target);
    return t && t.tagName === 'VIDEO' ? t : null;
  }

  // Oynatılan videoları yakala (media olayları bubble olmaz, capture=true şart; Shadow DOM için composedPath)
  document.addEventListener('play', (e) => {
    const v = eventVideoTarget(e);
    if (v) activateForVideo(v);
  }, true);

  document.addEventListener('playing', (e) => {
    const v = eventVideoTarget(e);
    if (v) activateForVideo(v);
  }, true);

  document.addEventListener('pause', (e) => {
    const v = eventVideoTarget(e);
    if (v && v === activeVideo && !isHoveringBubble && !isDownloading) {
      scheduleHide(3200);
    }
  }, true);

  document.addEventListener('ended', (e) => {
    const v = eventVideoTarget(e);
    if (v && v === activeVideo && !isHoveringBubble && !isDownloading) {
      scheduleHide(2000);
    }
  }, true);

  // Büyük fotoğrafların üzerine gelindiğinde fotoğraf indirme baloncuğunu göster
  let lastImgCheck = 0;
  document.addEventListener('mousemove', (e) => {
    if (IS_YOUTUBE || isDownloading || isHoveringBubble) return;
    const now = Date.now();
    if (now - lastImgCheck < 140) return;
    lastImgCheck = now;

    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    let img = path.find((n) => n && n.tagName === 'IMG') || null;
    if (!img && e.target && e.target.tagName === 'IMG') img = e.target;
    if (!img && document.elementsFromPoint) {
      const els = document.elementsFromPoint(e.clientX, e.clientY);
      img = els.find((n) => n && n.tagName === 'IMG') || null;
    }

    if (img && isDownloadablePhoto(img)) {
      if (activeKind !== 'image' || activeImage !== img) activateForImage(img);
    } else if (activeKind === 'image' && activeImage) {
      const r = activeImage.getBoundingClientRect();
      const inside = e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8;
      if (!inside) scheduleHide(900);
    }
  }, { passive: true });

  // Otomatik oynayan videolar için periyodik hafif kontrol (ör. sayfa ilk açıldığında veya kaydırmada)
  setInterval(() => {
    if (isDownloading || activeKind === 'image') return;
    const best = findBestPlayingVideo();
    if (best) {
      if (best !== activeVideo || !(getWrap() && getWrap().classList.contains('visible'))) {
        activateForVideo(best);
      }
    } else if (activeVideo && activeVideo.paused && !isHoveringBubble && !hideTimer) {
      scheduleHide(2500);
    }
  }, 800);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(scanSsrScripts, 400), { once: true });
  } else {
    setTimeout(scanSsrScripts, 400);
  }
})();`;

module.exports = { INSTAGRAM_VIDEO_MAIN_WORLD };
