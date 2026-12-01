(function () {
  window.KasaOS.registerAppRenderer('paint', (container) => {
    let tool = 'brush';
    let color = '#10b981';
    let size = 4;
    let drawing = false;
    let startX = 0;
    let startY = 0;
    let snapshot = null;
    const history = [];

    container.innerHTML = `
      <div class="app-root">
        <div class="app-toolbar">
          <button class="btn btn-sm p-tool active" data-t="brush">🖌️ Fırça</button>
          <button class="btn btn-sm p-tool" data-t="eraser">🧽 Silgi</button>
          <button class="btn btn-sm p-tool" data-t="line">📏 Çizgi</button>
          <button class="btn btn-sm p-tool" data-t="rect">▭ Dikdörtgen</button>
          <button class="btn btn-sm p-tool" data-t="circle">◯ Daire</button>
          <input type="color" id="p-color" value="#10b981" style="width:36px;height:30px;padding:2px" />
          <input type="range" id="p-size" min="1" max="32" value="4" style="width:90px;padding:0" />
          <button class="btn btn-sm" id="p-undo">↩️ Geri Al</button>
          <button class="btn btn-sm" id="p-clear">🧹 Temizle</button>
          <button class="btn btn-primary btn-sm" id="p-save" style="margin-left:auto">💾 Kasaya PNG Kaydet</button>
        </div>
        <div style="flex:1;overflow:auto;display:flex;align-items:center;justify-content:center;background:#050810;padding:12px">
          <canvas id="p-canvas" width="900" height="560" style="background:#0f172a;border:1px solid var(--border-strong);border-radius:8px;cursor:crosshair"></canvas>
        </div>
      </div>
    `;

    const canvas = container.querySelector('#p-canvas');
    const ctx = canvas.getContext('2d');

    function pushHistory() {
      history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (history.length > 25) history.shift();
    }

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    pushHistory();

    container.querySelectorAll('.p-tool').forEach((b) => {
      b.onclick = () => {
        tool = b.dataset.t;
        container.querySelectorAll('.p-tool').forEach((x) => { x.style.borderColor = ''; x.style.background = ''; });
        b.style.borderColor = 'var(--accent)';
        b.style.background = 'var(--accent-soft)';
      };
    });

    container.querySelector('#p-color').oninput = (e) => { color = e.target.value; };
    container.querySelector('#p-size').oninput = (e) => { size = Number(e.target.value); };

    function getPos(e) {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) * (canvas.width / r.width),
        y: (e.clientY - r.top) * (canvas.height / r.height)
      };
    }

    canvas.addEventListener('mousedown', (e) => {
      drawing = true;
      const p = getPos(e);
      startX = p.x;
      startY = p.y;
      snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
    });

    canvas.addEventListener('mousemove', (e) => {
      if (!drawing) return;
      const p = getPos(e);
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.strokeStyle = tool === 'eraser' ? '#0f172a' : color;

      if (tool === 'brush' || tool === 'eraser') {
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else {
        ctx.putImageData(snapshot, 0, 0);
        ctx.beginPath();
        if (tool === 'line') {
          ctx.moveTo(startX, startY);
          ctx.lineTo(p.x, p.y);
        } else if (tool === 'rect') {
          ctx.rect(startX, startY, p.x - startX, p.y - startY);
        } else if (tool === 'circle') {
          const rad = Math.hypot(p.x - startX, p.y - startY);
          ctx.arc(startX, startY, rad, 0, Math.PI * 2);
        }
        ctx.stroke();
      }
    });

    const stopDraw = () => {
      if (!drawing) return;
      drawing = false;
      pushHistory();
    };
    canvas.addEventListener('mouseup', stopDraw);
    canvas.addEventListener('mouseleave', stopDraw);

    container.querySelector('#p-undo').onclick = () => {
      if (history.length > 1) {
        history.pop();
        ctx.putImageData(history[history.length - 1], 0, 0);
      }
    };

    container.querySelector('#p-clear').onclick = () => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      pushHistory();
    };

    container.querySelector('#p-save').onclick = async () => {
      const name = prompt('Resimler klasörüne kaydedilecek dosya adı:', `Cizim-${Date.now()}.png`);
      if (!name) return;
      const dataUrl = canvas.toDataURL('image/png');
      await window.kasaAPI.vfs.createFileBase64('pictures', name.endsWith('.png') ? name : name + '.png', dataUrl, 'image/png');
      window.KasaOS.showToast('Çizim şifrelenerek /Resimler klasörüne kaydedildi!', 'success');
      window.KasaOS.State.emit('vfs:changed');
    };
  });
})();
