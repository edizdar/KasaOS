(function () {
  window.KasaOS.registerAppRenderer('terminal', async (container, win) => {
    const esc = window.KasaOS.escapeHtml;
    let termTabs = [];
    let activeId = null;

    container.innerHTML = `
      <div class="app-root">
        <div class="app-toolbar">
          <button class="btn btn-sm btn-primary" id="term-new-ps">+ PowerShell</button>
          <button class="btn btn-sm" id="term-new-cmd">+ CMD</button>
          <button class="btn btn-sm" id="term-ctrlc">Ctrl+C Durdur</button>
          <button class="btn btn-sm" id="term-clear">🧹 Temizle</button>
          <span style="margin-left:auto;font-size:11.5px;color:var(--text-secondary)">İpucu: <code>kasa help</code> yazın</span>
        </div>
        <div class="browser-tabs" id="term-tabs"></div>
        <div id="term-output" class="terminal-output"></div>
        <div class="terminal-input-bar">
          <span style="color:var(--accent);font-family:var(--font-mono);font-weight:700">PS&gt;</span>
          <input type="text" id="term-input" placeholder="Windows komutu veya 'kasa help' yazıp Enter'a basın..." autofocus />
        </div>
      </div>
    `;

    const tabsEl = container.querySelector('#term-tabs');
    const outEl = container.querySelector('#term-output');
    const inpEl = container.querySelector('#term-input');

    function currentTab() {
      return termTabs.find((t) => t.id === activeId);
    }

    function appendOutput(id, text) {
      const t = termTabs.find((x) => x.id === id);
      if (!t) return;
      t.buffer += text;
      if (t.buffer.length > 150000) t.buffer = t.buffer.slice(-100000);
      if (id === activeId) {
        outEl.textContent = t.buffer;
        outEl.scrollTop = outEl.scrollHeight;
      }
    }

    function renderTabs() {
      tabsEl.innerHTML = termTabs
        .map(
          (t) => `
        <div class="browser-tab${t.id === activeId ? ' active' : ''}" data-id="${t.id}">
          <span class="browser-tab-title">${esc(t.label)}</span>
          <button class="term-close" data-id="${t.id}" style="font-size:11px">✕</button>
        </div>`
        )
        .join('');
      tabsEl.querySelectorAll('.browser-tab').forEach((el) => {
        el.onclick = (e) => {
          if (e.target.closest('.term-close')) return;
          activeId = el.dataset.id;
          outEl.textContent = currentTab()?.buffer || '';
          outEl.scrollTop = outEl.scrollHeight;
          renderTabs();
        };
      });
      tabsEl.querySelectorAll('.term-close').forEach((b) => {
        b.onclick = async (e) => {
          e.stopPropagation();
          await window.kasaAPI.terminal.kill(b.dataset.id);
          termTabs = termTabs.filter((x) => x.id !== b.dataset.id);
          if (termTabs.length === 0) await spawnShell('powershell');
          else if (activeId === b.dataset.id) {
            activeId = termTabs[termTabs.length - 1].id;
            outEl.textContent = currentTab()?.buffer || '';
          }
          renderTabs();
        };
      });
    }

    async function spawnShell(shellType) {
      const res = await window.kasaAPI.terminal.create(shellType);
      termTabs.push({
        id: res.id,
        shellType,
        label: shellType === 'cmd' ? 'CMD' : 'PowerShell',
        buffer: `[KasaOS Windows Terminali — ${shellType.toUpperCase()}]\n`,
        history: [],
        histIdx: -1
      });
      activeId = res.id;
      renderTabs();
      outEl.textContent = currentTab().buffer;
    }

    async function handleBuiltInKasa(cmd) {
      const parts = cmd.trim().split(/\s+/);
      const sub = (parts[1] || 'help').toLowerCase();
      const tab = currentTab();
      if (sub === 'help') {
        appendOutput(
          tab.id,
          `\n[KasaOS Dahili Komutları]\n` +
            `  kasa status  - Kasa şifreleme durumu\n` +
            `  kasa ls      - Kasa kök klasörlerini listele\n` +
            `  kasa audit   - Tüm .vblob dosyalarının GCM bütünlüğünü doğrula\n` +
            `  kasa lock    - Kasayı kilitle\n\n`
        );
      } else if (sub === 'status') {
        const v = window.KasaOS.State.vault;
        appendOutput(tab.id, `\nKasa: ${v.vaultName} | Dizin: ${v.vaultDir} | KDF: ${v.kdfAlgorithm} | Dosya: ${v.fileCount}\n\n`);
      } else if (sub === 'ls') {
        const dir = await window.kasaAPI.vfs.listDir('root');
        appendOutput(tab.id, '\n' + dir.items.map((i) => `${i.type === 'folder' ? '[DIR]' : '     '} ${i.name}`).join('\n') + '\n\n');
      } else if (sub === 'audit') {
        appendOutput(tab.id, '\nAES-256-GCM bütünlük denetimi çalışıyor...\n');
        const rep = await window.kasaAPI.vault.audit();
        appendOutput(tab.id, `Sonuç: ${rep.verified}/${rep.totalFiles} dosya doğrulandı. Bozuk: ${rep.corrupted.length}, Eksik: ${rep.missing.length}\n\n`);
      } else if (sub === 'lock') {
        window.KasaOS.Desktop.lockNow();
      }
    }

    inpEl.addEventListener('keydown', async (e) => {
      const tab = currentTab();
      if (!tab) return;
      if (e.key === 'Enter') {
        const line = inpEl.value;
        inpEl.value = '';
        if (line.trim()) {
          tab.history.unshift(line);
          tab.histIdx = -1;
        }
        if (line.trim().toLowerCase().startsWith('kasa ')) {
          appendOutput(tab.id, `> ${line}\n`);
          await handleBuiltInKasa(line);
        } else {
          await window.kasaAPI.terminal.write(tab.id, line + '\r\n');
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (tab.histIdx + 1 < tab.history.length) {
          tab.histIdx++;
          inpEl.value = tab.history[tab.histIdx];
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (tab.histIdx > 0) {
          tab.histIdx--;
          inpEl.value = tab.history[tab.histIdx];
        } else {
          tab.histIdx = -1;
          inpEl.value = '';
        }
      }
    });

    const unsubData = window.kasaAPI.events.on('terminal:data', ({ id, data }) => appendOutput(id, data));
    const unsubExit = window.kasaAPI.events.on('terminal:exit', ({ id, code }) => appendOutput(id, `\n[İşlem sonlandı: ${code}]\n`));

    container.querySelector('#term-new-ps').onclick = () => spawnShell('powershell');
    container.querySelector('#term-new-cmd').onclick = () => spawnShell('cmd');
    container.querySelector('#term-ctrlc').onclick = () => { if (activeId) window.kasaAPI.terminal.interrupt(activeId); };
    container.querySelector('#term-clear').onclick = () => {
      const t = currentTab();
      if (t) { t.buffer = ''; outEl.textContent = ''; }
    };

    win.onDestroy = () => {
      unsubData();
      unsubExit();
      for (const t of termTabs) window.kasaAPI.terminal.kill(t.id);
    };

    await spawnShell('powershell');
  });
})();
