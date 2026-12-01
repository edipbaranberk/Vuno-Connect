// Vuno Connect - IPC kanalları (store, ayarlar, kilit, bildirim, pop-up köprüsü)
const {
  ipcMain, session, Notification, nativeImage, safeStorage, app, shell, dialog
} = require('electron');
const fs = require('fs');
const crypto = require('crypto');
const { chromelessUserAgent } = require('./userAgent');
const { resolveNotificationIcon } = require('./notificationIcons');

module.exports = function createIpcModule(ctx) {
  function setupIpc() {
    ipcMain.handle('app:userAgent', () => ctx.CHROME_UA);
    ipcMain.handle('app:chromelessUserAgent', () => chromelessUserAgent(ctx.CHROME_UA));

    ipcMain.handle('shell:openExternal', async (_e, rawUrl) => {
      try {
        if (typeof rawUrl !== 'string') return false;
        const u = new URL(rawUrl);
        if (['http:', 'https:', 'mailto:'].includes(u.protocol)) {
          await shell.openExternal(rawUrl);
          return true;
        }
      } catch (_) {}
      return false;
    });

    ipcMain.handle('shell:showItemInFolder', (_e, fullPath) => {
      try {
        if (typeof fullPath === 'string' && fs.existsSync(fullPath)) {
          shell.showItemInFolder(fullPath);
          return true;
        }
      } catch (_) {}
      return false;
    });

    ipcMain.handle('store:get', () => {
      const data = JSON.parse(JSON.stringify(ctx.store.get()));
      // Kilit hash'ini renderer'a gönderme
      if (data.settings.lock) {
        data.settings.lock.hash = null;
        data.settings.lock.salt = null;
      }
      // Şifrelenmiş Gemini anahtarını renderer için çöz (diskte düz metin tutulmaz)
      try {
        if (!data.settings.aiKey && data.settings.aiKeyEnc && safeStorage.isEncryptionAvailable()) {
          data.settings.aiKey = safeStorage.decryptString(Buffer.from(data.settings.aiKeyEnc, 'base64'));
        }
      } catch (_) {}
      delete data.settings.aiKeyEnc;
      return data;
    });

    // Gelen kutusunu diske yaz (uygulama kapansa da mesajlar kaybolmasın)
    ipcMain.handle('inbox:save', (_e, items) => {
      if (!Array.isArray(items)) return false;
      const clean = items.slice(0, 30).map((m) => ({
        key: String(m.key || '').slice(0, 40),
        accountId: m.accountId,
        notifId: m.notifId,
        title: String(m.title || '').slice(0, 120),
        body: String(m.body || '').slice(0, 500),
        icon: (typeof m.icon === 'string' && m.icon.length < 100000) ? m.icon : '',
        time: Number(m.time) || Date.now(),
        read: !!m.read,
        replies: [],
        history: (Array.isArray(m.history) ? m.history : []).slice(-3).map((h) => String(h).slice(0, 500))
      }));
      ctx.store.set('inbox', clean);
      return true;
    });

    ipcMain.handle('accounts:save', (_e, accounts, activeAccountId) => {
      ctx.store.set('accounts', accounts);
      ctx.store.set('activeAccountId', activeAccountId);
      return true;
    });

    ipcMain.handle('templates:save', (_e, templates) => {
      ctx.store.set('templates', templates);
      return true;
    });

    ipcMain.handle('workspace:save', (_e, ws) => {
      ctx.store.set('activeWorkspace', ws);
      return true;
    });

    // Ayarlar, hesap listesi ve şablonları güvenli JSON yedeği olarak dışa aktar
    ipcMain.handle('backup:export', async () => {
      try {
        const res = await dialog.showSaveDialog(ctx.mainWindow || undefined, {
          title: 'Vuno Connect Yedeğini Kaydet',
          defaultPath: `vuno-connect-yedek-${new Date().toISOString().slice(0, 10)}.json`,
          filters: [{ name: 'JSON Dosyası', extensions: ['json'] }]
        });
        if (res.canceled || !res.filePath) return { ok: false, canceled: true };

        const raw = JSON.parse(JSON.stringify(ctx.store.get()));
        const safeSettings = { ...(raw.settings || {}) };
        delete safeSettings.aiKey;
        delete safeSettings.aiKeyEnc;
        if (safeSettings.lock) {
          safeSettings.lock = { enabled: false, hash: null, salt: null, autoLockMinutes: safeSettings.lock.autoLockMinutes || 0 };
        }
        const payload = {
          app: 'Vuno Connect',
          version: 1,
          exportedAt: new Date().toISOString(),
          accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
          templates: Array.isArray(raw.templates) ? raw.templates : [],
          activeWorkspace: raw.activeWorkspace || 'all',
          settings: safeSettings
        };
        fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf8');
        return { ok: true, filePath: res.filePath };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : 'export-failed' };
      }
    });

    // Yedek JSON dosyasından hesapları, şablonları ve ayarları geri yükle
    ipcMain.handle('backup:import', async () => {
      try {
        const res = await dialog.showOpenDialog(ctx.mainWindow || undefined, {
          title: 'Vuno Connect Yedeği Seç',
          properties: ['openFile'],
          filters: [{ name: 'JSON Dosyası', extensions: ['json'] }]
        });
        if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };

        const parsed = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.accounts)) {
          return { ok: false, error: 'invalid-backup' };
        }

        const cleanAccounts = parsed.accounts
          .filter((a) => a && typeof a.id === 'string' && typeof a.service === 'string')
          .map((a) => ({
            id: String(a.id).slice(0, 40),
            service: String(a.service).slice(0, 32),
            name: String(a.name || a.service).slice(0, 48),
            muted: !!a.muted,
            workspace: a.workspace === 'work' ? 'work' : 'personal',
            lastActive: Number(a.lastActive) || Date.now(),
            ...(typeof a.customUrl === 'string' && /^https:\/\//i.test(a.customUrl) ? { customUrl: a.customUrl.slice(0, 500) } : {}),
            ...(typeof a.customIcon === 'string' && a.customIcon.length < 120000 ? { customIcon: a.customIcon } : {})
          }));

        ctx.store.set('accounts', cleanAccounts);
        if (Array.isArray(parsed.templates)) {
          const cleanTpl = parsed.templates
            .filter((t) => t && typeof t.title === 'string' && typeof t.text === 'string')
            .slice(0, 100)
            .map((t) => ({ id: String(t.id || crypto.randomBytes(6).toString('hex')), title: t.title.slice(0, 80), text: t.text.slice(0, 2000) }));
          ctx.store.set('templates', cleanTpl);
        }
        if (parsed.activeWorkspace && ['all', 'personal', 'work'].includes(parsed.activeWorkspace)) {
          ctx.store.set('activeWorkspace', parsed.activeWorkspace);
        }
        if (parsed.settings && typeof parsed.settings === 'object') {
          const cur = ctx.settings();
          const { lock, aiKey, aiKeyEnc, ...safe } = parsed.settings;
          Object.assign(cur, safe);
          ctx.store.saveNow();
          ctx.applyNativeTheme();
          ctx.updateTray();
        }
        return { ok: true, count: cleanAccounts.length };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : 'import-failed' };
      }
    });

    ipcMain.handle('settings:save', (_e, partial) => {
      const s = ctx.settings();
      const { lock, ...rest } = partial || {};
      // Gemini anahtarını safeStorage ile şifreleyip diskte düz metin olarak TUTMA
      if (typeof rest.aiKey === 'string') {
        const plainKey = rest.aiKey.trim();
        if (plainKey && safeStorage.isEncryptionAvailable()) {
          try {
            s.aiKeyEnc = safeStorage.encryptString(plainKey).toString('base64');
            rest.aiKey = ''; // düz metin diske yazılmaz
          } catch (_) { s.aiKeyEnc = null; }
        } else if (!plainKey) {
          s.aiKeyEnc = null; // anahtar temizlendiyse şifreyi de sil
        }
      }
      Object.assign(s, rest);
      if (lock && typeof lock.autoLockMinutes === 'number') s.lock.autoLockMinutes = lock.autoLockMinutes;
      ctx.store.save();
      ctx.applyNativeTheme();
      ctx.applyLoginItem();
      ctx.updateTray();
      if (ctx.mainWindow) {
        const c = ctx.themeColors();
        try { ctx.mainWindow.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor }); } catch (_) { /* yoksay */ }
        ctx.mainWindow.setBackgroundColor(c.bg);
      }
      if (ctx.popupWindow) ctx.popupWindow.webContents.send('popup:theme', s.theme);
      // Renderer'ın AI özellikleri çalışmaya devam etsin: anahtarı çözüp gönder
      ctx.sendToMain('vuno:settings-changed', { ...s, aiKey: ctx.getAiKey() });
      return true;
    });

    ipcMain.handle('lock:set', (_e, pin) => {
      const s = ctx.settings();
      if (!pin) {
        s.lock = { ...s.lock, enabled: false, hash: null, salt: null };
      } else {
        const salt = crypto.randomBytes(16).toString('hex');
        s.lock = { ...s.lock, enabled: true, salt, hash: ctx.hashPin(pin, salt) };
      }
      ctx.store.saveNow();
      ctx.updateTray();
      return s.lock.enabled;
    });

    ipcMain.handle('lock:verify', (_e, pin) => {
      const { lock } = ctx.settings();
      if (!lock || !lock.enabled || !lock.hash) return true;
      const a = Buffer.from(ctx.hashPin(pin, lock.salt), 'hex');
      const b = Buffer.from(lock.hash, 'hex');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });

    ipcMain.handle('dnd:active', () => ctx.isDndActive());

    ipcMain.handle('session:clear', async (_e, partition) => {
      if (typeof partition !== 'string' || !partition.startsWith('persist:vuno-')) return false;
      const ses = session.fromPartition(partition);
      await ses.clearStorageData();
      await ses.clearCache();
      return true;
    });

    // Google tarafından şüpheli olarak damgalanmış eski auth ve domain çerezlerini tamamen sıfırla
    ipcMain.handle('session:clear-google-cookies', async (_e, partition) => {
      if (typeof partition !== 'string' || !partition.startsWith('persist:vuno-')) return false;
      const ses = session.fromPartition(partition);
      await ses.clearStorageData();
      await ses.clearCache();
      return true;
    });

    // Renderer'dan gelen yeni mesaj bildirimi
    ipcMain.on('notify', async (_e, n) => {
      const s = ctx.settings();
      if (!s.notifications || ctx.isDndActive()) return;
      const mw = ctx.mainWindow;
      const focusedOnIt = mw && mw.isVisible() && mw.isFocused() && n.isActiveAccount;
      if (focusedOnIt) return;

      let payload = s.showPreview ? n : { ...n, body: 'Yeni mesaj', icon: null };
      if (n.locked) payload = { ...n, title: n.serviceName, body: 'Yeni mesaj (Vuno kilitli)', icon: null, noReply: true };

      const notifIcon = await resolveNotificationIcon(payload, ctx.paths.ICON_PATH);

      if (Notification.isSupported()) {
        const toast = new Notification({
          title: `${n.title} • ${n.accountName}`,
          body: payload.body,
          icon: notifIcon,
          silent: true
        });
        toast.on('click', () => {
          ctx.showMainWindow();
          ctx.sendToMain('vuno:open-notification', { accountId: n.accountId, notifId: n.notifId });
        });
        toast.show();
      }
      if (s.sound) ctx.sendToMain('vuno:play-sound');
      if (mw && !mw.isDestroyed() && !mw.isFocused()) mw.flashFrame(true);
    });

    ipcMain.on('badge', (_e, count, dataUrl) => {
      ctx.totalUnread = count;
      ctx.updateTray();
      const mw = ctx.mainWindow;
      if (!mw || mw.isDestroyed()) return;
      if (count > 0 && dataUrl) {
        try {
          mw.setOverlayIcon(nativeImage.createFromDataURL(dataUrl), `${count} okunmamış`);
        } catch (_) {}
      } else {
        try {
          mw.setOverlayIcon(null, '');
        } catch (_) {}
      }
    });

    ipcMain.on('app:quit', () => { ctx.isQuitting = true; app.quit(); });
    ipcMain.on('app:show', () => ctx.showMainWindow());

    // Pop-up olayları
    ipcMain.on('popup:resize', (_e, h) => ctx.resizePopup(h));
    ipcMain.on('popup:reply', (_e, data) => ctx.sendToMain('vuno:reply', data));
    ipcMain.on('popup:open', (_e, data) => {
      ctx.showMainWindow();
      ctx.sendToMain('vuno:open-notification', data);
    });
    ipcMain.on('popup:focus', () => { if (ctx.popupWindow) ctx.popupWindow.focus(); });
  }

  return { setupIpc };
};
