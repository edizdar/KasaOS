(function () {
  // 1. Calculator
  window.KasaOS.registerAppRenderer('calculator', (container) => {
    let expr = '';
    let result = '0';
    const keys = ['C', '(', ')', '/', '7', '8', '9', '*', '4', '5', '6', '-', '1', '2', '3', '+', '0', '.', '⌫', '='];

    container.innerHTML = `
      <div class="app-root" style="padding:14px">
        <div class="card-box" style="text-align:right;padding:14px">
          <div id="calc-expr" style="font-size:13px;color:var(--text-secondary);min-height:18px;word-break:break-all"></div>
          <div id="calc-res" style="font-size:30px;font-weight:700;font-family:var(--font-mono)">0</div>
        </div>
        <div class="calc-grid" style="flex:1">
          ${keys
            .map(
              (k) => `<button class="calc-btn${k === '=' ? ' eq' : ['/', '*', '-', '+', 'C', '⌫'].includes(k) ? ' op' : ''}" data-k="${k}">${k}</button>`
            )
            .join('')}
        </div>
      </div>`;

    const exprEl = container.querySelector('#calc-expr');
    const resEl = container.querySelector('#calc-res');

    function safeEval(input) {
      if (!/^[0-9+\-*/().\s]+$/.test(input)) throw new Error('Geçersiz ifade');
      return Function('"use strict";return (' + input + ')')();
    }

    container.querySelectorAll('.calc-btn').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.k;
        if (k === 'C') {
          expr = '';
          result = '0';
        } else if (k === '⌫') {
          expr = expr.slice(0, -1);
        } else if (k === '=') {
          try {
            const val = safeEval(expr || '0');
            result = String(Number.isFinite(val) ? Number(val.toFixed(10)) : 'Hata');
            expr = result;
          } catch {
            result = 'Hata';
          }
        } else {
          expr += k;
        }
        exprEl.textContent = expr;
        resEl.textContent = result;
      };
    });
  });

  // 2. Calendar, Todos & Timer
  window.KasaOS.registerAppRenderer('calendar', (container, win) => {
    const esc = window.KasaOS.escapeHtml;
    const State = window.KasaOS.State;
    let pomoSeconds = 25 * 60;
    let pomoInterval = null;

    container.innerHTML = `
      <div class="app-root">
        <div class="app-main grid-2" style="align-items:start">
          <div class="card-box" style="display:flex;flex-direction:column;gap:10px">
            <h3>✅ Şifreli Görevler</h3>
            <div class="input-row">
              <input id="todo-inp" placeholder="Yeni görev ekle..." />
              <button class="btn btn-primary btn-sm" id="todo-add">Ekle</button>
            </div>
            <div id="todo-list" style="display:flex;flex-direction:column;gap:6px;max-height:300px;overflow-y:auto"></div>
          </div>

          <div style="display:flex;flex-direction:column;gap:12px">
            <div class="card-box" style="display:flex;flex-direction:column;gap:10px">
              <h3>📅 Etkinlikler</h3>
              <div class="input-row">
                <input type="date" id="ev-date" />
                <input id="ev-title" placeholder="Etkinlik..." />
                <button class="btn btn-primary btn-sm" id="ev-add">+</button>
              </div>
              <div id="ev-list" style="display:flex;flex-direction:column;gap:6px;max-height:150px;overflow-y:auto"></div>
            </div>

            <div class="card-box" style="text-align:center">
              <h3>⏱️ Odak Zamanlayıcı</h3>
              <div id="pomo-disp" style="font-size:34px;font-weight:700;font-family:var(--font-mono);margin:8px 0">25:00</div>
              <div style="display:flex;gap:8px;justify-content:center">
                <button class="btn btn-primary btn-sm" id="pomo-start">Başlat</button>
                <button class="btn btn-sm" id="pomo-pause">Duraklat</button>
                <button class="btn btn-sm" id="pomo-reset">Sıfırla</button>
              </div>
            </div>
          </div>
        </div>
      </div>`;

    function renderTodos() {
      const list = State.vault.todos || [];
      const box = container.querySelector('#todo-list');
      box.innerHTML = list.length
        ? list
            .map(
              (t) => `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;background:rgba(15,23,42,0.5);border-radius:8px">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;text-decoration:${t.done ? 'line-through' : 'none'};opacity:${t.done ? 0.6 : 1}">
              <input type="checkbox" class="td-chk" data-id="${t.id}" ${t.done ? 'checked' : ''} />
              <span>${esc(t.text)}</span>
            </label>
            <button class="btn btn-sm td-del" data-id="${t.id}">✕</button>
          </div>`
            )
            .join('')
        : '<div style="color:var(--text-muted);font-size:12px">Görev yok.</div>';

      box.querySelectorAll('.td-chk').forEach((c) => {
        c.onchange = async () => {
          const next = (State.vault.todos || []).map((t) => (t.id === c.dataset.id ? { ...t, done: c.checked } : t));
          await State.saveSection('todos', next);
          renderTodos();
        };
      });
      box.querySelectorAll('.td-del').forEach((b) => {
        b.onclick = async () => {
          const next = (State.vault.todos || []).filter((t) => t.id !== b.dataset.id);
          await State.saveSection('todos', next);
          renderTodos();
        };
      });
    }

    function renderEvents() {
      const list = State.vault.calendarEvents || [];
      const box = container.querySelector('#ev-list');
      box.innerHTML = list.length
        ? list
            .map(
              (ev) => `
          <div style="display:flex;justify-content:space-between;padding:6px 8px;background:rgba(15,23,42,0.5);border-radius:8px;font-size:12.5px">
            <span><strong>${esc(ev.date)}</strong> — ${esc(ev.title)}</span>
            <button class="btn btn-sm ev-del" data-id="${ev.id}">✕</button>
          </div>`
            )
            .join('')
        : '<div style="color:var(--text-muted);font-size:12px">Kayıtlı etkinlik yok.</div>';
      box.querySelectorAll('.ev-del').forEach((b) => {
        b.onclick = async () => {
          const next = (State.vault.calendarEvents || []).filter((x) => x.id !== b.dataset.id);
          await State.saveSection('calendarEvents', next);
          renderEvents();
        };
      });
    }

    container.querySelector('#todo-add').onclick = async () => {
      const inp = container.querySelector('#todo-inp');
      if (!inp.value.trim()) return;
      const next = [{ id: Date.now().toString(), text: inp.value.trim(), done: false }, ...(State.vault.todos || [])];
      inp.value = '';
      await State.saveSection('todos', next);
      renderTodos();
    };

    container.querySelector('#ev-add').onclick = async () => {
      const d = container.querySelector('#ev-date').value || new Date().toISOString().slice(0, 10);
      const t = container.querySelector('#ev-title').value.trim();
      if (!t) return;
      const next = [{ id: Date.now().toString(), date: d, title: t }, ...(State.vault.calendarEvents || [])];
      container.querySelector('#ev-title').value = '';
      await State.saveSection('calendarEvents', next);
      renderEvents();
    };

    const updatePomo = () => {
      const m = String(Math.floor(pomoSeconds / 60)).padStart(2, '0');
      const s = String(pomoSeconds % 60).padStart(2, '0');
      container.querySelector('#pomo-disp').textContent = `${m}:${s}`;
    };
    container.querySelector('#pomo-start').onclick = () => {
      if (pomoInterval) return;
      pomoInterval = setInterval(() => {
        if (pomoSeconds > 0) {
          pomoSeconds--;
          updatePomo();
        } else {
          clearInterval(pomoInterval);
          pomoInterval = null;
          window.KasaOS.showToast('Zamanlayıcı süresi doldu!', 'success');
        }
      }, 1000);
    };
    container.querySelector('#pomo-pause').onclick = () => { clearInterval(pomoInterval); pomoInterval = null; };
    container.querySelector('#pomo-reset').onclick = () => { clearInterval(pomoInterval); pomoInterval = null; pomoSeconds = 25 * 60; updatePomo(); };

    win.onDestroy = () => clearInterval(pomoInterval);
    renderTodos();
    renderEvents();
  });

  // 3. Encrypted Clipboard Manager
  window.KasaOS.registerAppRenderer('clipboard', (container, win) => {
    const esc = window.KasaOS.escapeHtml;
    const State = window.KasaOS.State;

    container.innerHTML = `
      <div class="app-root">
        <div class="app-toolbar">
          <strong>📋 Şifreli Pano Geçmişi</strong>
          <button class="btn btn-danger btn-sm" id="clip-clear-all" style="margin-left:auto">🧹 Tümünü Temizle</button>
        </div>
        <div class="app-main" id="clip-list" style="display:flex;flex-direction:column;gap:8px"></div>
      </div>`;

    function render() {
      const list = State.vault.clipboardHistory || [];
      const box = container.querySelector('#clip-list');
      box.innerHTML = list.length
        ? list
            .map(
              (c) => `
          <div class="card-box" style="display:flex;justify-content:space-between;align-items:center;gap:10px">
            <div style="overflow:hidden;flex:1">
              <div style="font-family:var(--font-mono);font-size:12px;white-space:pre-wrap;max-height:70px;overflow:hidden">${esc(c.text)}</div>
              <div style="font-size:10.5px;color:var(--text-muted);margin-top:4px">${new Date(c.time).toLocaleString('tr-TR')}</div>
            </div>
            <button class="btn btn-primary btn-sm clip-copy" data-id="${c.id}">Kopyala</button>
          </div>`
            )
            .join('')
        : '<div style="color:var(--text-secondary)">Pano geçmişi boş. Kopyaladığınız metinler şifreli olarak burada birikir.</div>';

      box.querySelectorAll('.clip-copy').forEach((b) => {
        b.onclick = () => {
          const item = list.find((x) => x.id === b.dataset.id);
          if (item) {
            window.kasaAPI.clipboard.set(item.text, 0);
            window.KasaOS.showToast('Panoya kopyalandı.', 'success');
          }
        };
      });
    }

    container.querySelector('#clip-clear-all').onclick = async () => {
      await window.kasaAPI.clipboard.clear();
      await State.saveSection('clipboardHistory', []);
      render();
    };

    const unsub = State.on('clipboard:updated', render);
    win.onDestroy = () => unsub();
    render();
  });
})();
