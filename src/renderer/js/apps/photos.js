(function () {
  window.KasaOS.registerAppRenderer('photos', async (container, win, initArgs = {}) => {
    const esc = window.KasaOS.escapeHtml;
    const images = await window.kasaAPI.vfs.getMedia('image');
    let idx = initArgs.fileId ? images.findIndex((i) => i.id === initArgs.fileId) : -1;
    let zoom = 1;
    let rotate = 0;

    container.innerHTML = `
      <div class="app-root">
        <div class="app-toolbar">
          <button class="btn btn-sm" id="ph-grid-btn">🖼️ Galeri (${images.length})</button>
          <button class="btn btn-sm" id="ph-prev">◀ Önceki</button>
          <button class="btn btn-sm" id="ph-next">Sonraki ▶</button>
          <button class="btn btn-sm" id="ph-zin">🔍+</button>
          <button class="btn btn-sm" id="ph-zout">🔍-</button>
          <button class="btn btn-sm" id="ph-rot">↻ Döndür</button>
          <button class="btn btn-primary btn-sm" id="ph-wp" style="margin-left:auto">🎨 Duvar Kağıdı Yap</button>
        </div>
        <div id="ph-body" style="flex:1;overflow:auto;padding:14px;display:flex;align-items:center;justify-content:center"></div>
      </div>
    `;

    const body = container.querySelector('#ph-body');

    function render() {
      if (images.length === 0) {
        body.innerHTML = '<div style="color:var(--text-secondary)">Kasada şifreli fotoğraf bulunamadı.</div>';
        return;
      }
      if (idx < 0) {
        body.style.alignItems = 'flex-start';
        body.innerHTML = `<div class="explorer-grid" style="width:100%;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
          ${images
            .map(
              (img, i) => `
            <div class="explorer-card ph-thumb" data-i="${i}" style="padding:8px">
              <img src="kasa-media://file/${encodeURIComponent(img.id)}" style="width:100%;height:110px;object-fit:cover;border-radius:8px" />
              <div style="font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100%">${esc(img.name)}</div>
            </div>`
            )
            .join('')}
        </div>`;
        body.querySelectorAll('.ph-thumb').forEach((el) => {
          el.onclick = () => { idx = Number(el.dataset.i); zoom = 1; rotate = 0; render(); };
        });
        win.setTitle('Fotoğraf & Galeri');
      } else {
        const cur = images[idx];
        win.setTitle(`Fotoğraf — ${cur.name}`);
        body.style.alignItems = 'center';
        body.innerHTML = `<img src="kasa-media://file/${encodeURIComponent(cur.id)}" style="max-width:95%;max-height:95%;object-fit:contain;border-radius:8px;transform:scale(${zoom}) rotate(${rotate}deg);transition:transform 0.15s" />`;
      }
    }

    container.querySelector('#ph-grid-btn').onclick = () => { idx = -1; render(); };
    container.querySelector('#ph-prev').onclick = () => { if (images.length) { idx = (idx <= 0 ? images.length - 1 : idx - 1); zoom = 1; rotate = 0; render(); } };
    container.querySelector('#ph-next').onclick = () => { if (images.length) { idx = (idx + 1) % images.length; zoom = 1; rotate = 0; render(); } };
    container.querySelector('#ph-zin').onclick = () => { zoom = Math.min(4, zoom + 0.25); render(); };
    container.querySelector('#ph-zout').onclick = () => { zoom = Math.max(0.25, zoom - 0.25); render(); };
    container.querySelector('#ph-rot').onclick = () => { rotate = (rotate + 90) % 360; render(); };
    container.querySelector('#ph-wp').onclick = async () => {
      if (idx < 0 || !images[idx]) return window.KasaOS.showToast('Önce bir fotoğraf seçin.', 'warn');
      const s = { ...(window.KasaOS.State.vault.settings || {}), customWallpaperFileId: images[idx].id };
      await window.KasaOS.State.saveSection('settings', s);
      window.KasaOS.Desktop.applyThemeAndWallpaper();
      window.KasaOS.showToast('Şifreli fotoğraf duvar kağıdı olarak ayarlandı!', 'success');
    };

    render();
  });
})();
