const fs = require('fs');
const path = require('path');
const os = require('os');
const { secureDeleteDir } = require('./crypto-engine');

function getConfigDir() {
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(base, 'KasaOS-Launcher');
}

function getConfigPath() {
  return path.join(getConfigDir(), 'launcher-config.json');
}

function loadLauncherConfig() {
  const cfgPath = getConfigPath();
  if (!fs.existsSync(cfgPath)) {
    return {
      ghostMode: false,
      recentVaults: [],
      windowBounds: { width: 1380, height: 860 }
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    return {
      ghostMode: Boolean(parsed.ghostMode),
      recentVaults: Array.isArray(parsed.recentVaults) ? parsed.recentVaults : [],
      windowBounds: parsed.windowBounds || { width: 1380, height: 860 }
    };
  } catch {
    return {
      ghostMode: false,
      recentVaults: [],
      windowBounds: { width: 1380, height: 860 }
    };
  }
}

function saveLauncherConfig(cfg) {
  const cfgPath = getConfigPath();
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
}

function setGhostMode(enabled) {
  const cfg = loadLauncherConfig();
  cfg.ghostMode = Boolean(enabled);
  if (cfg.ghostMode) {
    cfg.recentVaults = [];
  }
  saveLauncherConfig(cfg);
  return cfg;
}

function addRecentVault(vaultDir, vaultName) {
  const cfg = loadLauncherConfig();
  if (cfg.ghostMode) return [];
  const normalized = path.resolve(vaultDir);
  const filtered = cfg.recentVaults.filter((v) => path.resolve(v.path).toLowerCase() !== normalized.toLowerCase());
  filtered.unshift({
    path: normalized,
    name: vaultName || path.basename(normalized),
    lastOpened: new Date().toISOString()
  });
  cfg.recentVaults = filtered.slice(0, 10);
  saveLauncherConfig(cfg);
  return cfg.recentVaults;
}

function removeRecentVault(vaultDir) {
  const cfg = loadLauncherConfig();
  const normalized = path.resolve(vaultDir).toLowerCase();
  cfg.recentVaults = cfg.recentVaults.filter((v) => path.resolve(v.path).toLowerCase() !== normalized);
  saveLauncherConfig(cfg);
  return cfg.recentVaults;
}

function saveWindowBounds(bounds) {
  if (!bounds) return;
  const cfg = loadLauncherConfig();
  cfg.windowBounds = bounds;
  saveLauncherConfig(cfg);
}

function wipeLauncherTraces() {
  secureDeleteDir(getConfigDir());
  return { ok: true };
}

module.exports = {
  loadLauncherConfig,
  saveLauncherConfig,
  setGhostMode,
  addRecentVault,
  removeRecentVault,
  saveWindowBounds,
  wipeLauncherTraces
};
