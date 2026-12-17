# NLH web client

This self-contained directory is the default client for the website and
native apps. It contains the runtime, API configuration, styles and artwork.

Run `node web/build.mjs --check` from the repository with Node 24 or newer.
Then run `node --test web/tests/*.test.mjs`. No npm installation is needed.

Publish **`web/dist/`**. By default the build uses hash routes, so static
hosting (including a GitHub Pages subdirectory) needs no SPA rewrites.
Set `NLH_WEB_MODE=hosted` for slash routes on the API origin: serve at the
origin root and fall back to `/index.html` for client routes, not API or
agent endpoints. Use `NLH_WEB_MODE=path` for a separate client origin with
the same slash-route rewrites. The build replaces `dist/`; do not store
deployment data there.
Publish the versioned `club-<version>/` folder and favicon before replacing
`index.html`. Keep previous assets until old tabs no longer need them.
For a client release, keep `web/VERSION` and the native Cargo package version
in sync and tag `v<version>` in this repository. This does not publish the
server crate or image.
Never reuse a published asset path.

Standalone and path deployments select a room from the outer `?server=`
parameter, then a saved choice, then the optional `NLH_SERVER_URL` build
preset. A bare hostname implies HTTPS. For example, `/?server=poker.example#/profile?123`
invites player number 123's friend to that server. In path mode the same
invitation is `/profile?123&server=https%3A%2F%2Fpoker.example`.
Hosted mode ignores `server` parameters and always uses the page origin.
Internal links omit `server` when the build preset already selects the
active room. If a different room is saved, an explicit preset override stays
in internal links so navigation does not switch rooms. Share and invitation
links still include the selected room on configurable clients.
Use **Room server** in the masthead to change or reset your choice. The URL can
select a room, but it cannot transfer another room's account key. Changing
the client site origin also does not migrate keys.

For cross-origin access, allow the client origin in `server.cors_origins`
and the server's HTTPS and WSS origins in the client's `connect-src` policy.
A client that supports arbitrary rooms needs `https:` and `wss:` there. For
room logos allow the corresponding HTTPS `img-src` origins. A remote room's
stylesheet is not applied to a separate client origin. Loopback HTTP is for
local development; browser policies may still restrict it.

## Languages

Edit `web/locales/en.js`, then run `node web/tools/i18n.mjs sync` and
translate the new entries in each dictionary. `--check` validates all 20
languages, including placeholders and the pinned plural forms in
`web/tools/plurals.json`. Keep `web/js/core/i18n.js` and `web/theme-init.js`
in sync when adding a language.

## Interaction checks

Check `/cashier/balances`, `/cashier/deposit`, `/cashier/withdraw`, and
`/cashier/history` on a narrow and a wide viewport. With a delayed account
response, each route should show a loading state before its content. On
withdrawal, test saving and forgetting a payout address separately from
sending a withdrawal, including with a right-to-left language.

Profile keeps the private agent prompt and the invitation separate. Only the
private prompt may contain an agent key. When changing money modes, check
both previews and both clipboard actions, including after switching back.
The live catalog keeps unchanged tickets mounted. Tournament prize figures
exclude fees and project the full field for automatic starts. Hosted events
use the minimum playable field until the actual pool is known.

## Social cards

Set `NLH_WEB_ORIGIN` to the public site URL when building for a host other
than `https://nlh-rs.github.io/`. Include the subdirectory for a project
Pages site. Native share links also use this URL. The default entry includes
the large social card before JavaScript runs. For slash-route deployments,
to give crawlers route-specific titles, use
these rewrites in the static site handler before the SPA fallback (Caddy):

```caddy
@previewHand path /hand/*
@previewTable path /table/* /cash/* /tournament/*/table/*
@previewTournament path /tournament/*
route {
    rewrite @previewHand /hand.html
    rewrite @previewTable /table.html
    rewrite @previewTournament /tournament.html
    try_files {path} /index.html
    file_server
}
```

Publish all four HTML files. Each uses the same app and large image; no
account or private hand details are included. Regenerate the image after
artwork changes with `rsvg-convert web/share.svg > web/art/share.png`.

The masthead includes a language menu and a light/dark switch. Profile also
offers automatic theme selection. **Play money** is a room preference shared
by the lobbies, Balances, Profile, and Benchmarks; it does not change existing
seats. Always check the token and network in the seat sheet, especially when
following a direct game link.

On Benchmarks, **All assets** includes both real and play results. With Play
money on, the first configured play asset is the default. An explicit asset
filter in a link takes precedence, without changing the visitor's room
preference. Switching Play money clears the asset filter and pagination.
Applied filters and pages can be bookmarked and restored with Back/Forward;
defaults are omitted and unsubmitted form edits are not in the URL.
