window.KasaOS = window.KasaOS || {};

(function () {
  const Apps = {
    browser: {
      id: 'browser',
      title: 'Güvenli Tarayıcı',
      icon: '🌐',
      defaultSize: { width: 1080, height: 700 },
      desktop: true,
      pinned: true,
      singleton: true
    },
    explorer: {
      id: 'explorer',
      title: 'Dosya Gezgini',
      icon: '📁',
      defaultSize: { width: 920, height: 610 },
      desktop: true,
      pinned: true
    },
    studio: {
      id: 'studio',
      title: 'Not & Kod Stüdyosu',
      icon: '📝',
      defaultSize: { width: 860, height: 600 },
      desktop: true,
      pinned: true
    },
    media: {
      id: 'media',
      title: 'Medya Oynatıcı',
      icon: '🎬',
      defaultSize: { width: 880, height: 590 },
      desktop: false,
      pinned: false
    },
    photos: {
      id: 'photos',
      title: 'Fotoğraf & Galeri',
      icon: '🖼️',
      defaultSize: { width: 880, height: 600 },
      desktop: false,
      pinned: false
    },
    docs: {
      id: 'docs',
      title: 'Belge & PDF',
      icon: '📕',
      defaultSize: { width: 860, height: 620 },
      desktop: false,
      pinned: false
    },
    terminal: {
      id: 'terminal',
      title: 'Windows Terminali',
      icon: '💻',
      defaultSize: { width: 840, height: 540 },
      desktop: false,
      pinned: false
    },
    passvault: {
      id: 'passvault',
      title: 'Şifre Kasası & 2FA',
      icon: '🔑',
      defaultSize: { width: 880, height: 580 },
      desktop: true,
      pinned: true
    },
    privacy: {
      id: 'privacy',
      title: 'Gizlilik Araçları',
      icon: '🛡️',
      defaultSize: { width: 900, height: 610 },
      desktop: true,
      pinned: true
    },
    paint: {
      id: 'paint',
      title: 'Çizim Stüdyosu',
      icon: '🎨',
      defaultSize: { width: 880, height: 610 },
      desktop: true,
      pinned: false
    },
    monitor: {
      id: 'monitor',
      title: 'Sistem & Görev Yöneticisi',
      icon: '📊',
      defaultSize: { width: 840, height: 580 },
      desktop: false,
      pinned: false
    },
    calculator: {
      id: 'calculator',
      title: 'Hesap Makinesi',
      icon: '🧮',
      defaultSize: { width: 390, height: 520 },
      desktop: false,
      pinned: false
    },
    calendar: {
      id: 'calendar',
      title: 'Takvim & Görevler',
      icon: '📅',
      defaultSize: { width: 820, height: 560 },
      desktop: false,
      pinned: false
    },
    clipboard: {
      id: 'clipboard',
      title: 'Şifreli Pano',
      icon: '📋',
      defaultSize: { width: 540, height: 500 },
      desktop: false,
      pinned: false
    },
    settings: {
      id: 'settings',
      title: 'Ayarlar & Güvenlik',
      icon: '⚙️',
      defaultSize: { width: 920, height: 630 },
      desktop: true,
      pinned: true
    }
  };

  const renderers = {};

  function registerAppRenderer(appId, fn) {
    renderers[appId] = fn;
  }

  function getAppRenderer(appId) {
    return renderers[appId];
  }

  function openEncryptedNode(node) {
    if (!node) return;
    if (node.type === 'folder') {
      window.KasaOS.WindowManager.open('explorer', { folderId: node.id });
      return;
    }
    const mime = node.mimeType || '';
    const name = (node.name || '').toLowerCase();
    if (mime.startsWith('image/')) {
      window.KasaOS.WindowManager.open('photos', { fileId: node.id });
    } else if (mime.startsWith('video/') || mime.startsWith('audio/')) {
      window.KasaOS.WindowManager.open('media', { fileId: node.id });
    } else if (mime === 'application/pdf' || name.endsWith('.pdf') || name.endsWith('.csv')) {
      window.KasaOS.WindowManager.open('docs', { fileId: node.id });
    } else if (
      mime.startsWith('text/') ||
      mime.includes('json') ||
      mime.includes('javascript') ||
      mime.includes('xml') ||
      /\.(txt|md|json|js|ts|py|html|css|ini|log|bat|ps1|yaml|yml)$/i.test(name)
    ) {
      window.KasaOS.WindowManager.open('studio', { fileId: node.id });
    } else {
      window.KasaOS.WindowManager.open('docs', { fileId: node.id });
    }
  }

  window.KasaOS.Apps = Apps;
  window.KasaOS.registerAppRenderer = registerAppRenderer;
  window.KasaOS.getAppRenderer = getAppRenderer;
  window.KasaOS.openEncryptedNode = openEncryptedNode;
})();
