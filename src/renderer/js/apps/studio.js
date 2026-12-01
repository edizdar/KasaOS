(function () {
  window.KasaOS.registerAppRenderer('studio', (container, win, initArgs = {}) => {
    const esc = window.KasaOS.escapeHtml;
    let tabs = [];
    let activeTabId = null;
    let showPreview = true;

    container.innerHTML = `
      <div class="app-root">
        <div class="app-toolbar">
          <button class="btn btn-sm" id="st-new">📄 Yeni</button>
          <button class="btn btn-sm" id="st-open">📂 Kasadan Aç</button>
          <button class="btn btn-primary btn-sm" id="st-save">💾 Şifreli Kaydet (Ctrl+S)</button>
          <button class="btn btn-sm" id="st-preview-btn">👁️ Önizleme</button>
          <button class="btn btn-sm" id="st-json-fmt">{ } JSON Biçimle</button>
          <input type="text" id="st-find" placeholder="Bul..." style="width:130px" />
          <span id="st-stats" style="margin-left:auto;font-size:11.5px;color:var(--text-secondary)">0 satır · 0 karakter</span>
        </div>
        <div class="browser-tabs" id="st-tabs"></div>
        <div class="app-split" style="flex:1">
          <textarea id="st-editor" class="studio-textarea" placeholder="Şifreli notunuzu veya kodunuzu yazın..."></textarea>
          <div id="st-preview" class="markdown-preview hidden" style="width:45%;border-left:1px solid var(--border);background:rgba(15,23,42,0.55)"></div>
        </div>
      </div>
    `;

    const tabsEl = container.querySelector('#st-tabs');
    const editor = container.querySelector('#st-editor');
    const preview = container.querySelector('#st-preview');
    const statsEl = container.querySelector('#st-stats');

    function currentTab() {
      return tabs.find((t) => t.id === activeTabId);
    }

    function updateStats() {
      const val = editor.value || '';
      const lines = val ? val.split('\n').length : 0;
      statsEl.textContent = `${lines} satır · ${val.length} karakter`;
      const tab = currentTab();
      if (tab && showPreview && (tab.name.endsWith('.md') || tab.name.endsWith('.txt'))) {
        preview.classList.remove('hidden');
        preview.innerHTML = window.KasaOS.renderMarkdownSimple(val);
      } else {
        preview.classList.add('hidden');
      }
    }

    function renderTabs() {
      tabsEl.innerHTML = tabs
        .map(
          (t) => `
        <div class="browser-tab${t.id === activeTabId ? ' active' : ''}" data-tid="${t.id}">
          <span class="browser-tab-title">${t.dirty ? '● ' : ''}${esc(t.name)}</span>
          <button class="st-close" data-tid="${t.id}" style="font-size:11px">✕</button>
        </div>`
        )
        .join('');
      tabsEl.querySelectorAll('.browser-tab').forEach((el) => {
        el.onclick = (e) => {
          if (e.target.closest('.st-close')) return;
          switchTab(el.dataset.tid);
        };
      });
      tabsEl.querySelectorAll('.st-close').forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          tabs = tabs.filter((t) => t.id !== b.dataset.tid);
          if (tabs.length === 0) createBlankTab();
          else if (activeTabId === b.dataset.tid) switchTab(tabs[tabs.length - 1].id);
          else renderTabs();
        };
      });
    }

    function switchTab(id) {
      activeTabId = id;
      const tab = currentTab();
      editor.value = tab ? tab.content : '';
      win.setTitle(`Not & Kod Stüdyosu — ${tab ? tab.name : ''}`);
      renderTabs();
      updateStats();
    }

    function createBlankTab(name = 'Adsız.md', content = '', fileId = null) {
      const id = 'st-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5);
      tabs.push({ id, name, content, fileId, dirty: false });
      switchTab(id);
    }

    async function openFile(fileId) {
      const existing = tabs.find((t) => t.fileId === fileId);
      if (existing) return switchTab(existing.id);
      const node = await window.kasaAPI.vfs.getNode(fileId);
      const text = await window.kasaAPI.vfs.readText(fileId);
      createBlankTab(node.name, text, fileId);
    }

    async function saveActive() {
      const tab = currentTab();
      if (!tab) return;
      tab.content = editor.value;
      if (tab.fileId) {
        await window.kasaAPI.vfs.writeText(tab.fileId, tab.content);
      } else {
        const name = prompt('Kasada /Notlar klasörüne kaydedilecek dosya adı:', tab.name);
        if (!name || !name.trim()) return;
        const created = await window.kasaAPI.vfs.createFile('notes', name.trim(), tab.content);
        tab.fileId = created.id;
        tab.name = created.name;
      }
      tab.dirty = false;
      renderTabs();
      win.setTitle(`Not & Kod Stüdyosu — ${tab.name}`);
      window.KasaOS.showToast(`${tab.name} şifreli olarak kaydedildi.`, 'success');
      window.KasaOS.State.emit('vfs:changed');
    }

    editor.addEventListener('input', () => {
      const tab = currentTab();
      if (tab) {
        tab.content = editor.value;
        tab.dirty = true;
        renderTabs();
      }
      updateStats();
    });

    editor.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveActive();
      }
    });

    container.querySelector('#st-new').onclick = () => createBlankTab();
    container.querySelector('#st-save').onclick = saveActive;
    container.querySelector('#st-preview-btn').onclick = () => {
      showPreview = !showPreview;
      updateStats();
    };
    container.querySelector('#st-json-fmt').onclick = () => {
      try {
        editor.value = JSON.stringify(JSON.parse(editor.value), null, 2);
        updateStats();
      } catch (err) {
        window.KasaOS.showToast('Geçersiz JSON: ' + err.message, 'error');
      }
    };
    container.querySelector('#st-find').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const q = e.target.value;
        if (!q) return;
        const idx = editor.value.toLowerCase().indexOf(q.toLowerCase(), editor.selectionEnd);
        const pos = idx >= 0 ? idx : editor.value.toLowerCase().indexOf(q.toLowerCase());
        if (pos >= 0) {
          editor.focus();
          editor.setSelectionRange(pos, pos + q.length);
        }
      }
    });

    container.querySelector('#st-open').onclick = async () => {
      const all = await window.kasaAPI.vfs.search('.');
      const textFiles = all.filter((n) => n.type === 'file');
      const modal = document.createElement('div');
      modal.style.cssText = 'position:absolute;inset:48px 40px 40px;z-index:50;background:var(--bg-surface-solid);border:1px solid var(--border-strong);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:8px';
      modal.innerHTML = `
        <div style="display:flex;justify-content:space-between"><h3>Kasadan Dosya Aç</h3><button class="btn btn-sm" id="st-m-close">Kapat</button></div>
        <div style="flex:1;overflow-y:auto">${textFiles.map((f) => `<button class="sidebar-btn st-pick" data-id="${f.id}">${window.KasaOS.getFileIcon(f)} ${esc(f.name)} <small style="color:var(--text-muted)">(${esc(f.pathText)})</small></button>`).join('')}</div>
      `;
      container.querySelector('.app-root').appendChild(modal);
      modal.querySelector('#st-m-close').onclick = () => modal.remove();
      modal.querySelectorAll('.st-pick').forEach((b) => {
        b.onclick = () => { modal.remove(); openFile(b.dataset.id); };
      });
    };

    if (initArgs.fileId) {
      openFile(initArgs.fileId);
    } else {
      createBlankTab();
    }
  });
})();
