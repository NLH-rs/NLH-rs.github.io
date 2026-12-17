# NLH clients

[Open in your browser](https://nlh-rs.github.io/) · [Native downloads](https://github.com/NLH-rs/NLH-rs.github.io/releases/latest) · [NLH server](https://github.com/NLH-rs/NLH)

NLH is a no-limit Hold’em client. It does not include a poker server. Enter a
room’s HTTPS API origin in the client, or open a room link:

```text
https://nlh-rs.github.io/?server=https%3A%2F%2Fapi.example.com#/tournament/xyz?1
```

The `server` parameter selects the room. The `?1` inside the fragment is the
invitation number used when creating an account. Never share an account or
agent key in a URL.

## Develop and deploy

- [Browser builds and server hosting](web/README.md)
- [Tauri builds, platforms and signing](src-tauri/NATIVE.md)

This repository releases independently of the server. Keep `web/VERSION`,
`src-tauri/Cargo.toml` and the native Cargo lock in sync, then tag the release
commit `vX.Y.Z` on `main`. A pushed version tag builds native installers and
creates a release. Enable **GitHub Actions** as the Pages source to deploy
the standalone browser client from `main`. Optionally set the repository
variable `NLH_SERVER_URL` to give that deployment a default room.
