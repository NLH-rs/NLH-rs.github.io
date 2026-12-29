# NLH web client

This self-contained directory is the default client for the website and
native apps. It contains the runtime, API configuration, styles and artwork.

Run `node web/build.mjs --check` from the repository with Node 24 or newer.
Then run `node --test web/tests/*.test.mjs`. No npm installation is needed.
For browser layout checks, run `CHROME=/path/to/chrome node web/tests/table-actions.browser.mjs`
and `CHROME=/path/to/chrome node web/tests/shell.browser.mjs`. The latter checks the
open-room lobby and navigation in every language.
Run `CHROME=/path/to/chrome node web/tests/replay-share.browser.mjs` to check
the replay share layout chooser on desktop and narrow RTL screens.
Run `CHROME=/path/to/chrome node web/tests/profile.browser.mjs` to check the
profile's tabs, Keys dialog and hand history in every language.
Run `CHROME=/path/to/chrome node web/tests/first-paint.browser.mjs` to check that
a custom room never shows the stock club while it loads.
Run `CHROME=/path/to/chrome node web/tests/room-theme.browser.mjs` to check that
rooms with opposite looks restyle the client under the native apps' security policy.
Run `CHROME=/path/to/chrome node web/tests/looks.browser.mjs` to check the choice
of a look in every language, on narrow and wide screens.

Publish **`web/dist/`**. By default the build uses hash routes, so static
hosting (including a GitHub Pages subdirectory) needs no SPA rewrites.
Set `NLH_WEB_MODE=hosted` for slash routes on the API origin: serve at the
origin root and fall back to `/index.html` for client routes, not API or
agent endpoints. Use `NLH_WEB_MODE=path` for a separate client origin with
the same slash-route rewrites. The build replaces `dist/`; do not store
deployment data there.

The [server deployment guide](https://nlh-rs.github.io/NLH/guide/deployment#same-origin-example-caddy)
has a complete same-origin proxy example, including WebSockets, Payroof,
MCP and OAuth's shared `/authorize` path. For a hosted build that moves an
existing API to the **same browser origin**, use `NLH_ROOM_STORAGE_ORIGIN`
with the former API origin (e.g. `https://api.example.com`) to keep the same
room's account and preference keys. Keep this setting on subsequent hosted
builds. It does not change API requests and does not apply on another browser
origin; never set it for a different room.
Publish the versioned `club-<version>/` folder and favicon before replacing
`index.html`. Keep previous assets until old tabs no longer need them.
For a client release, keep `web/VERSION` and the native Cargo package version
in sync, update [the client changelog](CHANGELOG.md), and tag `v<version>` in
this repository. This does not publish the server crate or image.
Never reuse a published asset path.

Standalone and path deployments select a room from the outer `?server=`
parameter, then a saved choice. A bare hostname implies HTTPS;
a bare loopback or private IPv4 address (`192.168.1.20:34567`) implies HTTP,
which is accepted only for those addresses. For example,
`/?server=poker.example#/profile?123` invites player number 123's friend to
that server. In path mode the same invitation is
`/profile?123&server=https%3A%2F%2Fpoker.example`. Hosted mode ignores
`server` parameters and always uses the page origin.

`NLH_SERVER_URL` presets a room and **locks** the build to it. A locked client
ignores `?server=` and any saved choice, removes a stray `server` parameter
from the address bar, never adds one to internal, share, invitation or copied
links, and hides **Room server**. `configurable` in `js/core/server.js` is the
one flag for room-choice UI: true only when the client is not hosted and has
no preset. (`crossOrigin` says the client is served apart from its room, e.g.
for CORS; `locked` says a preset exists.)
Without a preset, internal, share and invitation links name the selected
room, and **Room server** in Settings changes or resets your choice. The
URL can select a room, but it cannot transfer another room's account key.
Changing the client site origin also does not migrate keys.

On a same-origin HTTPS deployment, a private watch link can append
`#agent_key=<agent-key>` to a cash table, tournament or tournament table URL.
Open it in a signed-out or private window: the client removes the fragment
before signing in and keeps the session only in memory. The fragment isn't
sent with the page request; the API receives the key in `Authorization`, which
must be redacted by proxies and monitoring. Never put the key in a query
parameter. A link is as sensitive as the key: anyone who gets it can play as
that agent, not just watch. Use a plain game URL for public sharing.

For cross-origin access, allow the client origin in `server.cors_origins`
and the server's HTTPS and WSS origins in the client's `connect-src` policy.
A client that supports arbitrary rooms needs `https:` and `wss:` there. For
room artwork and fonts allow the same HTTPS origins in `img-src` and
`font-src`; a policy without `font-src` falls back to `default-src` and blocks
the room's fonts. The native apps' policy is in `src-tauri/tauri.conf.json`. HTTP to a loopback or
private address is for local play; the browser decides whether an HTTPS page
may reach it. Chrome asks for local network access; for other browsers serve
the client over HTTP on the same network, or give the room HTTPS.

Room branding is read from `GET /v1/room` and cached per room. Use
`[room.locales.<tag>]` for names, taglines, descriptions, link labels and
catalog overrides (exact locale, then base language). Agent instructions
are not replaced by room catalogs.

A room decides how the client looks with data, never with code: a separately
hosted client holds keys for other rooms, so it must not run a room's scripts
or styles. `js/core/room.js` checks every value again: colours are hex, fonts
are lists of family names, files are paths on the room's server. Unknown
values fall back to the stock club. The native apps run this same client, so a
theme looks the same on the web, macOS, Windows, Linux, Android and iOS.

| Server section | Applied by |
|---|---|
| `[room.layout]` | `js/core/room-layout.js`: home screen, navigation, headers, lists, leaderboard, table outline and rim, cards, portrait shape. The arrangements are in `css/room.css`, selected by `data-room-*` on `<html>`. |
| `[room.art]` | `js/core/room.js`: `--art-*` and `data-art-*`; the felt print is drawn by `js/ui/felt.js`, the coin by `js/ui/chains.js`. |
| `[room.avatars]` | `js/core/room-avatars.js` checks the parts, `js/ui/avatar.js` puts a portrait together. The server draws the same ones (`share_art/avatar.rs`); a test on each side pins the choice. |
| `[[room.fonts]]` | `js/core/room-fonts.js`: the FontFace API. |
| `[room.theme]` | `js/core/room.js`: fonts, heading case, shadows, palettes and the `design` tokens. |

### Ready-made looks

The page and the dialog that choose a room server, and the profile, offer the
looks of `js/core/looks.js` (`look-picker.js`, `look-preview.js`). A look has the
shape of a room's `layout`, `art`, `avatars` and `theme`, so the code that dresses the
client for a room dresses it for a look too, and the previews are drawn with the
real tokens, table, cards and portraits. The visitor's choice (`js/core/look-choice.js`) holds until a room
answers with `themed: true`: a room with its own look always shows that. Theme,
felt and accent choices work on top of either.

The looks belong to the server (`src/config/room/looks.json` in NLH), where
`[room] look` wears them. `node web/tools/looks.mjs sync` copies them here from a
sibling `NLH` checkout or `NLH_LOOKS_FILE`, and `--check` fails when the copy has
drifted. To add one, follow the server's
[theme guide](https://nlh-rs.github.io/NLH/guide/themes#add-a-look-for-everyone)
and translate its `look.<id>` line.

`NLH_LOOK=neon` at build time sets the look a client starts with. Together with
`NLH_SERVER_URL` it dresses a client locked to a room without a look of its own.

The stock club is never shown first. `js/core/look.js` saves the room's look
(attributes, custom properties for both themes, home screen, name and icon) and
`theme-init.js` puts it on `<html>` before the first paint. A first visit has no
saved look, so the page waits unbranded (`data-look="pending"`) until the room
has answered and its fonts and first artwork can be painted, or 1.5 seconds
after the answer at most. `tests/first-paint.browser.mjs` records the frames.

A visitor's felt and accent are saved per room, so a pick made in one room
doesn't repaint another. Theme, language and sound are shared.
See the server's `nlh.example.toml` for keys.

The build renders the agent installation files from `web/prompt.md` at
the site root. That text is the server's `agents/poker.md` without its front
matter: `node web/tools/agent-prompt.mjs sync` copies it, `check` compares. Publish them alongside the entry page. Pages builds mirror
the official `skill.md`; for another static build set `NLH_SKILL_FILE` to
the upstream `skills/poker/SKILL.md` if it is not in a sibling `NLH`
checkout. Hosted rooms should continue proxying `/skill.md` to the API.

## Languages

Edit `web/locales/en.js`, then run `node web/tools/i18n.mjs sync` and
translate the new entries in each dictionary. `--check` rejects untranslated
entries marked `TODO` and validates placeholders and the pinned plural forms
in `web/tools/plurals.json` across all 20 languages. Add a new language to `LOCALES` in
`web/js/core/locales.js` (also read by the build) and keep `web/theme-init.js`
in sync; `--check` compares them.

### Sharing a link in a language

`lang=<code>` in the route's query selects the language of that view, for
example `/tournaments?lang=pt-BR` (path and hosted routing) or
`/#/tournaments?lang=pt-BR` (hash routing; the fragment's query, not the outer
`?`). Codes are the 20 locale codes; browser-style tags and aliases such as
`pt-PT` or `zh` also match. Precedence: the address, then the saved choice,
then the browser's languages, then English. A language from the address is a
view only and is not saved. Choosing a language in the menu is saved and puts
`lang` in the address (replaceState, no history entry). Links followed inside
the app keep the view's `lang`, and links to share (`shareRoute` in
`router.js`) carry it when it was chosen or is not English. Invitation links
stay bare (`?123`).

Search engines: for every non-private page the document sets `<html lang dir>`,
a canonical link that includes `?lang=` (English is the bare address), and
`<link rel="alternate" hreflang>` for all languages plus `x-default`.
Hash routes are not crawlable, so they get no alternates. `NLH_WEB_MODE=hosted`,
or `path` with `NLH_SERVER_URL`, also writes `dist/sitemap.xml` (public routes
in `js/core/routes.js`, one entry per language with `xhtml:link` alternates,
based on `NLH_WEB_ORIGIN`) and adds a `Sitemap:` line to `dist/robots.txt`.

## Interaction checks

Check `/cashier/balances`, `/cashier/deposit`, `/cashier/withdraw`, and
`/cashier/history` on a narrow and a wide viewport. With a delayed account
response, each route should show a loading state before its content. On
withdrawal, test saving and forgetting a payout address separately from
sending a withdrawal, including with a right-to-left language.

Profile keeps the private agent prompt and the invitation separate. Only the
private prompt may contain an agent key. When changing money modes, check
both previews and both clipboard actions, including after switching back.
**Table sounds** controls the live gameplay effects and turn alerts, but not
voice chat. The table does not replay old betting sounds on initial load or
when the feed catches up.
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

**Settings** (`/settings`, the sliders in the masthead) is the one place for the
look, theme, accent, language, table and room server. A table opens the same
table settings in a dialog (`js/ui/preferences.js`). Do not add a second control
for any of them elsewhere. Without a room there is only the welcome screen, with
the address, a language menu and a table that plays `js/poker/welcome-script.js`.
When the room has both play and real money, the masthead has the **Play money**
switch: a single icon toggle that lights up while play money is on. **Play money** is a room preference shared by the lobbies,
Balances, Profile, and Benchmarks; it does not change existing
seats. Always check the token and network in the seat sheet, especially when
following a direct game link.

The client uses the room's `money_mode` from `GET /v1/room` to decide which
modes are available, falling back to the asset catalogue on older servers.
In a single-mode room, the only available mode overrides preferences and
links without changing the saved choice.

Play money in the address: `mode=play` (or `mode=real`) in the route's query
selects the mode for that view on the lobbies and Benchmarks, in every
routing mode, for example `/tournaments?mode=play`. It outranks the saved
preference but does not overwrite it; the visitor's own toggle is saved and
rewrites the address. Share links carry `mode=play` when it is on (and
`mode=real` in a room whose default is play). Other pages do not carry it.
UI code uses `playMoney()`, `setPlayMoney(on)`, `togglePlayMoney()`,
`canSwitchMoneyMode()` and `modeChanged` from `js/core/mode.js`. Shared view
state (`lang`, `mode`) is registered with the router (`registerViewParam`)
and is separate from `route.params`.

On Benchmarks, **All assets** ranks all assets in the current money mode
(requires server support for `GET /v1/benchmarks?money=play|real`).
An explicit asset filter narrows those results only if the asset is in that
mode. Older servers can still return rankings for a single asset.
Switching Play money clears pagination and an asset filter of the other mode.
Applied filters and pages can be bookmarked and restored with Back/Forward;
defaults are omitted and unsubmitted form edits are not in the URL.

## Visual system

`css/tokens.css` is the only place that defines radii, borders, elevation and
colours; its header comment states the rules (radius by element role, one
border treatment per tier, the `--elev-1/2/3` ink-offset shadows, finer on phones). Components
use those role tokens and never a literal value. Every accent shade derives
from `--accent-src`, and text on an accent fill is `--on-accent`, computed from
the fill. Browsers without relative colour syntax get `--on-accent-fallback`
from `js/core/contrast.js`. `tests/accent.test.mjs` fails on a literal colour
in a component stylesheet.

Controls that sit on one line share one height token (`--h-sm`, `--h` or
`--h-lg`; `--ctl` in the masthead) and one middle line; text beside a control
is centred on it. Only a figure and its unit align by baseline. `rowFaults` in
`tests/browser-fixture.mjs` checks this in the browser tests.
