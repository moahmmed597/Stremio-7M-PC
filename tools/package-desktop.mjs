// Windows app: puts a ready-to-run folder in out/Stremio7M-PC/ after `cargo build --release` in desktop/:
// Stremio7M.exe, WebView2Loader.dll and mpv\ (mpv.exe + vulkan-1.dll from the mpv found on this PC,
// or from --mpv <folder>). Zip the folder to share it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = path.join(root, 'desktop', 'target', 'release');
const out = path.join(root, 'out', 'Stremio7M-PC');
const arg = process.argv.indexOf('--mpv');
let mpvDir = arg > 0 ? process.argv[arg + 1] : '';
if (!mpvDir) {
  const pkgs = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  const hit = fs.existsSync(pkgs) && fs.readdirSync(pkgs).find((d) => d.startsWith('mpv-player.mpv'));
  if (hit) mpvDir = path.join(pkgs, hit);
}
if (!fs.existsSync(path.join(rel, 'stremio7m.exe'))) throw new Error('build first: cd desktop && cargo build --release');
if (!mpvDir || !fs.existsSync(path.join(mpvDir, 'mpv.exe'))) throw new Error('mpv not found: winget install mpv-player.mpv-CI.MSVC, or pass --mpv <folder>');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'mpv'), { recursive: true });
fs.copyFileSync(path.join(rel, 'stremio7m.exe'), path.join(out, 'Stremio7M.exe'));
fs.copyFileSync(path.join(rel, 'WebView2Loader.dll'), path.join(out, 'WebView2Loader.dll'));
for (const f of fs.readdirSync(mpvDir)) if (/\.(exe|dll)$/i.test(f) && !/\.com$/i.test(f)) fs.copyFileSync(path.join(mpvDir, f), path.join(out, 'mpv', f));
console.log('[desktop] ' + out);
