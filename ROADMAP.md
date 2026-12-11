# Roadmap

Features planned for this fork, on top of what upstream ExcaliDash already ships (trash, version history, sharing, duplicate, backup/import, API keys).

Status: `planned` · `in progress` · `done`

| #   | Feature                             | Scope              | Size | Status  |
| --- | ----------------------------------- | ------------------ | ---- | ------- |
| 1   | Sidebar tree improvements           | frontend           | S    | done    |
| 2   | Command palette (Cmd+K)             | frontend           | S    | done    |
| 3   | Presentations                       | frontend           | L    | done    |
| 4   | Templates                           | frontend           | S    | done    |
| 5   | Batch export                        | frontend           | M    | done    |
| 6   | Favorites and recents               | frontend + backend | M    | done    |
| 7   | Nested collections                  | frontend + backend | L    | done    |
| 8   | Library search                      | frontend (editor)  | S    | done    |
| 9   | Animation export                    | frontend           | M    | done    |
| 10  | Group and shape animation           | frontend (editor)  | M    | done    |
| 11  | Scheduled backups in the admin page | frontend + backend | M    | done    |
| 12  | Wizard mark and error pages         | frontend           | S    | done    |
| 13  | Presenter view and speaker notes    | frontend           | M    | done    |
| 14  | Phone remote for presentations      | frontend + backend | M    | planned |
| 15  | Slide export (PDF, PPTX)            | frontend           | M    | planned |
| 16  | Comments on elements                | frontend + backend | L    | planned |
| 17  | Canvas minimap                      | frontend (editor)  | S    | done    |
| 18  | MCP server                          | backend            | M    | planned |
| 19  | Text and Mermaid to diagram         | frontend + backend | M    | planned |
| 20  | Search inside drawings              | frontend + backend | M    | done    |

The order is the suggested implementation order: frontend-only work first. Items 6 and 7 needed a schema change, so since them the fork also builds and publishes its own backend image.

## 1. Sidebar tree improvements

Follow-ups to the +/− collection tree (`frontend/src/components/sidebar/CollectionDrawings.tsx`).

- [x] Remember which collections are expanded across reloads
- [x] Drag a drawing from the tree onto another collection, Unorganized or Trash to move it
- [x] Context menu on a drawing: rename, duplicate, move, move to trash
- Dropped: highlighting the open drawing. The sidebar is not shown in the editor, so there is never an open drawing to highlight.

## 2. Command palette (Cmd+K)

Search and open any drawing or collection from any screen, including the editor, without going back to the dashboard.

- [x] Cmd/Ctrl+K opens it everywhere except the editor, where that shortcut inserts a link; Cmd/Ctrl+Shift+K opens it everywhere, editor included
- [x] Searches drawings (server-side, by name) and collections; with no query it lists the most recently edited drawings
- [x] Actions: new drawing, all drawings, shared with me, trash, settings, profile
- [x] A search button in the sidebar opens it too
- The dashboard's own search box moved from Cmd/Ctrl+K to `/`

## 3. Presentations

Use Excalidraw frames as slides. Pairs with the animation panel this fork already adds.

- [x] Slides panel (header button) listing the frames of a drawing with a preview, reordered by dragging or with the up and down buttons
- [x] Present mode: full screen, one frame at a time, arrow keys, Space, Page Up/Down, Home, End and Esc
- [x] Each slide's animations from the Animate panel play when the slide is shown
- [x] Slide order is stored in each frame's `customData.slideOrder`, so the backend stays untouched; frames without an order follow in reading order
- [x] Present from a shared read-only link (reordering needs edit access)
- [x] Link that opens straight into present mode (`?present=1`, optionally `&slide=N` and `&auto=SECONDS`), with a "Copy presentation link" button in the panel
- [x] Reveal the elements of a slide step by step ("Reveal step by step" per slide)
- [ ] Reveal: draw a slide with many parts more cheaply (today one full drawing per part)
- [x] Laser pointer while presenting (L or the toolbar button)
- [x] Cross-fade between slides
- [x] Follow edits made while presenting
- [x] Add a slide from the panel
- [x] Slides pasted or made from a template keep the order number they had; give them the last place instead
- [x] Draw thumbnails only for the rows on screen (large decks)

## 4. Templates

Start a new drawing from an existing one. A template is any drawing kept in your own top-level collection called **Templates** (create it like any other collection; the name is not case sensitive).

- [x] Once that collection exists, the **New Drawing** button gets a menu listing its drawings
- [x] Picking one makes a copy with the template's name, in the collection on screen (Unorganized when that is the Templates collection itself), and opens it
- [x] Creating from a template reuses the existing duplicate endpoint, so the backend is untouched
- [x] Templates in the command palette
- [ ] Templates shared with other users (today each user has their own)

## 5. Batch export

- [x] Check what the existing backup/export already covers
- [x] Select several drawings, or a whole collection, and download a zip of PNG, SVG or `.excalidraw` files
- [ ] PDF as an export format
- [x] Batch export stops at about 300 MB and lists what it skipped; cancel works while the listing loads
- [x] "Include subcollections": requests are aborted when the list changes, and a rename, move, trash or duplicate updates the list in place
- [ ] "Include subcollections": changes made by other people show only on the next load
- [ ] Remember "Include subcollections" with the account instead of the browser (needs a backend preference)

## 6. Favorites and recents

Stars and "recently opened" are per user and stored on the server (`DrawingMark` table, `/drawing-marks` routes), so they follow the user across browsers and also work for drawings shared with them.

- [x] Star a drawing from its dashboard card, its context menu or the sidebar tree; starred drawings are listed at the top of the sidebar
- [x] The five most recently opened drawings are listed in the sidebar
- [x] Trashed drawings, and drawings no longer shared with the user, drop out of both lists
- [x] Backend image built and published from this fork (`publish-backend.yml`)
- [x] Star toggle inside the editor
- [x] Favorites in backups: the account backup carries the stars on your own drawings and an import restores them
- [x] Refresh the sidebar's favorites right after an import

## 7. Nested collections

- [x] `parentId` on `Collection`, with a migration; up to 6 levels
- [x] Sidebar tree renders several levels; "Move to" menus show the tree
- [x] New Subcollection, and moving a collection with its menu or by dragging it onto another one (onto the Collections heading for the top level)
- [x] Deleting a collection moves its subcollections up one level and its drawings to Unorganized, as before
- [x] Sharing: a share covers the drawings of that one collection, not its subcollections; a recipient sees shared collections as a flat list
- [x] Backups keep the tree (`parentId` in the manifest)
- [x] Selecting a collection on the dashboard also showing the drawings of its subcollections ("Include subcollections" toggle, remembered per browser)
- [ ] Sharing a whole subtree

## 8. Library search

The editor's library search only matched an item's `name`, so items without one (older libraries, shapes added by hand) could never be found.

- [x] Search also matches the text written inside an item (patch to the vendored editor)
- Icons with neither a name nor text can be named in the editor already: select them, open the library menu, **Rename or publish**, then **Save name(s) and exit**

## 9. Animation export (GIF and video)

Google Slides and most office tools do not play an animated SVG, so the animations could not leave the editor in a usable form.

- [x] **Export animation** button in the editor header: GIF, or a video (MP4 where the browser can record it, otherwise WebM)
- [x] Also reachable from the Animate panel and its preview dialog (**Export GIF / video**)
- [x] Size, frame rate and length options; the length defaults to the shortest clip that repeats without a jump
- [x] Transparent background for GIF
- [ ] Encode video faster than real time (WebCodecs) instead of recording it

## 10. Group and shape animation

The Animate panel only knew lines and arrows, so an icon or a box made of several shapes could not be animated.

- [x] Every group is one item in the panel; **Pulse** or **Fade in** is written to all its members so it moves as one
- [x] A single shape can be animated once it is selected
- [ ] More effects (move along a line as a group, scale, staggered fade in)

## 11. Scheduled backups in the admin page

Scheduled SQLite backups existed upstream, but only through environment variables: changing the schedule meant editing the deployment, and the copies could only be reached from the server's disk.

- [x] "Database backups" card on the Admin page: turn the schedule on or off, pick a frequency (hourly, every 6 or 12 hours, daily, weekly, or a cron expression) and how many days backups are kept
- [x] The environment variables remain the default until an admin saves settings
- [x] **Back up now**, and a list of stored backups to download or delete
- [ ] Restore a backup from the page (today: stop the backend and replace the database file)
- [ ] Copy backups off the server (S3 or another volume)
- [x] Notice when a scheduled backup fails: a banner in the admin page and one email per run of failures to the admins (when mail is configured)

## 12. Wizard mark and error pages

- [x] The app's mark and favicon are the pixel-art wizard of the owner's re:Invent sessions site
- [x] 404 page for unknown addresses (before, they redirected to the dashboard)
- [x] Generic error page with the wizard: shown when a page crashes while rendering, when the server cannot be reached, and at `/error`
- [x] The app is shown as "ExcaliMagic" (wordmark and tab titles; the backup format, emails and repositories keep the name ExcaliDash)
- [x] Error pages in Spanish, following the language setting
- [ ] The rest of the interface in Spanish
- [ ] Security headers on the page itself: nginx sends the Content-Security-Policy and its companions only on `/api` responses, because the locations for `index.html` and static files set their own `add_header`. Inherited from upstream; `index.html` has an inline script that the policy would block, so it needs a nonce or to move to a file

## Ideas from Excalidraw+

Items 13 to 20 come from a review of what Excalidraw+ (the hosted product) offered on 2026-12-08, read from its home page, pricing, changelog and roadmap. Nothing here is started. Features this fork already has in some form (collections, templates, sharing, live collaboration, version history, API keys, OIDC) are left out, and so are the ones that only make sense for a hosted service (workspaces and billing, SAML, domain capture, voice calls).

### 13. Presenter view and speaker notes

- [x] Notes per slide, stored in the frame's `customData`
- [x] Presenter window (P while presenting) with the current slide, the next one, the notes and a timer, while the audience sees only the slide
- [x] Notes adopt a collaborator's changes unless there is unsaved typing, and are flushed when the tab is hidden or closed

### 14. Phone remote for presentations

- [ ] QR code in present mode that opens a remote on a phone: next, previous and the notes
- [ ] Carried over the existing live-collaboration channel

### 15. Slide export (PDF, PPTX)

- [x] Export the deck as a PDF, one page per slide ("Print / save as PDF" in the Slides panel, through the browser's print dialog)
- [ ] Export as PPTX, one image per slide

### 16. Comments on elements

- [ ] Comment threads attached to a shape, with resolve
- [ ] Comments from people who only have a view link

### 17. Canvas minimap

- [x] Small overview of the whole drawing with the current viewport, to move around large scenes

### 18. MCP server

- [ ] Let an agent list, read and create drawings through the existing API keys

### 19. Text and Mermaid to diagram

- [ ] Paste Mermaid and get editable shapes (check what the bundled editor already does)
- [ ] Text to diagram with a model key the admin configures

### 20. Search inside drawings

- [x] Check what the dashboard search covers today (names only)
- [x] Match the text inside drawings and the names of their frames ("Search inside drawings" toggle next to the search box)
- [ ] Search index (a derived text column or FTS): a short common term such as "id" still makes every drawing a candidate, so the caps and the rate limit are what bound a search
- [x] Search inside drawings has its own rate limit (30 a minute per user), scans at most 300 drawings or 4 MB per request, and matches text split over lines and accented letters in any case
- [ ] With "Include subcollections" a search inside drawings costs one request per collection, so a wide tree reaches the rate limit after two or three searches
- [x] Show the matching text on the drawing card
