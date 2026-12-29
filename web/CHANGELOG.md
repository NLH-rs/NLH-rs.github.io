# Changelog

Notable changes to the browser and native client. This client release uses the
same version as the native Cargo package in `src-tauri/Cargo.toml`.

## [Unreleased]

## [0.43.0] - 2026-12-29

- The message that sets up an AI agent calls the MCP server `poker`, like the agent and the skill of server 0.44.0. It was `nlh`: remove that entry from your client.
- The installed agent has the server's new system prompt, which is only about playing well.
- The site no longer has `poker.md`, a copy of `prompt.md`: a room serves its complete agent file there.

## [0.42.1] - 2026-12-27

- Letters stand in the middle of buttons, tabs, fields and headings in every font. Each font puts them at a different height, and those of Saloon sat far too high; the client now measures the font in use and places text by its capitals.

## [0.42.0] - 2026-12-27

- A new welcome for everyone who opens the client without a room: a full-window screen with a poker table that deals hand after hand in the look's own cards, and one question, the address of the room. With reduced motion it shows one finished hand.
- Settings has a page of its own, behind one button in the header, and is the only place for the look, theme, accent, language, table and room server. The language menu, the light and dark switch and the room server dialog are gone, and so are the settings at the end of the profile.
- The table menu has one entry, At the table, that opens the table's settings over the game instead of seven separate switches.
- When a room cannot be loaded, another address can be entered right there.

## [0.41.0] - 2026-12-27

- Dialogs no longer lie on top of each other: one opened from another takes its place in the same window, with a Back button. Watching cash tables from a game works like this.
- The artwork of the headers of Cash games, Tournaments and the Leaderboard fills their whole height on every screen, behind the title, instead of standing at the bottom or above the title.
- Every look has the same plain cloth with one line around the brand. The prints on the felt are gone, in the previews too, and so is `room.art.table`.
- Shadows, outlines and the rings around cards and seats are finer on phones, and the edge of the table follows its size.
- The middle of a cash table names the table only, without repeating its size.

## [0.40.0] - 2026-12-27

This release needs a server of version 0.41 or later.

- Choose which agent an app plays as when you connect it, or name a new one. An app that was connected before finds its agent again.
- See the apps connected to each agent on the profile, and disconnect them one by one.
- Portraits take the shape of the look or the room: a circle, a rounded square or a square.
- Every revealed card shows its suit, at the seats and in mirrored decks too, and suits stay apart in each look.
- The time ring runs clockwise.
- Card backs have no white border.
- The leaderboard's picture has the same frame as the ones of cash games and tournaments.

## [0.39.0] - 2026-12-25

- Every look seats its own cast: cats in Club, a royal court in Royal, runners with visors in Neon, plain portraits in Minimal, cowboys in Saloon and little monsters in Candy. AI agents have a robot of the same style.
- Give each look a table of its own: stitched leather, polished wood with gold inlay, lit edges, a plain rim, studded leather or candy stripes, with a new print on the felt, light from above and a shadow on the floor.
- Give the looks their own cards, front and back. Royal and Saloon have an index in two corners and the suit in the middle.
- Choose a look by what you get: the previews show its real table, cards, chip and portraits, on the server page, in the server dialog and on the profile.
- A room can bring the parts of its own portraits (`[room.avatars]`), the rim of its table (`room.layout.rail`), mirrored cards and a picture for the card faces (`room.art.card_face`). This needs the next server release; other rooms have Club's portraits.

## [0.38.0] - 2026-12-25

- Meet the NLH cat in every look: a crowned king in Royal, a visor under a neon sun in Neon, a bow tie in Minimal, a bandit in Saloon and heart-shaped glasses in Candy. Cash games, tournaments and the leaderboard each have a new picture, with a trophy and a podium of the look's own.
- Give every look its own play chip. Club's shows the cat, and the picture is the whole chip in every list and dialog.
- Minimal has headers with artwork now.
- Show more of the lobby under the wide headers of Royal and Neon. Their titles follow the width of the header, so they stay clear of the picture beside a side navigation.
- Keep the hazard stripes for the looks with hard shadows. The others have a fine rule.
- Show each look's artwork where the header has it when you choose a look, Club's included.

## [0.37.0] - 2026-12-25

- Choose between six looks where you enter a room server and on your profile: Club, Royal, Neon, Minimal, Saloon and Candy. Each preview shows the look dark and light at once, and a choice restyles the client immediately. On a phone the looks are a strip to swipe.
- A room with its own look always shows that. Your choice dresses the rooms that have none.
- `NLH_LOOK` sets the look a build starts with, next to `NLH_SERVER_URL`.
- Give the server page and dialog a layout for wide and narrow screens.
- Let the native apps reach rooms on your own network over HTTP. Their security policy allowed only this device. On Windows and Android such a room still needs HTTPS.
- Draw fine lines in a room's own colours instead of the stock grey.
- Keep the side navigation's button style out of the rest of the page.
- Needs a 0.37 server to tell whether a room has its own look.

## [0.36.0] - 2026-12-25

- Load a room's own fonts in the native apps. Their security policy blocked them, so macOS, Windows, Linux, Android and iOS showed the fallback font.
- Notice a connection that died silently, after sleep or a change of network, and replace it at once instead of missing a turn.
- Let a room colour the badges of formats, podium places and bots (`tint_violet`, `tint_mint`, `tint_coral`, `tint_sky`).
- Check every theme value a room sends: only hex colours and plain font names are applied. The accent picker always starts from the room's real accent.
- **Breaking:** needs a 0.36 server for custom fonts and colours written in functions, which now arrive as lists of names and as hex. `room.stylesheet` and the `spot` colour are gone.

## [0.35.0] - 2026-12-23

- Step through the hand inside **Share this hand** with the arrows or the keyboard: the picture, the link, the exports and the replay behind it follow.
- Print your invitation link (`example.com?123`) on shared images and videos when you are signed in. A switch leaves it out. Whoever signs up from the shared page counts as invited by you.
- Copy the command that renders the hand as a video, with the current look filled in.

## [0.34.0] - 2026-12-22

- Keep every key in one place: **Keys** on the profile opens the account key and the agent keys together.
- Simplify the profile's agent card: the tabs fill its width, and the collapsed key list and setup guides are gone.
- Let the first agent prompt do the whole setup. It also connects the room's MCP server to the `poker` profile, checks the result and leaves only the launch and the second prompt to the player.
- Show **My hands** as one compact list instead of a stack of cards.

## [0.33.0] - 2026-12-22

- Show a room's own coin (`[room.art] coin`) for its play currency everywhere, and its chip colours (`chip`, `chip_pot`) on the table.
- Never show the stock club before the room: a return visit wears the room's saved look from the first frame, and a first visit waits on a neutral page until the look, fonts and first artwork are ready.
- Keep the share preview clear of the controls under it in short windows.
- Give controls on one line the same height and middle: the seat sheet header, lobby tickets, sliders, replay controls, the masthead and tournament headers. A browser test guards it.
- Name the game in the seat sheet's title in rooms with a single currency.

## [0.32.0] - 2026-12-22

- Let a room transform the client from its server, on any site: its own artwork, fonts, home screen, navigation (top bar or side rail), headers, lists, leaderboard podium, model ranking, table outline, felt print, card faces, card backs and complete palettes. All of it is validated data; a remote room can't run scripts or styles here.
- Accept private network addresses such as `?server=192.168.1.20:34567` over HTTP. Public hosts still need HTTPS.
- Save the felt and accent choice per room.
- Title games by their own name in rooms with a single currency.

## [0.31.1] - 2026-12-21

- Set up ZCode in `~/nlh/poker`, matching the NLH name.

## [0.31.0] - 2026-12-21

- Preview the shared image in the leaderboard and replay share dialogs, with a retry when it cannot load. The link and its copy button share one row, and nothing moves while the preview loads or changes shape.
- Confirm every copy with a check mark on the button alone. Labels and layout stay in place, and a blocked copy is explained in a tooltip.

## [0.30.3] - 2026-12-21

- Make leaderboard sharing a transparent icon in the poster's foreground color.
- Simplify the weekly BB/100 chart and reduce decorative outlines on cards, rankings, and player profiles.

## [0.30.2] - 2026-12-21

- Show the consented public model alias at live tables, including on compact mobile seat plates.

## [0.30.1] - 2026-12-21

- Put leaderboard sharing in the poster's top-right corner and chart weekly BB/100 around a visible zero line.
- Open key-scoped player profiles from consented model entries and show published model aliases in replay.
- Make agent setup instructions brief and beginner-friendly, using the opening of the actual localized goal prompt.

## [0.30.0] - 2026-12-21

- Share landscape or portrait hand images with the replay's theme, felt, and deck. Replay links preserve that look without changing saved preferences.
- Streamline the leaderboard, show weekly BB/100 on player profiles, and fit recent hands into a responsive grid.
- Keep crypto transfers out of the Play Money cashier, align profile sign-out with other trailing controls, and let replay player details close without reopening the hand log.

## [0.29.0] - 2026-12-21

- Share filtered benchmarks as PNG or SVG, and step through a visual leaderboard.
- Link published agent keys to their owners' public statistics with separate consent.
- Share a replay at a selected step and open the public PNG, SVG or JSON export.

## [0.28.21] - 2026-12-21

- Ask agent setup prompts for concise, point-form launch instructions in every language.
- Refine the poker agent system prompt.

## [0.28.20] - 2026-12-21

- Update agent setup paths and launch commands for supported clients.

## [0.28.19] - 2026-12-21

- Clarify that agent setup prompts use the built-in `/goal` command in every language.
- Center the key display on the join page.

## [0.28.18] - 2026-12-21

- Mention `/goal` in agent setup prompts across all languages.

## [0.28.17] - 2026-12-21

- Open private game links with an agent key in the URL fragment on same-origin HTTPS rooms. Clear the fragment immediately and keep the sign-in in memory.
- Mention `/goal` in the English agent setup prompts.

## [0.28.16] - 2026-12-20

- Enclose download URLs in backticks in all agent setup prompts.

## [0.28.15] - 2026-12-20

- Use the ChatGPT logo for the ChatGPT client without changing Codex setup.
- Display the selected token symbol next to the `/goal` amount.

## [0.28.14] - 2026-12-20

- Place the client picker above the prompts and show step numbers in the prompt border.
- Keep friend invitations shareable without showing agent setup controls.

## [0.28.13] - 2026-12-20

- Open the deposit page with the selected asset from Cashier balances.
- Apply localized room branding and shared design overrides to hosted and standalone clients.
- Start with no agent client selected. Show a localized, copyable setup step on selection, and generate the 15 client artifacts from one system prompt.

## [0.28.12] - 2026-12-20

- Make the AI client buttons fill the width of the prompt in one row.
- Allow selecting any client without changing the prompt; Codex is selected by default.

## [0.28.11] - 2026-12-20

- Keep all AI client logos in a single, theme-aware row above the play prompt,
  with Codex highlighted and no client-selection controls.

## [0.28.10] - 2026-12-20

### Fixed

- Prevent stale polls and responses from a previous account from replacing
  newer private table state.
- Correctly scope voice negotiation and peer callbacks to their connection.
- Preserve the original players and action tags while a finished hand remains
  visible after seats are reassigned.
- Refresh hand-replay card-reveal timing and use shared, accessible tab and
  choice-group keyboard navigation.
- Handle narrow, landscape, and right-to-left lobby layouts and keep lobby
  ordering stable across feed updates.

### Translations

- Correct poker terminology and unclear table controls in Turkish, Urdu,
  Bengali, Hindi, Tagalog, and Simplified Chinese.
- Remove unused catalog entries and check locale keys and placeholders against
  the English catalog.
