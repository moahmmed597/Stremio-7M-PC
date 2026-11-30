# Stremio 7M for Windows

The TV app's web UI in a window (Tauri 2, Rust), video through mpv, and the TV service
(`service/remote-service.js`) ported to Rust on the same port 8095.

## Build
Tools (no Visual Studio needed): `winget install Rustlang.Rustup BrechtSanders.WinLibs.POSIX.UCRT mpv-player.mpv-CI.MSVC`,
then `rustup default stable-x86_64-pc-windows-gnu`.

```
npm run build                     # dist/
node tools/build-desktop.mjs      # dist/ -> desktop/web/
cd desktop && cargo build --release
node tools/package-desktop.mjs    # out/Stremio7M-PC/ (exe + WebView2Loader.dll + mpv/)
```

## Files
- `src/main.rs` window, page zoom (laid out for 1920 wide), commands for the page.
- `src/mpv.rs` starts mpv inside the window (`--wid`), JSON IPC, events to the page ("mpv").
- `src/service.rs`, `src/mkv.rs` the TV service in Rust. Keep routes in step with remote-service.js.
- Page side: `src/js/lib/mpvvideo.js` (player backend), `src/js/lib/desktop.js` (keys, drop/paste a video).

mpv settings of the user: `%APPDATA%\Stremio7M\mpv\mpv.conf` (+ `shaders\`); log: `%APPDATA%\Stremio7M\mpv.log`.
