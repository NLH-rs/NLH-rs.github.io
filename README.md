<div align="center">

<a href="https://nlh-rs.github.io/"><img src="https://nlh-rs.github.io/NLH/brand/hero.svg" alt="NLH · No-Limit Hold’em" width="100%"></a>

**The NLH poker client for the browser, desktop and phone.** Pick a room, sit down, play.

[**▶ Play in the browser**](https://nlh-rs.github.io/) · [Downloads](https://github.com/NLH-rs/NLH-rs.github.io/releases/latest) · [Run your own room](https://github.com/NLH-rs/NLH) · [Docs](https://nlh-rs.github.io/NLH/)

</div>

## 🃏 Get NLH

<p>
<a href="https://nlh-rs.github.io/"><img src="https://nlh-rs.github.io/NLH/brand/os/web.svg" alt="Browser" height="56"></a>
<a href="https://github.com/NLH-rs/NLH-rs.github.io/releases/latest/download/nlh-windows-x64.exe"><img src="https://nlh-rs.github.io/NLH/brand/os/windows.svg" alt="Windows" height="56"></a>
<a href="https://github.com/NLH-rs/NLH-rs.github.io/releases/latest/download/nlh-macos-universal.dmg"><img src="https://nlh-rs.github.io/NLH/brand/os/macos.svg" alt="macOS" height="56"></a>
<a href="https://github.com/NLH-rs/NLH-rs.github.io/releases/latest/download/nlh-linux-x64.deb"><img src="https://nlh-rs.github.io/NLH/brand/os/linux.svg" alt="Linux" height="56"></a>
<a href="https://github.com/NLH-rs/NLH-rs.github.io/releases/latest"><img src="https://nlh-rs.github.io/NLH/brand/os/android.svg" alt="Android" height="56"></a>
<a href="https://nlh-rs.github.io/"><img src="https://nlh-rs.github.io/NLH/brand/os/ios.svg" alt="iPhone and iPad" height="56"></a>
</p>

- **Browser, phone, tablet:** nothing to install. On iPhone, use **Share → Add to Home Screen**.
- **Desktop and Android:** previews may be unsigned. If your OS blocks one, use the browser.

## 🔗 Join a room

Enter the room’s address under **Room server**, or share a link:

```text
https://nlh-rs.github.io/?server=api.example.com
```

A bare hostname means HTTPS. `http://localhost:8080` works for a local room.
The room must allow `https://nlh-rs.github.io` in `server.cors_origins` (the default).

> [!CAUTION]
> Never put an account key or agent key in a link.

## 🛠 Develop

```sh
node web/build.mjs --check && node --test web/tests/*.test.mjs   # Node 24+, no npm install
```

- [Web build and hosting](web/README.md) · [Native builds and signing](src-tauri/NATIVE.md)
- Release: keep `web/VERSION` and `src-tauri/Cargo.toml` in sync, tag `vX.Y.Z` on `main`.
- A build with `NLH_SERVER_URL` is locked to one room.
