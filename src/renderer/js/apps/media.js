(function () {
  window.KasaOS.registerAppRenderer('media', async (container, win, initArgs = {}) => {
    const esc = window.KasaOS.escapeHtml;
    const mediaList = await window.kasaAPI.vfs.getMedia('media');
    let current = mediaList.find((m) => m.id === initArgs.fileId) || mediaList[0] || null;

    container.innerHTML = `
      <div class="app-root">
        <div class="app-split" style="flex:1">
          <aside class="app-sidebar" style="width:240px">
            <div style="font-weight:600;margin-bottom:8px">🎬 Şifreli Medya Listesi</div>
            <div id="med-playlist" style="display:flex;flex-direction:column;gap:4px"></div>
          </aside>
          <div style="flex:1;display:flex;flex-direction:column;background:#04070e;padding:14px;gap:10px">
            <div id="med-stage" style="flex:1;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:12px;background:#000"></div>
            <div class="app-toolbar" style="border-radius:10px;border:1px solid var(--border)">
              <span id="med-now" style="font-weight:600;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">-</span>
              <button class="btn btn-sm" id="med-rw">⏪ -10s</button>
              <button class="btn btn-sm" id="med-ff">⏩ +10s</button>
              <select id="med-speed" style="padding:4px 8px">
                <option value="0.75">0.75x</option>
                <option value="1" selected>1.0x</option>
                <option value="1.25">1.25x</option>
                <option value="1.5">1.5x</option>
                <option value="2">2.0x</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    `;

    const playlistEl = container.querySelector('#med-playlist');
    const stageEl = container.querySelector('#med-stage');
    const nowEl = container.querySelector('#med-now');
    let activePlayer = null;

    function playNode(node) {
      current = node;
      renderPlaylist();
      if (!node) {
        stageEl.innerHTML = `<div style="color:var(--text-secondary)">Kasada henüz video veya ses dosyası yok.</div>`;
        nowEl.textContent = '-';
        return;
      }
      win.setTitle(`Medya Oynatıcı — ${node.name}`);
      nowEl.textContent = `${node.name} (${window.KasaOS.formatBytes(node.size)}) • Şifreli Akış`;
      const src = `kasa-media://file/${encodeURIComponent(node.id)}`;
      const isAudio = (node.mimeType || '').startsWith('audio/');
      if (isAudio) {
        stageEl.innerHTML = `
          <div style="text-align:center;width:80%">
            <div style="font-size:64px;margin-bottom:14px">🎵</div>
            <div style="margin-bottom:14px;font-weight:600">${esc(node.name)}</div>
            <audio id="med-el" controls autoplay style="width:100%" src="${src}"></audio>
          </div>`;
      } else {
        stageEl.innerHTML = `<video id="med-el" controls autoplay style="width:100%;height:100%;max-height:100%" src="${src}"></video>`;
      }
      activePlayer = stageEl.querySelector('#med-el');
      if (activePlayer) {
        activePlayer.playbackRate = Number(container.querySelector('#med-speed').value || 1);
      }
    }

    function renderPlaylist() {
      playlistEl.innerHTML = mediaList.length
        ? mediaList
            .map(
              (m) => `
          <button class="sidebar-btn${current?.id === m.id ? ' active' : ''}" data-id="${m.id}">
            <span>${(m.mimeType || '').startsWith('audio/') ? '🎵' : '🎬'}</span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.name)}</span>
          </button>`
            )
            .join('')
        : '<div style="font-size:12px;color:var(--text-muted)">Medya yok</div>';
      playlistEl.querySelectorAll('.sidebar-btn').forEach((b) => {
        b.onclick = () => playNode(mediaList.find((x) => x.id === b.dataset.id));
      });
    }

    container.querySelector('#med-rw').onclick = () => { if (activePlayer) activePlayer.currentTime = Math.max(0, activePlayer.currentTime - 10); };
    container.querySelector('#med-ff').onclick = () => { if (activePlayer) activePlayer.currentTime += 10; };
    container.querySelector('#med-speed').onchange = (e) => { if (activePlayer) activePlayer.playbackRate = Number(e.target.value); };

    win.onDestroy = () => {
      if (activePlayer) {
        activePlayer.pause();
        activePlayer.removeAttribute('src');
      }
    };

    playNode(current);
  });
})();
