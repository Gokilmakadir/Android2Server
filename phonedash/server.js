// phonedash-server.js — Termux HomeServer Panel Backend (Non-Blocking)
// Port: 2290 | Run: pm2 start ~/phonedash-server.js --name phonedash

const http = require('http');
const https = require('https');
const { exec, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');

const PORT = process.env.PORT || 2290;
const PUBLIC_DIR = path.join(os.homedir(), 'phonedash/public');

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function execAsync(cmd, timeout = 3000) {
  return new Promise(resolve => {
    exec(cmd, { encoding: 'utf8', timeout }, (err, stdout) => {
      resolve(err ? '' : (stdout || '').trim());
    });
  });
}

function readFile(f) {
  try { return fs.readFileSync(f, 'utf8').trim(); }
  catch (e) { return ''; }
}

// ===== BACKGROUND NON-BLOCKING CACHES =====
let batCache = null;
let pm2Cache = [];
let storageCache = { total: 64, used: 0 };
let topCpuCache = null;
let pingMsCache = null;
let lastSpeedtest = null;
let speedtestRunning = false;
let deviceModelCache = null;

async function detectDeviceModel() {
  if (deviceModelCache) return deviceModelCache;
  const brand = await execAsync('getprop ro.product.brand', 1500);
  const market = await execAsync('getprop ro.product.marketname', 1500);
  const model = await execAsync('getprop ro.product.model', 1500);
  const name = market || model;
  if (brand && name) {
    const bUp = brand.toUpperCase();
    deviceModelCache = name.toUpperCase().startsWith(bUp) ? name : `${bUp} ${name}`;
  } else if (name || brand) {
    deviceModelCache = (name || brand).toUpperCase();
  } else {
    deviceModelCache = os.hostname() || 'Android Device';
  }
  return deviceModelCache;
}

function measurePingMs(host = '1.1.1.1', port = 443) {
  return new Promise(resolve => {
    const start = Date.now();
    const sock = new net.Socket();
    const timer = setTimeout(() => { sock.destroy(); resolve(null); }, 2500);
    sock.connect(port, host, () => {
      const ms = Date.now() - start;
      clearTimeout(timer);
      sock.destroy();
      resolve(ms);
    });
    sock.on('error', () => { clearTimeout(timer); resolve(null); });
  });
}

function runCloudflareSpeedtest() {
  return new Promise((resolve, reject) => {
    const dlBytes = 8000000;
    const ulBytes = 2500000;
    const pingStart = Date.now();
    https.get('https://speed.cloudflare.com/__down?bytes=0', res => {
      res.resume();
      res.on('end', () => {
        const pingMs = Date.now() - pingStart;
        const dlStart = Date.now();
        let received = 0;
        https.get(`https://speed.cloudflare.com/__down?bytes=${dlBytes}`, dlRes => {
          dlRes.on('data', chunk => { received += chunk.length; });
          dlRes.on('end', () => {
            const dlSec = Math.max(0.05, (Date.now() - dlStart) / 1000);
            const dlMbps = parseFloat(((received * 8) / (dlSec * 1e6)).toFixed(1));
            const payload = Buffer.alloc(ulBytes, 0x61);
            const ulStart = Date.now();
            const ulReq = https.request('https://speed.cloudflare.com/__up', {
              method: 'POST',
              headers: { 'Content-Length': payload.length }
            }, ulRes => {
              ulRes.resume();
              ulRes.on('end', () => {
                const ulSec = Math.max(0.05, (Date.now() - ulStart) / 1000);
                const ulMbps = parseFloat(((ulBytes * 8) / (ulSec * 1e6)).toFixed(1));
                resolve({ dlMbps, ulMbps, pingMs, ts: Date.now() });
              });
            });
            ulReq.on('error', reject);
            ulReq.write(payload);
            ulReq.end();
          });
        }).on('error', reject);
      });
    }).on('error', reject);
  });
}

async function refreshBackgroundCaches() {
  await detectDeviceModel();

  // 1. Termux battery & temp
  const batRaw = await execAsync('termux-battery-status', 3500);
  if (batRaw) {
    try { batCache = JSON.parse(batRaw); } catch (e) {}
  }

  // 2. PM2 process list
  const pm2Raw = await execAsync('pm2 jlist', 3500);
  if (pm2Raw) {
    try {
      const list = JSON.parse(pm2Raw);
      pm2Cache = list.map(p => ({
        name: p.name,
        pid: p.pid || 0,
        status: p.pm2_env?.status || 'unknown',
        cpu: p.monit?.cpu ?? 0,
        memMB: parseFloat(((p.monit?.memory || 0) / (1024 * 1024)).toFixed(1)),
        restarts: p.pm2_env?.restart_time ?? 0,
        uptimeSec: p.pm2_env?.pm_uptime ? Math.max(0, Math.floor((Date.now() - p.pm2_env.pm_uptime) / 1000)) : 0,
      }));
    } catch (e) {}
  }

  // 3. Storage
  const target = fs.existsSync(path.join(os.homedir(), 'storage/shared'))
    ? path.join(os.homedir(), 'storage/shared')
    : os.homedir();
  const df = await execAsync(`df -k "${target}"`, 2500);
  if (df) {
    const lines = df.split('\n').slice(1).join(' ').trim().split(/\s+/);
    if (lines.length >= 4) {
      const total = parseInt(lines[1], 10) / (1024 * 1024);
      const used = parseInt(lines[2], 10) / (1024 * 1024);
      if (!isNaN(total) && total > 0) {
        storageCache = { total: parseFloat(total.toFixed(1)), used: parseFloat(used.toFixed(1)) };
      }
    }
  }

  // 4. CPU via top
  const topOut = await execAsync('top -bn1 | head -n 6', 2500);
  if (topOut) {
    const m = topOut.match(/(\d+(?:\.\d+)?)%cpu.*?(\d+(?:\.\d+)?)%idle/i);
    if (m) {
      const totalCpu = parseFloat(m[1]) || 100;
      const idle = parseFloat(m[2]) || 0;
      topCpuCache = Math.max(0, Math.min(100, Math.round(((totalCpu - idle) / totalCpu) * 100)));
    }
  }
  if (topCpuCache === null && pm2Cache.length) {
    topCpuCache = Math.min(100, Math.round(pm2Cache.reduce((s, p) => s + (p.cpu || 0), 0)));
  }

  // 5. Ping Latency to Cloudflare (1.1.1.1:443)
  pingMsCache = await measurePingMs('1.1.1.1', 443);
}

refreshBackgroundCaches();
setInterval(refreshBackgroundCaches, 4000);

// ===== CPU STATS =====
let prevCpus = os.cpus();
function getCpuStats() {
  try {
    const cpus = os.cpus();
    let idleDiff = 0;
    let totalDiff = 0;
    cpus.forEach((cpu, i) => {
      const prev = prevCpus[i] || cpu;
      const prevTotal = Object.values(prev.times).reduce((a, b) => a + b, 0);
      const currTotal = Object.values(cpu.times).reduce((a, b) => a + b, 0);
      totalDiff += (currTotal - prevTotal);
      idleDiff += (cpu.times.idle - prev.times.idle);
    });
    prevCpus = cpus;

    let usage = totalDiff > 0 ? Math.round(100 * (1 - idleDiff / totalDiff)) : 0;
    if (topCpuCache !== null && (usage === 100 || usage === 0)) {
      usage = topCpuCache;
    }
    const freq = cpus[0]?.speed || 0;
    return { usage: Math.max(0, Math.min(100, usage)), freq, cores: cpus.length || 8 };
  } catch (e) {
    return { usage: topCpuCache ?? 0, freq: 0, cores: 8 };
  }
}

// ===== RAM STATS =====
function getRamStats() {
  try {
    const total = os.totalmem() / (1024 * 1024 * 1024);
    const free = os.freemem() / (1024 * 1024 * 1024);
    const used = total - free;
    return {
      total: parseFloat(total.toFixed(2)),
      used: parseFloat(used.toFixed(2)),
      avail: parseFloat(free.toFixed(2))
    };
  } catch (e) {
    return { total: 4, used: 2, avail: 2 };
  }
}

// ===== BATTERY =====
function getBattery() {
  try {
    const paths = [
      '/sys/class/power_supply/battery',
      '/sys/class/power_supply/Battery',
      '/sys/class/power_supply/BAT0',
    ];
    for (const p of paths) {
      if (fs.existsSync(p)) {
        const level = parseInt(readFile(p + '/capacity') || '0', 10);
        const statusRaw = readFile(p + '/status') || 'Unknown';
        const charging = statusRaw.toLowerCase().includes('charging');
        if (!isNaN(level) && level > 0) {
          return { level, charging, status: statusRaw };
        }
      }
    }
    if (batCache) {
      return {
        level: batCache.percentage || 0,
        charging: batCache.status === 'CHARGING' || batCache.plugged !== 'UNPLUGGED',
        status: batCache.status || 'Unknown'
      };
    }
  } catch (e) {}
  return { level: 0, charging: false, status: 'Unknown' };
}

// ===== NETWORK =====
let prevNet = null;
function getNetStats() {
  try {
    const netRaw = readFile('/proc/net/dev');
    if (netRaw) {
      const lines = netRaw.split('\n').slice(2);
      let rxTotal = 0, txTotal = 0;
      for (const line of lines) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 10) continue;
        const iface = parts[0].replace(':', '');
        if (iface === 'lo') continue;
        rxTotal += parseInt(parts[1], 10) || 0;
        txTotal += parseInt(parts[9], 10) || 0;
      }
      let dl = 0, ul = 0;
      if (prevNet) {
        const dt = Math.max(0.1, (Date.now() - prevNet.time) / 1000);
        dl = ((rxTotal - prevNet.rx) / dt) / 1024;
        ul = ((txTotal - prevNet.tx) / dt) / 1024;
      }
      prevNet = { rx: rxTotal, tx: txTotal, time: Date.now() };
      return { dl: parseFloat(Math.max(0, dl).toFixed(1)), ul: parseFloat(Math.max(0, ul).toFixed(1)) };
    }
  } catch (e) {}
  return { dl: 0, ul: 0 };
}

// ===== TEMPERATURE =====
function getTemp() {
  try {
    const paths = [
      '/sys/class/thermal/thermal_zone0/temp',
      '/sys/class/thermal/thermal_zone1/temp',
    ];
    for (const p of paths) {
      const t = readFile(p);
      if (t) {
        const temp = parseInt(t, 10);
        if (!isNaN(temp) && temp > 0) return temp > 1000 ? Math.round(temp / 1000) : temp;
      }
    }
    if (batCache && typeof batCache.temperature === 'number') {
      return parseFloat(batCache.temperature.toFixed(1));
    }
  } catch (e) {}
  return null;
}

// ===== CORE SERVICES =====
const SERVICES = [
  { name: 'Web Terminal', host: '127.0.0.1', port: 7681 },
  { name: 'FileBrowser',  host: '127.0.0.1', port: 8089 },
  { name: 'SSH Server',   host: '127.0.0.1', port: 8022 },
];

function pingService(host, port) {
  return new Promise(resolve => {
    const sock = new net.Socket();
    const timer = setTimeout(() => { sock.destroy(); resolve(false); }, 3000);
    sock.connect(port, host, () => { clearTimeout(timer); sock.destroy(); resolve(true); });
    sock.on('error', () => { clearTimeout(timer); resolve(false); });
  });
}

async function pingAll() {
  const results = await Promise.all(SERVICES.map(s => pingService(s.host, s.port)));
  return SERVICES.map((s, i) => ({ ...s, ok: results[i] }));
}

// ===== STATIC FILE SERVER =====
function serveStatic(res, filePath) {
  try {
    const ext = path.extname(filePath);
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json' };
    const content = fs.readFileSync(filePath);
    res.setHeader('Content-Type', types[ext] || 'text/plain');
    res.writeHead(200);
    res.end(content);
  } catch (e) {
    res.setHeader('Content-Type', 'text/plain');
    res.writeHead(404);
    res.end('Not found: ' + filePath);
  }
}

let termCwd = os.homedir();
let activeTermProc = null;

// ===== HTTP SERVER =====
const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = req.url.split('?')[0];

  if (url === '/api/speedtest' && req.method === 'POST') {
    if (speedtestRunning) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Speedtest sedang berjalan' }));
      return;
    }
    speedtestRunning = true;
    try {
      const result = await runCloudflareSpeedtest();
      lastSpeedtest = result;
      pingMsCache = result.pingMs;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...result }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: e.message }));
    } finally {
      speedtestRunning = false;
    }
    return;
  }

  if (url === '/api/stats') {
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(200);
    res.end(JSON.stringify({
      cpu: getCpuStats(),
      ram: getRamStats(),
      battery: getBattery(),
      net: getNetStats(),
      pingMs: pingMsCache,
      speedtest: lastSpeedtest,
      storage: storageCache,
      temp: getTemp(),
      uptime: Math.floor(os.uptime()),
      loadavg: os.loadavg().map(v => parseFloat(v.toFixed(2))),
      host: {
        hostname: os.hostname(),
        deviceModel: deviceModelCache || 'Android Device',
        arch: os.arch(),
        platform: os.platform(),
        node: process.version
      },
      ts: Date.now(),
    }));
    return;
  }

  if (url === '/api/terminal/stream') {
    const u = new URL(req.url, 'http://127.0.0.1');
    const cmd = (u.searchParams.get('cmd') || '').trim();
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    const sendEvt = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    if (!cmd) { sendEvt('done', { code: 0, cwd: termCwd }); res.end(); return; }

    if (/^cd(?:\s+(.+))?$/.test(cmd)) {
      const targetRaw = (cmd.match(/^cd(?:\s+(.+))?$/) || [])[1] || os.homedir();
      const target = targetRaw.replace(/^~(?=\/|$)/, os.homedir()).replace(/^["']|["']$/g, '');
      const resolved = path.resolve(termCwd, target);
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        termCwd = resolved;
        sendEvt('done', { code: 0, cwd: termCwd });
      } else {
        sendEvt('out', `bash: cd: ${targetRaw}: No such file or directory\n`);
        sendEvt('done', { code: 1, cwd: termCwd });
      }
      res.end();
      return;
    }

    if (activeTermProc) { try { activeTermProc.kill('SIGKILL'); } catch {} }
    const child = spawn('bash', ['-c', cmd], { cwd: termCwd, env: process.env });
    activeTermProc = child;
    child.stdout.on('data', d => sendEvt('out', d.toString()));
    child.stderr.on('data', d => sendEvt('out', d.toString()));
    child.on('close', code => {
      if (activeTermProc === child) activeTermProc = null;
      sendEvt('done', { code: code ?? 0, cwd: termCwd });
      res.end();
    });
    req.on('close', () => {
      if (activeTermProc === child) { try { child.kill('SIGKILL'); } catch {} activeTermProc = null; }
    });
    return;
  }

  if (url === '/api/terminal/kill' && req.method === 'POST') {
    if (activeTermProc) {
      try { activeTermProc.kill('SIGINT'); setTimeout(() => { try { activeTermProc?.kill('SIGKILL'); } catch {} }, 400); } catch {}
      activeTermProc = null;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url === '/api/pm2/logs') {
    const u = new URL(req.url, 'http://127.0.0.1');
    const name = (u.searchParams.get('name') || '').trim();
    const allowed = new Set(['web-term', 'file-browser', 'phonedash']);
    if (!allowed.has(name)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, logs: 'Invalid service' }));
      return;
    }
    const logs = await execAsync(`pm2 logs ${name} --lines 30 --nostream`, 4000);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, logs: logs || '(Belum ada log)' }));
    return;
  }

  if (url === '/api/pm2/action' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 4096) req.destroy(); });
    req.on('end', async () => {
      try {
        const { name, action } = JSON.parse(body || '{}');
        const allowedNames = new Set(['web-term', 'file-browser', 'all']);
        const allowedActions = new Set(['start', 'stop', 'restart']);
        if (!allowedNames.has(name) || !allowedActions.has(action)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Invalid service or action' }));
          return;
        }
        const cmd = name === 'all'
          ? (action === 'start'
              ? 'bash ~/start-all.sh'
              : 'pm2 stop web-term file-browser')
          : `pm2 ${action} ${name}`;
        const out = await execAsync(cmd, 8000);
        exec('pm2 save');
        await refreshBackgroundCaches();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, output: out }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  if (url === '/api/pm2') {
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(200);
    res.end(JSON.stringify(pm2Cache));
    return;
  }

  if (url === '/api/ping') {
    const pings = await pingAll();
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(200);
    res.end(JSON.stringify(pings));
    return;
  }

  if (url === '/' || url === '/index.html') {
    serveStatic(res, path.join(PUBLIC_DIR, 'index.html'));
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.on('error', (err) => {
  console.error('[PhoneDash Error]', err.message);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[PhoneDash] Running on http://0.0.0.0:${PORT}`);
});
