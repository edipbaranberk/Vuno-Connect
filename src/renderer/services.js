// Desteklenen servis kataloğu
// category: 'messaging' | 'social' | 'email'
// icon: simpleicons.org slug'ı (yüklenemezse baş harf / letter gösterilir)
window.VUNO_SERVICES = [
  // ---------- Mesajlaşma Platformları ----------
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    category: 'messaging',
    url: 'https://web.whatsapp.com/',
    color: '#25D366',
    gradient: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)',
    icon: 'whatsapp',
    description: 'QR kod ile telefonunu bağla'
  },
  {
    id: 'instagram',
    name: 'Instagram',
    category: 'social',
    url: 'https://www.instagram.com/direct/inbox/',
    color: '#E1306C',
    gradient: 'linear-gradient(135deg, #FEDA75 0%, #FA7E1E 25%, #D62976 50%, #962FBF 75%, #4F5BD5 100%)',
    icon: 'instagram',
    description: 'Akış, Reels ve direkt mesajlar'
  },
  {
    id: 'facebook',
    name: 'Facebook',
    category: 'social',
    url: 'https://www.facebook.com/',
    color: '#1877F2',
    gradient: 'linear-gradient(135deg, #1877F2 0%, #0C5DC7 100%)',
    icon: 'facebook',
    letter: 'f',
    description: 'Akış, Reels, Hikayeler ve Mesajlar'
  },
  {
    id: 'messenger',
    name: 'Messenger',
    category: 'messaging',
    url: 'https://www.facebook.com/messages/',
    color: '#0084FF',
    gradient: 'linear-gradient(135deg, #00B2FF 0%, #006AFF 50%, #A033FF 100%)',
    icon: 'messenger',
    description: 'Facebook mesajları'
  },
  {
    id: 'telegram',
    name: 'Telegram',
    category: 'messaging',
    url: 'https://web.telegram.org/a/',
    color: '#26A5E4',
    gradient: 'linear-gradient(135deg, #37BBFE 0%, #1E96C8 100%)',
    icon: 'telegram',
    description: 'Telefon numarası veya QR ile giriş'
  },
  {
    id: 'discord',
    name: 'Discord',
    category: 'messaging',
    url: 'https://discord.com/channels/@me',
    color: '#5865F2',
    gradient: 'linear-gradient(135deg, #7983F5 0%, #5865F2 100%)',
    icon: 'discord',
    description: 'Sunucular ve DM\'ler'
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    category: 'social',
    url: 'https://x.com/home',
    color: '#111111',
    gradient: 'linear-gradient(135deg, #2b2b2b 0%, #000000 100%)',
    icon: 'x',
    description: 'Akış ve direkt mesajlar'
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    category: 'social',
    url: 'https://www.tiktok.com/',
    color: '#010101',
    gradient: 'linear-gradient(135deg, #25F4EE 0%, #111111 50%, #FE2C55 100%)',
    icon: 'tiktok',
    letter: 'T',
    description: 'Kısa videolar ve mesajlar'
  },
  {
    id: 'youtube',
    name: 'YouTube',
    category: 'social',
    url: 'https://www.youtube.com/',
    color: '#FF0000',
    gradient: 'linear-gradient(135deg, #FF0000 0%, #CC0000 100%)',
    icon: 'youtube',
    letter: '▶',
    description: 'Videolar, Shorts ve canlı yayınlar'
  },
  {
    id: 'ytmusic',
    name: 'YouTube Music',
    category: 'social',
    url: 'https://music.youtube.com/',
    color: '#FF0000',
    gradient: 'linear-gradient(135deg, #FF2A2A 0%, #B30000 100%)',
    icon: 'youtubemusic',
    letter: '♪',
    description: 'Arka planda kesintisiz müzik'
  },
  {
    id: 'threads',
    name: 'Threads',
    category: 'social',
    url: 'https://www.threads.com/',
    color: '#111111',
    gradient: 'linear-gradient(135deg, #2a2a2a 0%, #000000 100%)',
    icon: 'threads',
    letter: '@',
    description: 'Meta metin akışı ve sohbetler'
  },
  {
    id: 'reddit',
    name: 'Reddit',
    category: 'social',
    url: 'https://www.reddit.com/',
    color: '#FF4500',
    gradient: 'linear-gradient(135deg, #FF5700 0%, #D93A00 100%)',
    icon: 'reddit',
    letter: 'r/',
    description: 'Topluluklar ve mesajlar'
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    category: 'messaging',
    url: 'https://www.linkedin.com/messaging/',
    color: '#0A66C2',
    gradient: 'linear-gradient(135deg, #2D8CE6 0%, #0A66C2 100%)',
    icon: null,
    letter: 'in',
    description: 'Profesyonel mesajlar'
  },
  {
    id: 'slack',
    name: 'Slack',
    category: 'messaging',
    url: 'https://app.slack.com/client',
    color: '#4A154B',
    gradient: 'linear-gradient(135deg, #611f69 0%, #4A154B 100%)',
    icon: null,
    letter: 'S',
    description: 'Çalışma alanları'
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    category: 'messaging',
    url: 'https://teams.microsoft.com/v2/',
    color: '#5B5FC7',
    gradient: 'linear-gradient(135deg, #7B83EB 0%, #5B5FC7 100%)',
    icon: null,
    letter: 'T',
    description: 'Sohbet ve toplantılar'
  },
  {
    id: 'gchat',
    name: 'Google Chat',
    category: 'messaging',
    url: 'https://chat.google.com/',
    color: '#00AC47',
    gradient: 'linear-gradient(135deg, #00C853 0%, #00893E 100%)',
    icon: 'googlechat',
    letter: 'C',
    description: 'Google ekip sohbetleri'
  },
  {
    id: 'gcalendar',
    name: 'Google Takvim',
    category: 'email',
    url: 'https://calendar.google.com/',
    color: '#4285F4',
    gradient: 'linear-gradient(135deg, #4285F4 0%, #1967D2 100%)',
    icon: 'googlecalendar',
    letter: '31',
    description: 'Toplantılar ve hatırlatıcılar'
  },

  // ---------- E-Posta Servisleri ----------
  {
    id: 'gmail',
    name: 'Gmail',
    category: 'email',
    url: 'https://accounts.google.com/ServiceLogin?service=mail&continue=https://mail.google.com/mail/u/0/',
    color: '#EA4335',
    gradient: 'linear-gradient(135deg, #EA4335 0%, #D93025 50%, #B31412 100%)',
    icon: 'gmail',
    letter: 'M',
    description: 'Google e-postaları'
  },
  {
    id: 'outlook',
    name: 'Outlook',
    category: 'email',
    url: 'https://outlook.live.com/mail/0/',
    color: '#0078D4',
    gradient: 'linear-gradient(135deg, #0078D4 0%, #005A9E 100%)',
    icon: 'microsoftoutlook',
    letter: 'O',
    description: 'Microsoft Outlook & Hotmail'
  },
  {
    id: 'proton',
    name: 'Proton Mail',
    category: 'email',
    url: 'https://mail.proton.me/',
    color: '#6D4AFF',
    gradient: 'linear-gradient(135deg, #6D4AFF 0%, #5122F5 100%)',
    icon: 'proton',
    letter: 'P',
    description: 'Uçtan uca şifreli güvenli e-posta'
  },
  {
    id: 'yandex',
    name: 'Yandex Mail',
    category: 'email',
    url: 'https://mail.yandex.com/',
    color: '#FC3F1D',
    gradient: 'linear-gradient(135deg, #FC3F1D 0%, #E62E05 100%)',
    icon: 'yandex',
    letter: 'Y',
    description: 'Yandex e-postaları'
  },

  // ---------- Özel Web Uygulaması ----------
  {
    id: 'custom',
    name: 'Özel Site Ekle',
    category: 'all',
    isCustom: true,
    url: '',
    color: '#6366F1',
    gradient: 'linear-gradient(135deg, #6366F1 0%, #8B5CF6 100%)',
    icon: null,
    letter: '+',
    description: 'Herhangi bir web sitesini ekle'
  }
];

window.getService = (id, acc) => {
  if (id === 'custom') {
    const customUrl = (acc && acc.customUrl) || '';
    let host = '';
    try { host = customUrl ? new URL(customUrl).hostname : ''; } catch (_) {}
    const displayName = (acc && acc.name) || host || 'Özel Site';
    return {
      id: 'custom',
      name: displayName,
      category: 'all',
      isCustom: true,
      url: customUrl,
      color: '#6366F1',
      gradient: 'linear-gradient(135deg, #6366F1 0%, #8B5CF6 100%)',
      icon: null,
      favicon: host ? `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(host)}` : null,
      letter: displayName.trim().charAt(0).toUpperCase() || 'W',
      description: host || 'Özel web uygulaması'
    };
  }
  return window.VUNO_SERVICES.find((s) => s.id === id);
};
