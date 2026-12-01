window.KasaOS = window.KasaOS || {};

(function () {
  async function enterDesktop(vaultState) {
    window.KasaOS.State.vault = vaultState;
    window.KasaOS.State.browserPartition = vaultState.browserPartition;
    window.KasaOS.State.clipboardHistory = vaultState.clipboardHistory || [];

    window.KasaOS.LockScreen.hide();
    window.KasaOS.Desktop.applyThemeAndWallpaper();
    await window.KasaOS.Desktop.renderDesktopIcons();
    await window.KasaOS.Desktop.renderWidgets();
    window.KasaOS.Desktop.startDesktopLoops();

    window.KasaOS.showToast(`"${vaultState.vaultName}" kasası açıldı (${(vaultState.kdfAlgorithm || 'argon2id').toUpperCase()}).`, 'success');
  }

  function handleLocked() {
    window.KasaOS.WindowManager.closeAll();
    window.KasaOS.Desktop.stopDesktopLoops();
    window.KasaOS.State.vault = null;
    window.KasaOS.State.browserPartition = null;
    window.KasaOS.State.clipboardHistory = [];
    window.KasaOS.LockScreen.show();
  }

  async function init() {
    window.KasaOS.Desktop.bindGlobalEvents();

    window.kasaAPI.events.on('vault:prepare-lock', () => {
      window.KasaOS.WindowManager.closeAll();
    });

    window.kasaAPI.events.on('vault:locked', () => {
      handleLocked();
    });

    window.kasaAPI.events.on('browser:open-tab', (url) => {
      if (window.KasaOS.State.vault) {
        window.KasaOS.WindowManager.open('browser', { openUrl: url });
      }
    });

    window.kasaAPI.events.on('browser:download-progress', (info) => {
      if (info.state === 'completed') {
        window.KasaOS.showToast(`İndirme şifrelenerek /İndirilenler klasörüne kaydedildi: ${info.fileName}`, 'success');
        window.KasaOS.State.emit('vfs:changed');
      }
    });

    window.kasaAPI.events.on('vfs:external-synced', (info) => {
      window.KasaOS.showToast(`${info.name} değişikliği algılandı ve tekrar şifrelendi.`, 'info');
    });

    window.kasaAPI.events.on('clipboard:new', async (clip) => {
      if (!window.KasaOS.State.vault) return;
      const list = window.KasaOS.State.vault.clipboardHistory || [];
      if (list[0]?.text === clip.text) return;
      list.unshift({ id: Date.now().toString(), text: clip.text, time: clip.time, pinned: false });
      const trimmed = list.slice(0, 40);
      await window.KasaOS.State.saveSection('clipboardHistory', trimmed);
      window.KasaOS.State.emit('clipboard:updated');
    });

    const state = await window.kasaAPI.vault.getState();
    if (state && state.unlocked) {
      await enterDesktop(state);
    } else {
      window.KasaOS.LockScreen.show();
    }
  }

  window.KasaOS.Boot = { enterDesktop, handleLocked };
  window.addEventListener('DOMContentLoaded', init);
})();
