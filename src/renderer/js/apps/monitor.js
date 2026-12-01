(function () {
  window.KasaOS.registerAppRenderer('monitor', (container, win) => {
    const esc = window.KasaOS.escapeHtml;
    const fmt = window.KasaOS.formatBytes;
    const cpuHistory = [];
    let timer = null;

    container.innerHTML = `
      <div class="app-root">
        <div class="app-main" style="display:flex;flex-direction:column;gap:14px">
          <div class="grid-3" id="mon-cards"></div>
          <div class="card-box">
            <div style="display:flex;justify-content:space-between;margin-bottom:8px">
              <strong>📈 Canlı CPU Kullanım Grafiği</strong>
              <span id="mon-cpu-lbl" class="badge">0%</span>
            </div>
            <canvas id="mon-chart" width="760" height="110" style="width:100%;height:110px;background:#050810;border-radius:8px"></canvas>
          </div>
          <div class="grid-2">
            <div class="card-box" id="mon-disks"></div>
            <div class="card-box" id="mon-vault"></div>
          </div>
          <div class="card-box">
            <strong style="display:block;margin-bottom:8px">🪟 Açık KasaOS Pencereleri</strong>
            <div id="mon-windows"></div>
          </div>
        </div>
      </div>
    `;

    async function tick() {
      try {
        const st = await window.kasaAPI.system.stats();
        const v = window.KasaOS.State.vault;
        const sess = await window.kasaAPI.browser.getSessionStats();

        cpuHistory.push(st.cpuPercent);
        if (cpuHistory.length > 45) cpuHistory.shift();

        container.querySelector('#mon-cpu-lbl').textContent = `${st.cpuPercent}%`;
        container.querySelector('#mon-cards').innerHTML = `
          <div class="card-box">
            <div style="color:var(--text-secondary);font-size:12px">İşlemci (${st.cpuCores} Çekirdek)</div>
            <div style="font-size:24px;font-weight:700;margin-top:4px">${st.cpuPercent}%</div>
            <div style="font-size:11px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(st.cpuModel)}</div>
          </div>
          <div class="card-box">
            <div style="color:var(--text-secondary);font-size:12px">Bellek (RAM)</div>
            <div style="font-size:24px;font-weight:700;margin-top:4px">${st.memPercent}%</div>
            <div style="font-size:11px;color:var(--text-muted)">${fmt(st.usedMem)} / ${fmt(st.totalMem)}</div>
          </div>
          <div class="card-box">
            <div style="color:var(--text-secondary);font-size:12px">Windows Oturumu</div>
            <div style="font-size:18px;font-weight:700;margin-top:4px">${esc(st.username)}@${esc(st.hostname)}</div>
            <div style="font-size:11px;color:var(--text-muted)">Çalışma süresi: ${Math.floor(st.uptimeSec / 3600)} sa ${Math.floor((st.uptimeSec % 3600) / 60)} dk</div>
          </div>`;

        // Draw sparkline
        const canvas = container.querySelector('#mon-chart');
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        cpuHistory.forEach((val, idx) => {
          const x = (idx / Math.max(1, cpuHistory.length - 1)) * (canvas.width - 10) + 5;
          const y = canvas.height - 8 - (val / 100) * (canvas.height - 16);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();

        container.querySelector('#mon-disks').innerHTML = `
          <strong style="display:block;margin-bottom:8px">💽 Windows Sürücüleri</strong>
          ${(st.disks || [])
            .map((d) => {
              const used = d.size - d.free;
              const pct = d.size ? Math.round((used / d.size) * 100) : 0;
              return `<div style="margin-bottom:8px;font-size:12px">
                <div style="display:flex;justify-content:space-between"><span>${esc(d.drive)} (${esc(d.label)})</span><span>${fmt(d.free)} boş / ${fmt(d.size)}</span></div>
                <div class="strength-bar"><div class="strength-fill" style="width:${pct}%;background:var(--info)"></div></div>
              </div>`;
            })
            .join('')}`;

        container.querySelector('#mon-vault').innerHTML = `
          <strong style="display:block;margin-bottom:8px">🔐 Kasa Kriptografi Telemetrisi</strong>
          <div style="font-size:12.5px;line-height:1.7;color:var(--text-secondary)">
            KDF: <strong style="color:var(--text-primary)">${esc((v?.kdfAlgorithm || 'argon2id').toUpperCase())}</strong><br/>
            Şifreleme: <strong style="color:var(--text-primary)">AES-256-GCM (HKDF-SHA256)</strong><br/>
            Şifreli Öğeler: <strong style="color:var(--text-primary)">${v?.fileCount || 0} dosya, ${v?.folderCount || 0} klasör</strong><br/>
            Tarayıcı Oturum Blobu: <strong style="color:var(--text-primary)">${sess?.hasSession ? fmt(sess.sessionBytes + sess.cookiesBytes) : 'Henüz kaydedilmedi'}</strong>
          </div>`;

        const wins = window.KasaOS.WindowManager.listOpenWindows();
        container.querySelector('#mon-windows').innerHTML = wins
          .map(
            (w) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid var(--border)">
            <span>${w.icon} ${esc(w.title)}</span>
            <div style="display:flex;gap:6px">
              <button class="btn btn-sm mon-focus" data-id="${w.id}">Odakla</button>
              <button class="btn btn-danger btn-sm mon-close" data-id="${w.id}">Kapat</button>
            </div>
          </div>`
          )
          .join('');
        container.querySelectorAll('.mon-focus').forEach((b) => { b.onclick = () => window.KasaOS.WindowManager.focus(b.dataset.id); });
        container.querySelectorAll('.mon-close').forEach((b) => { b.onclick = () => { window.KasaOS.WindowManager.close(b.dataset.id); tick(); }; });
      } catch {}
    }

    timer = setInterval(tick, 2000);
    win.onDestroy = () => clearInterval(timer);
    tick();
  });
})();
