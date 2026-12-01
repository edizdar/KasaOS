const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { clipboard, shell } = require('electron');

class TerminalManager {
  constructor(onData, onExit) {
    this.sessions = new Map();
    this.onData = onData;
    this.onExit = onExit;
  }

  create(shellType = 'powershell', cwd = os.homedir()) {
    const id = crypto.randomUUID();
    const isCmd = shellType === 'cmd';
    const exe = isCmd ? 'cmd.exe' : 'powershell.exe';
    const args = isCmd
      ? ['/K', 'chcp 65001 >nul']
      : [
          '-NoLogo',
          '-NoExit',
          '-Command',
          '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; [Console]::InputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8'
        ];

    const proc = spawn(exe, args, {
      cwd: cwd || os.homedir(),
      windowsHide: true,
      env: { ...process.env }
    });

    this.sessions.set(id, { id, proc, shellType });

    proc.stdout.on('data', (chunk) => {
      if (this.onData) this.onData(id, chunk.toString('utf8'), 'stdout');
    });

    proc.stderr.on('data', (chunk) => {
      if (this.onData) this.onData(id, chunk.toString('utf8'), 'stderr');
    });

    proc.on('close', (code) => {
      this.sessions.delete(id);
      if (this.onExit) this.onExit(id, code);
    });

    proc.on('error', (err) => {
      if (this.onData) this.onData(id, `\n[Terminal Hatası]: ${err.message}\n`, 'stderr');
    });

    return { id, shellType };
  }

  write(id, text) {
    const sess = this.sessions.get(id);
    if (!sess || !sess.proc || !sess.proc.stdin.writable) return false;
    sess.proc.stdin.write(text);
    return true;
  }

  interrupt(id) {
    const sess = this.sessions.get(id);
    if (!sess || !sess.proc) return false;
    try {
      sess.proc.stdin.write('\x03');
      return true;
    } catch {
      return false;
    }
  }

  kill(id) {
    const sess = this.sessions.get(id);
    if (!sess) return;
    try {
      sess.proc.kill();
    } catch {}
    this.sessions.delete(id);
  }

  closeAll() {
    for (const id of Array.from(this.sessions.keys())) {
      this.kill(id);
    }
  }
}

let cachedApps = null;
let cachedDisks = { ts: 0, disks: [] };
let lastCpuInfo = os.cpus();

function getCpuPercent() {
  const current = os.cpus();
  let idleDelta = 0;
  let totalDelta = 0;
  for (let i = 0; i < current.length; i++) {
    const c1 = lastCpuInfo[i]?.times || { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 };
    const c2 = current[i].times;
    const t1 = c1.user + c1.nice + c1.sys + c1.idle + c1.irq;
    const t2 = c2.user + c2.nice + c2.sys + c2.idle + c2.irq;
    idleDelta += Math.max(0, c2.idle - c1.idle);
    totalDelta += Math.max(0, t2 - t1);
  }
  lastCpuInfo = current;
  if (totalDelta === 0) return 0;
  return Math.round(((totalDelta - idleDelta) / totalDelta) * 100);
}

function fetchWindowsDisks() {
  return new Promise((resolve) => {
    const now = Date.now();
    if (now - cachedDisks.ts < 15000 && cachedDisks.disks.length > 0) {
      return resolve(cachedDisks.disks);
    }
    if (process.platform !== 'win32') return resolve([]);
    const cmd =
      'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID,VolumeName,Size,FreeSpace | ConvertTo-Json -Compress';
    execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err || !stdout) return resolve(cachedDisks.disks);
      try {
        const raw = JSON.parse(stdout.trim());
        const arr = Array.isArray(raw) ? raw : [raw];
        cachedDisks = {
          ts: Date.now(),
          disks: arr.map((d) => ({
            drive: d.DeviceID,
            label: d.VolumeName || 'Yerel Disk',
            size: Number(d.Size || 0),
            free: Number(d.FreeSpace || 0)
          }))
        };
      } catch {}
      resolve(cachedDisks.disks);
    });
  });
}

async function getSystemStats() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const disks = await fetchWindowsDisks();
  return {
    hostname: os.hostname(),
    username: os.userInfo().username,
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    uptimeSec: Math.floor(os.uptime()),
    cpuModel: os.cpus()[0]?.model || 'CPU',
    cpuCores: os.cpus().length,
    cpuPercent: getCpuPercent(),
    totalMem,
    freeMem,
    usedMem,
    memPercent: Math.round((usedMem / totalMem) * 100),
    disks
  };
}

function getWindowsApps(forceRefresh = false) {
  return new Promise((resolve) => {
    if (cachedApps && !forceRefresh) return resolve(cachedApps);
    if (process.platform !== 'win32') return resolve([]);

    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$shell = New-Object -ComObject WScript.Shell
$dirs = @(
  [Environment]::GetFolderPath('CommonPrograms'),
  [Environment]::GetFolderPath('Programs')
)
$items = @()
$seen = @{}
foreach ($dir in $dirs) {
  if (-not (Test-Path $dir)) { continue }
  Get-ChildItem -Path $dir -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $sc = $shell.CreateShortcut($_.FullName)
      $target = $sc.TargetPath
      $name = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
      if (-not $target) { return }
      if ($name -match '(?i)(uninstall|kaldır|readme|help|manual|website|url)') { return }
      $key = $name.ToLower() + '|' + $target.ToLower()
      if ($seen.ContainsKey($key)) { return }
      $seen[$key] = $true
      $cat = $_.Directory.Name
      if ($cat -eq 'Programs') { $cat = 'Genel' }
      $items += [PSCustomObject]@{
        name = $name
        target = $target
        args = $sc.Arguments
        cwd = $sc.WorkingDirectory
        category = $cat
        lnk = $_.FullName
      }
    } catch {}
  }
}
$items | Sort-Object name | ConvertTo-Json -Compress
`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 15000 },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) {
          return resolve(cachedApps || []);
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          cachedApps = Array.isArray(parsed) ? parsed : [parsed];
          resolve(cachedApps);
        } catch {
          resolve(cachedApps || []);
        }
      }
    );
  });
}

async function launchWindowsApp(targetPath, args = '', cwd = '') {
  if (!targetPath) throw new Error('Uygulama yolu belirtilmedi.');
  if (args && args.trim()) {
    const child = spawn(targetPath, args.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((s) => s.replace(/^"|"$/g, '')) || [], {
      cwd: cwd || path.dirname(targetPath),
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
    return { ok: true };
  }
  const errMsg = await shell.openPath(targetPath);
  if (errMsg) throw new Error(errMsg);
  return { ok: true };
}

class ClipboardWatcher {
  constructor(onNewClip) {
    this.onNewClip = onNewClip;
    this.timer = null;
    this.lastText = '';
    this.enabled = false;
  }

  start() {
    if (this.timer) return;
    this.enabled = true;
    try {
      this.lastText = clipboard.readText() || '';
    } catch {}
    this.timer = setInterval(() => {
      if (!this.enabled) return;
      try {
        const cur = clipboard.readText() || '';
        if (cur && cur !== this.lastText) {
          this.lastText = cur;
          if (this.onNewClip) this.onNewClip(cur);
        }
      } catch {}
    }, 1200);
  }

  stop() {
    this.enabled = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setText(text, autoClearSeconds = 0) {
    this.lastText = String(text || '');
    clipboard.writeText(this.lastText);
    if (autoClearSeconds > 0) {
      const target = this.lastText;
      setTimeout(() => {
        try {
          if (clipboard.readText() === target) {
            clipboard.clear();
            this.lastText = '';
          }
        } catch {}
      }, autoClearSeconds * 1000);
    }
  }

  clear() {
    this.lastText = '';
    try {
      clipboard.clear();
      clipboard.writeText('');
    } catch {}
  }
}

module.exports = {
  TerminalManager,
  getSystemStats,
  getWindowsApps,
  launchWindowsApp,
  ClipboardWatcher
};
