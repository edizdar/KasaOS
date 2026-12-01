(function () {
  window.KasaOS.registerAppRenderer('docs', async (container, win, initArgs = {}) => {
    const esc = window.KasaOS.escapeHtml;
    const node = initArgs.fileId ? await window.kasaAPI.vfs.getNode(initArgs.fileId) : null;

    if (!node) {
      container.innerHTML = `<div class="app-main">Kasadan bir PDF, CSV veya belge seçin.</div>`;
      return;
    }

    win.setTitle(`Belge Görüntüleyici — ${node.name}`);
    const name = node.name.toLowerCase();
    const mime = node.mimeType || '';

    if (mime === 'application/pdf' || name.endsWith('.pdf')) {
      container.innerHTML = `<iframe src="kasa-media://file/${encodeURIComponent(node.id)}" style="width:100%;height:100%;border:none;background:#111"></iframe>`;
      return;
    }

    if (name.endsWith('.csv')) {
      const text = await window.kasaAPI.vfs.readText(node.id);
      const rows = text.split(/\r?\n/).filter(Boolean).map((r) => r.split(','));
      container.innerHTML = `
        <div class="app-main">
          <table class="data-table">
            <thead><tr>${(rows[0] || []).map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
            <tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </div>`;
      return;
    }

    // Fallback: offer hex/text preview + open with Windows app
    container.innerHTML = `
      <div class="app-main" style="display:flex;flex-direction:column;gap:12px">
        <div class="card-box">
          <h3>${window.KasaOS.getFileIcon(node)} ${esc(node.name)}</h3>
          <p style="color:var(--text-secondary);margin-top:6px">
            Boyut: ${window.KasaOS.formatBytes(node.size)} • MIME: ${esc(mime)}
          </p>
          <div style="display:flex;gap:8px;margin-top:12px">
            <button class="btn btn-primary" id="doc-winopen">🪟 Windows Uygulaması ile Aç</button>
            <button class="btn" id="doc-export">📤 Windows'a Dışa Aktar</button>
          </div>
        </div>
      </div>`;

    container.querySelector('#doc-winopen').onclick = async () => {
      try {
        const res = await window.kasaAPI.vfs.openWithWindows(node.id);
        window.KasaOS.showToast(`${res.name} açıldı.`, 'info');
      } catch (err) {
        window.KasaOS.showToast(err.message, 'error');
      }
    };
    container.querySelector('#doc-export').onclick = async () => {
      const dest = await window.kasaAPI.dialog.saveFile({ defaultPath: node.name });
      if (dest) await window.kasaAPI.vfs.exportFile(node.id, dest);
    };
  });
})();
