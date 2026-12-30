# orgmap

Map how a team organises itself — circles, roles, responsibilities and who
fills which role — in a browser, with nothing leaving the device unless you
export it or start a live session.

Built for teams exploring self-organisation, typically with a coach. It uses
plain language throughout. See [PLAN.md](PLAN.md)
for goals, roadmap and architecture.

## Features

- Circles and roles with purpose, responsibilities and free-form notes in
  Markdown
- People and role assignments with a focus and a share of time, in percent of a
  full-time position; totals per person against their workload, and per circle
- A profile for each person: their roles by circle, how many roles in how many
  circles, and their total against their workload
- Partners outside the organisation, connected to the roles that work with them;
  a switch shows them around the plan with a fine curved line to each role
- Index of people, partners, circles, roles and responsibilities with a search field
  (the magnifier in the top bar, Ctrl+K or ⌘K) that also looks into purposes and notes
- Plan view: zoomable circle packing styled as an architectural drawing, with
  legend; drag to pan, scroll or use the buttons to zoom; outline with drag-and-drop;
  side panels collapse to give the plan more room
- On phones, the top bar keeps search, undo and redo; the rest is behind a menu button
- Change log (the clock icon beside the details tabs): every edit with author and time; undo/redo, preview any earlier
  version, restore it
- Stored locally in the browser (IndexedDB), works offline
- Files:
  - `.orgmap` — complete, including history; reopen it any time, or merge a
    copy someone else edited
  - JSON (`orgmap/v1`) — readable structure for other tools; can also be opened
    to start a new organisation
  - CSV — one row per circle or role, to edit in a spreadsheet and apply to the
    map again (see below); can also be opened to start a new organisation
  - SVG and print/PDF of the plan
- A map can be linked to a public Google Sheet and refreshed from it (see below)
- English, German, French and Italian, picked from the browser's language
  (English otherwise) and switchable in the app; the change log shows each
  person's own language
- Live sessions: share a link, edit together in real time, see who is here
  and what they have selected. Changes travel directly between browsers
  (WebRTC); public relays only help browsers find each other. Edits made
  offline merge when people reconnect.

## Editing as CSV

File → *Export CSV*, edit the file in Excel, LibreOffice, Google Sheets, Numbers or a text
editor, save it as CSV, then File → *Apply an edited CSV…*. Orgmap lists the
changes before it applies them, and they are one step to undo.

| Column | |
|---|---|
| Name | Change it to rename |
| Part of | Name of the circle it is in; change it to move. Where several have the same name, the path: `Operations / Support`. Blank is the top level |
| Type | Circle or Role. May stay blank in new rows |
| Purpose, Notes | Text; notes are Markdown |
| Responsibilities | One per line |
| People | One per line: `Bea`, `Bea (40%)`, `Bea (40%, Mondays)`. A new name adds a person |
| Partners | For roles. One per line: `City Bank` or `City Bank (Loan)`. A new name adds a partner |
| ID | Ties the row to the map. Leave it as it is, and blank in new rows |

- Add a row for a new circle or role; delete a row to remove one. The order of the rows does
  not matter and does not change the map.
- Changes made in the map after the export are kept: only what was edited in
  the file is applied.
- Columns can be left out; what they hold then stays as it is.
- The separator is a semicolon or a comma, whichever Excel is likely to expect; both can be read.
- An apostrophe before `-`, `=`, `+` or `@` keeps spreadsheets from taking the
  text for a formula. It is dropped when the file is read.
- Not in the file: workloads, what partners do and their contacts, and people and partners without a role.

## Linking a Google Sheet

File → *Link a Google Sheet…* explains the steps: import the CSV export into a
Google Sheet, share it with “Anyone with the link”, and paste its link. From then on a
refresh button loads the sheet into the map.

- Orgmap only reads the sheet, without a key or sign-in. To bring changes from
  the map into it, import the CSV there again; the import replaces everything in the sheet.
- On a refresh the sheet overwrites the map where the two differ. Orgmap first lists
  what will change and warns if the map has changes that the sheet does not have. A refresh is
  one step to undo.
- What the CSV does not hold stays as it is, such as workloads and people without a role.
- The link belongs to the map: it is in `.orgmap` files and reaches everyone in a live session.
- Anyone who has the link to the sheet can read the names and percentages in it.

## Development

Requires Node 20+.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # data-layer tests (vitest)
npm run build      # static site in dist/
```

The build is a static site with relative paths; it can be served from any
static host. Pushes to `main` deploy to GitHub Pages via
`.github/workflows/pages.yml`: https://yellowcap.github.io/orgmap/

## License

MIT, see [LICENSE](LICENSE).

Bundled third-party work:

- Font [IBM Plex Sans](https://github.com/IBM/plex), © IBM Corp., under the SIL
  Open Font License 1.1 rather than MIT. It is free to use, embed and
  redistribute, including commercially, but not to sell on its own. The licence
  text ships with the site:
  [ibm-plex-sans-OFL.txt](public/licenses/ibm-plex-sans-OFL.txt).
- [Loro](https://github.com/loro-dev/loro) (MIT), [d3-hierarchy](https://github.com/d3/d3-hierarchy)
  (ISC), [React](https://github.com/facebook/react) (MIT),
  [Trystero](https://github.com/dmotz/trystero) (MIT),
  [react-markdown](https://github.com/remarkjs/react-markdown) (MIT),
  [remark-gfm](https://github.com/remarkjs/remark-gfm) (MIT).

## Layout

```
src/model/   data layer, no UI
  org.ts       OrgDoc: the Loro document, all mutations, history
  allocation.ts time shares, totals and circles per person
  search.ts    the index and its search
  export.ts    JSON export and import
  csv.ts       CSV export, reading edited CSV files
  sheet.ts     links to Google Sheets, reading them
  storage.ts   IndexedDB persistence
  templates.ts example organisation
src/settings.ts  choices kept in this browser only (localStorage)
src/i18n/    translations (en, de, fr, it), language detection
src/sync/    live sessions
  session.ts   sync protocol over any transport (hello, updates, presence)
  trystero.ts  transport: WebRTC via Trystero, Nostr signalling
  link.ts      share links, room keys, network settings
src/ui/      React components
  PlanView.tsx circle-packing plan
  partnerLayout.ts places partners around the plan and routes their lines
  Editor.tsx   main screen
```
