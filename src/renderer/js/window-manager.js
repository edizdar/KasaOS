window.KasaOS = window.KasaOS || {};

(function () {
  let zCounter = 200;
  const instances = new Map(); // winId -> { id, appId, el, title, icon, minimized, maximized, onDestroy, args }

  function getLayer() {
    return document.getElementById('windows-layer');
  }

  function renderTaskbarApps() {
    const bar = document.getElementById('taskbar-apps');
    if (!bar) return;
    const activeId = window.KasaOS.State.activeWinId;
    bar.innerHTML = '';
    for (const win of instances.values()) {
      const btn = document.createElement('button');
      btn.className = `tb-app-item${win.id === activeId && !win.minimized ? ' active' : ''}${win.minimized ? ' minimized' : ''}`;
      btn.innerHTML = `<span>${win.icon}</span><span class="tb-app-label">${window.KasaOS.escapeHtml(win.title)}</span>`;
      btn.onclick = () => {
        if (win.minimized) {
          win.minimized = false;
          win.el.classList.remove('minimized');
          focus(win.id);
        } else if (window.KasaOS.State.activeWinId === win.id) {
          minimize(win.id);
        } else {
          focus(win.id);
        }
        renderTaskbarApps();
      };
      bar.appendChild(btn);
    }
  }

  function focus(winId) {
    const win = instances.get(winId);
    if (!win) return;
    for (const w of instances.values()) {
      w.el.classList.remove('focused');
    }
    zCounter++;
    win.el.style.zIndex = String(zCounter);
    win.el.classList.add('focused');
    window.KasaOS.State.activeWinId = winId;
    renderTaskbarApps();
  }

  function minimize(winId) {
    const win = instances.get(winId);
    if (!win) return;
    win.minimized = true;
    win.el.classList.add('minimized');
    win.el.classList.remove('focused');
    if (window.KasaOS.State.activeWinId === winId) {
      window.KasaOS.State.activeWinId = null;
    }
    renderTaskbarApps();
  }

  function toggleMaximize(winId) {
    const win = instances.get(winId);
    if (!win) return;
    win.maximized = !win.maximized;
    win.el.classList.toggle('maximized', win.maximized);
  }

  function snap(winId, side) {
    const win = instances.get(winId);
    if (!win) return;
    win.maximized = false;
    win.el.classList.remove('maximized');
    const layer = getLayer();
    const w = layer.clientWidth;
    const h = layer.clientHeight;
    win.el.style.top = '0px';
    win.el.style.height = `${h}px`;
    if (side === 'left') {
      win.el.style.left = '0px';
      win.el.style.width = `${Math.floor(w / 2)}px`;
    } else {
      win.el.style.left = `${Math.floor(w / 2)}px`;
      win.el.style.width = `${Math.ceil(w / 2)}px`;
    }
  }

  function close(winId) {
    const win = instances.get(winId);
    if (!win) return;
    if (typeof win.onDestroy === 'function') {
      try { win.onDestroy(); } catch {}
    }
    win.el.remove();
    instances.delete(winId);
    if (window.KasaOS.State.activeWinId === winId) {
      const remaining = Array.from(instances.values());
      window.KasaOS.State.activeWinId = remaining.length ? remaining[remaining.length - 1].id : null;
      if (window.KasaOS.State.activeWinId) focus(window.KasaOS.State.activeWinId);
    }
    renderTaskbarApps();
  }

  function closeAll() {
    for (const id of Array.from(instances.keys())) {
      close(id);
    }
  }

  function setTitle(winId, newTitle) {
    const win = instances.get(winId);
    if (!win) return;
    win.title = newTitle;
    const span = win.el.querySelector('.win-title-text');
    if (span) span.textContent = newTitle;
    renderTaskbarApps();
  }

  function open(appId, args = {}) {
    const appDef = window.KasaOS.Apps[appId];
    if (!appDef) return null;

    if (appDef.singleton) {
      for (const w of instances.values()) {
        if (w.appId === appId) {
          w.minimized = false;
          w.el.classList.remove('minimized');
          focus(w.id);
          if (args && typeof w.onOpenArgs === 'function') {
            w.onOpenArgs(args);
          }
          renderTaskbarApps();
          return w;
        }
      }
    }

    const layer = getLayer();
    const maxW = Math.max(500, layer.clientWidth - 24);
    const maxH = Math.max(380, layer.clientHeight - 24);
    const width = Math.min(appDef.defaultSize.width, maxW);
    const height = Math.min(appDef.defaultSize.height, maxH);
    const offset = (instances.size % 7) * 28;
    const left = Math.max(12, Math.min(80 + offset, maxW - width));
    const top = Math.max(12, Math.min(28 + offset, maxH - height));

    const winId = `win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const el = document.createElement('div');
    el.className = 'kasa-window';
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.width = `${width}px`;
    el.style.height = `${height}px`;

    el.innerHTML = `
      <div class="win-titlebar">
        <div class="win-title-left">
          <span>${appDef.icon}</span>
          <span class="win-title-text">${window.KasaOS.escapeHtml(appDef.title)}</span>
        </div>
        <div class="win-controls">
          <button class="win-ctrl-btn min" title="Küçült">—</button>
          <button class="win-ctrl-btn max" title="Ekranı Kapla">▢</button>
          <button class="win-ctrl-btn close" title="Kapat">✕</button>
        </div>
      </div>
      <div class="win-body"></div>
      <div class="win-resize-se"></div>
    `;

    const winObj = {
      id: winId,
      appId,
      el,
      title: appDef.title,
      icon: appDef.icon,
      minimized: false,
      maximized: false,
      onDestroy: null,
      onOpenArgs: null,
      args,
      setTitle: (t) => setTitle(winId, t)
    };

    instances.set(winId, winObj);
    layer.appendChild(el);

    el.addEventListener('mousedown', () => focus(winId));
    el.querySelector('.win-ctrl-btn.min').onclick = (e) => { e.stopPropagation(); minimize(winId); };
    el.querySelector('.win-ctrl-btn.max').onclick = (e) => { e.stopPropagation(); toggleMaximize(winId); };
    el.querySelector('.win-ctrl-btn.close').onclick = (e) => { e.stopPropagation(); close(winId); };

    // Dragging
    const titlebar = el.querySelector('.win-titlebar');
    titlebar.addEventListener('dblclick', () => toggleMaximize(winId));
    titlebar.addEventListener('mousedown', (e) => {
      if (e.target.closest('.win-controls') || winObj.maximized) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const origLeft = el.offsetLeft;
      const origTop = el.offsetTop;

      const onMove = (me) => {
        const dx = me.clientX - startX;
        const dy = me.clientY - startY;
        el.style.left = `${Math.max(-width + 120, Math.min(layer.clientWidth - 120, origLeft + dx))}px`;
        el.style.top = `${Math.max(0, Math.min(layer.clientHeight - 40, origTop + dy))}px`;
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    // Resizing
    const resizer = el.querySelector('.win-resize-se');
    resizer.addEventListener('mousedown', (e) => {
      if (winObj.maximized) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const origW = el.offsetWidth;
      const origH = el.offsetHeight;
      const onMove = (me) => {
        el.style.width = `${Math.max(360, origW + (me.clientX - startX))}px`;
        el.style.height = `${Math.max(260, origH + (me.clientY - startY))}px`;
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    const body = el.querySelector('.win-body');
    const renderer = window.KasaOS.getAppRenderer(appId);
    if (renderer) {
      renderer(body, winObj, args);
    } else {
      body.innerHTML = `<div style="padding:20px">Uygulama yüklenemedi: ${appId}</div>`;
    }

    focus(winId);
    return winObj;
  }

  function listOpenWindows() {
    return Array.from(instances.values()).map((w) => ({
      id: w.id,
      appId: w.appId,
      title: w.title,
      icon: w.icon,
      minimized: w.minimized,
      maximized: w.maximized
    }));
  }

  window.KasaOS.WindowManager = {
    open,
    close,
    closeAll,
    focus,
    minimize,
    toggleMaximize,
    snap,
    listOpenWindows
  };
})();
