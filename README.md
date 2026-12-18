# NLH clients

[Open in your browser](https://nlh-rs.github.io/) · [Native downloads](https://github.com/NLH-rs/NLH-rs.github.io/releases/latest) · [NLH server](https://github.com/NLH-rs/NLH)

NLH is a no-limit Hold’em client. It does not include a poker server.

## Download or play in your browser

| Device | Get NLH |
| --- | --- |
| Browser, including phones and tablets | [Open the browser client](https://nlh-rs.github.io/). No installation. |
| Windows x64 | [Download the `.exe` installer](https://github.com/NLH-rs/NLH-rs.github.io/releases/latest/download/nlh-windows-x64.exe) |
| macOS, Apple silicon or Intel | [Download the universal `.dmg`](https://github.com/NLH-rs/NLH-rs.github.io/releases/latest/download/nlh-macos-universal.dmg) |
| Ubuntu / Debian x64 | [Download the `.deb`](https://github.com/NLH-rs/NLH-rs.github.io/releases/latest/download/nlh-linux-x64.deb) |
| Android arm64 | Use the [browser client](https://nlh-rs.github.io/), or install `nlh-android-arm64.apk` if it is listed under [release assets](https://github.com/NLH-rs/NLH-rs.github.io/releases/latest). The `-unsigned.apk` is for developers. |
| iPhone / iPad | Use Safari; optionally choose **Share → Add to Home Screen**. The unsigned iOS archive in the release is not directly installable. |

Use the [release’s Assets list](https://github.com/NLH-rs/NLH-rs.github.io/releases/latest) if a direct link is unavailable. Desktop previews may not be signed or notarized. If your device blocks an installer, use the browser client instead.

## Connect to a room

Enter a room’s API hostname under **Room server**, or open a link:

```text
https://nlh-rs.github.io/?server=api.example.com
```

Replace `api.example.com` with a running NLH API. A hostname means HTTPS;
an explicit `https://` origin works too. For the browser to connect, the
API needs a valid TLS certificate and must allow `https://nlh-rs.github.io`
in `server.cors_origins`. See [server deployment](https://nlh-rs.github.io/NLH/guide/deployment#browser-client).

```text
https://nlh-rs.github.io/?server=api.example.com#/tournament/xyz?1
```

The `server` parameter selects the room. The `?1` inside the fragment is the
invitation number used when creating an account. Never share an account or
agent key in a URL.

A build with `NLH_SERVER_URL` is locked to that room: it ignores `server`
parameters and saved choices, hides **Room server**, and never puts a
`server` parameter in links.

## Develop and deploy

- [Browser builds and server hosting](web/README.md)
- [Tauri builds, platforms and signing](src-tauri/NATIVE.md)

This repository releases independently of the server. Keep `web/VERSION`,
`src-tauri/Cargo.toml` and the native Cargo lock in sync, then tag the release
commit `vX.Y.Z` on `main`. A pushed version tag builds native installers and
creates a release. Enable **GitHub Actions** as the Pages source to deploy
the standalone browser client from `main`. Optionally set the repository
variable `NLH_SERVER_URL` to lock that deployment to one room.
