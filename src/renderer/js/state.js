window.KasaOS = window.KasaOS || {};

(function () {
  const listeners = new Map();

  const State = {
    vault: null,
    browserPartition: null,
    windows: [],
    activeWinId: null,
    winAppsCache: null,
    clipboardHistory: [],

    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },

    emit(event, payload) {
      const set = listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        try { fn(payload); } catch (e) { console.error(e); }
      }
    },

    async saveSection(section, value) {
      if (!this.vault) return;
      this.vault[section] = value;
      await window.kasaAPI.vault.updateSection(section, value);
      this.emit(`section:${section}`, value);
    }
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function getFileIcon(node) {
    if (!node) return '📄';
    if (node.type === 'folder') return '📁';
    const mime = node.mimeType || '';
    const name = (node.name || '').toLowerCase();
    if (mime.startsWith('image/')) return '🖼️';
    if (mime.startsWith('video/')) return '🎬';
    if (mime.startsWith('audio/')) return '🎵';
    if (mime === 'application/pdf' || name.endsWith('.pdf')) return '📕';
    if (name.endsWith('.md')) return '📝';
    if (name.endsWith('.json') || name.endsWith('.js') || name.endsWith('.ts') || name.endsWith('.py') || name.endsWith('.html') || name.endsWith('.css')) return '💻';
    if (name.endsWith('.csv')) return '📊';
    if (name.endsWith('.zip') || name.endsWith('.rar')) return '🗜️';
    return '📄';
  }

  function showToast(message, type = 'info', durationMs = 3400) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const icon = type === 'success' ? '✅' : type === 'error' ? '❌' : type === 'warn' ? '⚠️' : '🔐';
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<span>${icon}</span><div style="flex:1">${escapeHtml(message)}</div>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, durationMs);
  }

  function renderMarkdownSimple(md) {
    const escaped = escapeHtml(md || '');
    return escaped
      .replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
      .replace(/^### (.*)$/gm, '<h3>$1</h3>')
      .replace(/^## (.*)$/gm, '<h2>$1</h2>')
      .replace(/^# (.*)$/gm, '<h1>$1</h1>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/^- (.*)$/gm, '<li>$1</li>')
      .replace(/\n/g, '<br/>');
  }

  window.KasaOS.State = State;
  window.KasaOS.escapeHtml = escapeHtml;
  window.KasaOS.formatBytes = formatBytes;
  window.KasaOS.getFileIcon = getFileIcon;
  window.KasaOS.showToast = showToast;
  window.KasaOS.renderMarkdownSimple = renderMarkdownSimple;
})();
