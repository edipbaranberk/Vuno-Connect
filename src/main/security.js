// Vuno Connect - Webview güvenliği & oturum yapılandırması
// NOT: Bu sürümde CDP (debugger) tabanlı maske KULLANILMIYOR — Electron 44'te
// webview üzerinde debugger.attach ana süreci sessizce öldürebiliyor.
// Maskeleme webview-preload.js üzerinden webFrame.executeJavaScript ile yapılıyor.
const { app, shell, session, Menu, MenuItem, clipboard } = require('electron');
const {
  buildChromeUserAgent,
  chromelessUserAgent,
  isGoogleAccountsUrl,
  secChUaHeaders
} = require('./userAgent');

// Chromium sürümüyle eşleşen UA (userAgent.js sabit dışa aktarmaz, burada üretilir)
const CHROME_UA = buildChromeUserAgent();

const EXTERNAL_ALLOW = /accounts\.google\.com|login\.live\.com|login\.microsoftonline\.com|appleid\.apple\.com|account\.proton\.me/i;

module.exports = function createSecurityModule(ctx) {
  function applyWebviewUserAgent(contents, url) {
    if (!contents || contents.isDestroyed() || contents.getType() !== 'webview') return;
    // Google oturum sayfalarında sürümsüz ("chromeless") UA — Ferdium yaklaşımı
    const ua = isGoogleAccountsUrl(url) ? chromelessUserAgent(CHROME_UA) : CHROME_UA;
    try {
      // DİKKAT: setUserAgent yalnızca did-navigate (gezinti bittikten) sonra çağrılmalı.
      // Devam eden bir gezinti sırasında çağrılırsa Electron gezintiyi iptal eder ve
      // Electron 44'te ana süreç sessizce çökebiliyor.
      if (contents.getUserAgent() !== ua) contents.setUserAgent(ua);
    } catch (_) {}
  }

  function setupWebContentsHandling() {
    // Renderer'ın ekleyeceği her <webview> için güvenli ayarları zorla
    app.on('web-contents-created', (_e, contents) => {
      // Patron / Gizlilik Modu (Boss Key), Privacy Blur ve Webview gezinme kısayolları
      contents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown') {
          if (input.key === 'F12' || (input.control && input.shift && (input.key === 'B' || input.key === 'b'))) {
            event.preventDefault();
            if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
              ctx.mainWindow.webContents.send('app:toggle-boss-mode');
            }
          } else if (input.control && input.shift && (input.key === 'P' || input.key === 'p')) {
            event.preventDefault();
            if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
              ctx.mainWindow.webContents.send('app:toggle-privacy-blur');
            }
          } else if (contents.getType() === 'webview') {
            if (input.alt && input.key === 'ArrowLeft' && contents.navigationHistory?.canGoBack()) {
              event.preventDefault();
              contents.navigationHistory.goBack();
            } else if (input.alt && input.key === 'ArrowRight' && contents.navigationHistory?.canGoForward()) {
              event.preventDefault();
              contents.navigationHistory.goForward();
            } else if (input.key === 'F5' || (input.control && !input.shift && !input.alt && (input.key === 'r' || input.key === 'R'))) {
              event.preventDefault();
              contents.reload();
            }
          }
        }
      });

      contents.on('will-attach-webview', (_ev, webPreferences, params) => {
        delete webPreferences.preloadURL;
        webPreferences.preload = ctx.paths.WEBVIEW_PRELOAD;
        webPreferences.nodeIntegration = false;
        webPreferences.contextIsolation = true;
        webPreferences.sandbox = false;
        webPreferences.spellcheck = true;
        webPreferences.backgroundThrottling = false;
        if (!/^https:\/\//.test(params.src || '')) {
          _ev.preventDefault();
        }
      });

      if (contents.getType() === 'webview') {
        // UA sadece did-navigate (gezinti tamamlandıktan) sonra değiştirilir.
        // did-start-loading / will-navigate sırasında setUserAgent gezintiyi iptal eder
        // ve Electron 44'te ana süreci çökertebilir.
        contents.on('did-navigate', (_ev, url) => applyWebviewUserAgent(contents, url));

        // Servis dışı üst düzey gezintileri engelle ve harici tarayıcıda aç
        contents.on('will-navigate', (ev, url) => {
          let sameSiteCustom = false;
          try {
            const cur = new URL(contents.getURL());
            const next = new URL(url);
            const baseOf = (h) => h.split('.').slice(-2).join('.').toLowerCase();
            if (cur.hostname && next.hostname && baseOf(cur.hostname) === baseOf(next.hostname)) {
              sameSiteCustom = true;
            }
          } catch (_) {}
          const isAllowedNav = sameSiteCustom
            || /whatsapp\.com|instagram\.com|facebook\.com|messenger\.com|telegram\.org|discord\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com|threads\.(net|com)|reddit\.com|slack\.com|linkedin\.com|live\.com|office\.com|outlook\.com|microsoft\.com|google\.com|googleusercontent\.com|proton\.me|yandex\./i.test(url)
            || /microsoft|live\.com|office\.com|outlook|accounts\.google|appleid\.apple|account\.proton\.me|login|auth|signin|signup|oauth/i.test(url);
          if (!isAllowedNav && /^https?:\/\//.test(url)) {
            ev.preventDefault();
            shell.openExternal(url);
          }
        });

        // Harici bağlantıları varsayılan tarayıcıda aç (Giriş/OAuth hariç)
        contents.setWindowOpenHandler(({ url }) => {
          // Google / Apple OAuth popup akışları window.opener.postMessage bekler — gerçek alt pencere olarak aç
          if (/accounts\.google\.com\/(gsi|o\/oauth2|v3\/signin|signin)|appleid\.apple\.com\/auth/i.test(url)) {
            return {
              action: 'allow',
              overrideBrowserWindowOptions: {
                width: 520,
                height: 680,
                autoHideMenuBar: true,
                parent: ctx.mainWindow && !ctx.mainWindow.isDestroyed() ? ctx.mainWindow : undefined,
                webPreferences: {
                  nodeIntegration: false,
                  contextIsolation: true
                }
              }
            };
          }
          // Microsoft, Proton vb. giriş veya servis içi yönlendirmeleri webview içinde aç
          if (/microsoft|live\.com|office\.com|outlook|accounts\.google|appleid\.apple|account\.proton\.me|login|auth|signin|signup|oauth/i.test(url)) {
            setImmediate(() => {
              if (!contents.isDestroyed()) contents.loadURL(url);
            });
            return { action: 'deny' };
          }
          if (/^https?:\/\//.test(url)) shell.openExternal(url);
          return { action: 'deny' };
        });

        // Webview içi yerel sağ tık menüsü (Kes, Kopyala, Yapıştır, Yazım Denetimi)
        contents.on('context-menu', (_ev, params) => {
          const menu = new Menu();

          // Yazım denetimi önerileri
          if (params.dictionarySuggestions && params.dictionarySuggestions.length > 0) {
            for (const suggestion of params.dictionarySuggestions) {
              menu.append(new MenuItem({
                label: suggestion,
                click: () => contents.replaceMisspelling(suggestion)
              }));
            }
            menu.append(new MenuItem({ type: 'separator' }));
          }

          // Seçili metin varsa: Çevir + Kopyala
          const selectedText = (params.selectionText || '').trim();
          const targetLang = (ctx.settings && ctx.settings().translateTargetLang) || 'tr';
          if (selectedText.length > 0) {
            menu.append(new MenuItem({
              label: 'Çevir',
              click: () => {
                if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
                  ctx.mainWindow.webContents.send('vuno:translate-bubble', {
                    text: selectedText,
                    targetLang
                  });
                }
              }
            }));
            menu.append(new MenuItem({ label: 'Kopyala', role: 'copy' }));
            if (params.isEditable) {
              menu.append(new MenuItem({ label: 'Kes', role: 'cut' }));
            }
            menu.append(new MenuItem({ type: 'separator' }));
          } else {
            // Seçili metin yoksa ama panoda kopyalanmış metin varsa yine tek tıkla çevir
            const clipText = (clipboard.readText() || '').trim();
            if (clipText.length > 0 && clipText.length <= 3500) {
              menu.append(new MenuItem({
                label: 'Panodaki Metni Çevir',
                click: () => {
                  if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
                    ctx.mainWindow.webContents.send('vuno:translate-bubble', {
                      text: clipText,
                      targetLang
                    });
                  }
                }
              }));
              menu.append(new MenuItem({ type: 'separator' }));
            }
          }

          // Düzenlenebilir alanlar (metin kutuları, sohbet girişleri)
          if (params.isEditable) {
            const REPLY_LANGS = [
              ['en', 'English (EN)'],
              ['pl', 'Polski (PL)'],
              ['de', 'Deutsch (DE)'],
              ['tr', 'Türkçe (TR)'],
              ['fr', 'Français (FR)'],
              ['es', 'Español (ES)'],
              ['it', 'Italiano (IT)'],
              ['nl', 'Nederlands (NL)'],
              ['pt', 'Português (PT)'],
              ['ru', 'Русский (RU)'],
              ['ar', 'العربية (AR)'],
              ['ja', '日本語 (JA)'],
              ['ko', '한국어 (KO)']
            ];
            const replyLang = (ctx.settings && ctx.settings().translateReplyLang) || 'ask';
            const langLabelMap = Object.fromEntries(REPLY_LANGS);

            const translateEditableInPlace = async (destLang) => {
              if (!ctx.translateText || contents.isDestroyed()) return;
              try {
                const hasSelection = selectedText.length > 0;
                let sourceText = selectedText;
                if (!hasSelection) {
                  sourceText = await contents.executeJavaScript(`(() => {
                    const el = document.activeElement;
                    if (!el) return '';
                    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return (el.value || '').trim();
                    return (el.innerText || el.textContent || '').trim();
                  })()`).catch(() => '');
                }
                if (!sourceText || !sourceText.trim()) {
                  if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
                    ctx.mainWindow.webContents.send('vuno:toast', { msg: 'Çevrilecek mesaj bulunamadı', type: '' });
                  }
                  return;
                }
                const res = await ctx.translateText(sourceText, destLang, 'auto');
                if (res && res.ok && res.text && !contents.isDestroyed()) {
                  contents.focus();
                  if (!hasSelection) {
                    contents.selectAll();
                    await new Promise((r) => setTimeout(r, 35));
                  }
                  contents.insertText(res.text);
                  if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
                    ctx.mainWindow.webContents.send('vuno:toast', { msg: `Mesaj ${destLang.toUpperCase()} diline çevrildi`, type: 'success' });
                  }
                } else if (res && res.fallbackWebUrl) {
                  shell.openExternal(res.fallbackWebUrl);
                  if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
                    ctx.mainWindow.webContents.send('vuno:toast', { msg: 'Bing limiti doldu — Google Çeviri açıldı', type: '' });
                  }
                }
              } catch (err) {
                console.warn('[Yazdığımı Çevir] hata:', err.message || err);
              }
            };

            const langSubmenu = REPLY_LANGS.map(([code, label]) => ({
              label,
              click: () => translateEditableInPlace(code)
            }));

            if (replyLang !== 'ask' && langLabelMap[replyLang]) {
              menu.append(new MenuItem({
                label: `Yazdığımı Çevir (${replyLang.toUpperCase()})`,
                click: () => translateEditableInPlace(replyLang)
              }));
              menu.append(new MenuItem({
                label: 'Yazdığımı Başka Dile Çevir',
                submenu: langSubmenu
              }));
            } else {
              menu.append(new MenuItem({
                label: 'Yazdığımı Çevir',
                submenu: langSubmenu
              }));
            }
            menu.append(new MenuItem({ type: 'separator' }));

            menu.append(new MenuItem({ label: 'Yapıştır', role: 'paste' }));
            menu.append(new MenuItem({ label: 'Tümünü Seç', role: 'selectAll' }));
            menu.append(new MenuItem({ type: 'separator' }));
            menu.append(new MenuItem({ label: 'Geri Al', role: 'undo' }));
            menu.append(new MenuItem({ label: 'Yinele', role: 'redo' }));
          }

          // Bağlantı üzerindeyse
          if (params.linkURL && /^https?:\/\//.test(params.linkURL)) {
            if (menu.items.length > 0) menu.append(new MenuItem({ type: 'separator' }));
            menu.append(new MenuItem({
              label: 'Bağlantıyı Tarayıcıda Aç',
              click: () => shell.openExternal(params.linkURL)
            }));
            menu.append(new MenuItem({
              label: 'Bağlantı Adresini Kopyala',
              role: 'copyLink'
            }));
          }

          if (menu.items.length > 0 && ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
            menu.popup({ window: ctx.mainWindow });
          }
        });
      }
    });

    // Her yeni oturum (her hesap ayrı bir "persist:" bölümü) için izinler
    app.on('session-created', (ses) => configureSession(ses));
    configureSession(session.defaultSession);
  }

  function configureSession(ses) {
    ses.setUserAgent(CHROME_UA);
    const allowed = new Set([
      'notifications', 'media', 'camera', 'microphone', 'display-capture',
      'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'mediaKeySystem'
    ]);
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

    // Dosya indirme olaylarını yakala ve renderer'a bildir
    ses.on('will-download', (_event, item) => {
      const filename = item.getFilename();
      ctx.sendToMain('vuno:download-started', { filename });
      item.once('done', (_e, state) => {
        if (state === 'completed') {
          ctx.sendToMain('vuno:download-complete', {
            filename,
            savePath: item.getSavePath()
          });
        }
      });
    });

    // Giden isteklerde UA / Client Hints — Google oturumunda chromeless UA (Ferdium yaklaşımı)
    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      const googleAuth = isGoogleAccountsUrl(details.url || '');

      if (googleAuth) {
        details.requestHeaders['User-Agent'] = chromelessUserAgent(CHROME_UA);
        delete details.requestHeaders['sec-ch-ua'];
        delete details.requestHeaders['Sec-CH-UA'];
        delete details.requestHeaders['sec-ch-ua-mobile'];
        delete details.requestHeaders['Sec-CH-UA-Mobile'];
        delete details.requestHeaders['sec-ch-ua-platform'];
        delete details.requestHeaders['Sec-CH-UA-Platform'];
        delete details.requestHeaders['sec-ch-ua-full-version-list'];
        delete details.requestHeaders['Sec-CH-UA-Full-Version-List'];
      } else {
        details.requestHeaders['User-Agent'] = CHROME_UA;
        delete details.requestHeaders['sec-ch-ua'];
        delete details.requestHeaders['sec-ch-ua-mobile'];
        delete details.requestHeaders['sec-ch-ua-platform'];
        delete details.requestHeaders['sec-ch-ua-full-version-list'];
        Object.assign(details.requestHeaders, secChUaHeaders());
      }

      delete details.requestHeaders['X-Electron-Version'];
      delete details.requestHeaders['x-electron-version'];

      callback({ cancel: false, requestHeaders: details.requestHeaders });
    });
  }

  return { setupWebContentsHandling, applyWebviewUserAgent };
};
