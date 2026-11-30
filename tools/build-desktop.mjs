// Windows app (desktop/, Tauri + mpv): copies the web build (dist/, from `npm run build`) into
// desktop/web/, with a start page that loads this build's app.js directly (no GitHub loader:
// the PC app runs the code it was built with; the TV keeps its self-updating loader).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const web = path.join(root, 'desktop', 'web');

if (!fs.existsSync(path.join(dist, 'app.js'))) {
  console.error('dist/app.js missing: run `npm run build` first');
  process.exit(1);
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name);
    const b = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(a, b);
    else fs.copyFileSync(a, b);
  }
}

fs.rmSync(web, { recursive: true, force: true });
copyDir(dist, web);
for (const f of ['loader.js', 'remote-service.js']) fs.rmSync(path.join(web, f), { force: true });

const index = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=1920, height=1080">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; media-src * blob: data:; connect-src * ipc: http://ipc.localhost; font-src 'self'; object-src 'none'; worker-src blob:; child-src blob:; frame-src https://www.youtube-nocookie.com https://www.youtube.com">
  <meta name="referrer" content="origin">
  <title>Stremio 7M</title>
  <link rel="stylesheet" href="app.css">
</head>
<body>
  <div id="app">
    <div id="boot" class="boot">
      <div class="boot-logo">Stremio&nbsp;<b>7M</b></div>
      <div class="spinner"></div>
    </div>
  </div>
  <div id="toast" class="toast"></div>
  <script src="desktop-boot.js"></script>
  <script src="app.js"></script>
</body>
</html>
`;
fs.writeFileSync(path.join(web, 'index.html'), index);
// Marks the page as the PC app before app.js runs (platform.js isDesktop()).
fs.writeFileSync(path.join(web, 'desktop-boot.js'), "window.__KAI_BASE__ = '';\nwindow.Stremio7MDesktop = { version: 1 };\n");
console.log('[desktop] desktop/web ready');
