# excalidash-improvements

Fork of [ZimengXiong/ExcaliDash](https://github.com/ZimengXiong/ExcaliDash) that swaps the stock Excalidraw editor for [8gears/excalidraw-animate](https://github.com/8gears/excalidraw-animate), adding an **Animate** panel (flow, draw, pulse, moving dots) and animated SVG export.

What was added in each release is logged in [`BITACORA.md`](BITACORA.md) (in Spanish); what is still planned is in [`ROADMAP.md`](ROADMAP.md).

## What differs from upstream

| Path                                                                                                        | Change                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/build-excalidraw-animate.sh`                                                                       | Clones the 8gears fork at a pinned commit, applies the patch below, builds its packages and packs them into `frontend/vendor/excalidraw-animate/`                                                                                                                                                                                                                                                 |
| `patches/excalidraw-animate-exports.patch`                                                                  | Exports the animation UI from `@excalidraw/excalidraw`, and the label modules from `@excalidraw/element` (the 8gears fork only ships them to its own app). Also makes the library search match the text inside an item, not only its name. Adds shape and group animations (pulse, fade in) to the Animate panel, and an Export GIF / video button there that asks the host for its export dialog |
| `frontend/package.json`                                                                                     | `@excalidraw/*` come from the packed tarballs instead of npm                                                                                                                                                                                                                                                                                                                                      |
| `frontend/src/pages/editor/EditorView.tsx`                                                                  | Renders `<AnimationSidebar />` and its trigger, passes `onDuplicate`, `userToFollow` and `viewportStatusFrame`; `excalidrawAPI` prop renamed to `onExcalidrawAPI` (API of the newer Excalidraw)                                                                                                                                                                                                   |
| `frontend/src/pages/editor/useEditorCollaboration.ts`                                                       | Follow mode: the newer Excalidraw leaves `userToFollow` to the host, so the hook owns that state and reacts to follow intents; `zoomToFitBounds` takes `fit: "contain"` instead of `fitToViewport`                                                                                                                                                                                                |
| `e2e/tests/`                                                                                                | Selectors for the newer editor: tools are toggle buttons (`aria-pressed`), and the follow frame is `.viewport-status-frame__border`                                                                                                                                                                                                                                                               |
| `frontend/src/components/Sidebar.tsx`, `sidebar/`                                                           | Each collection has a +/− toggle that lists its drawings under it (`CollectionDrawings`), with links straight to the editor                                                                                                                                                                                                                                                                       |
| `frontend/src/components/sidebar/`, `pages/dashboard/useDashboardData.ts`                                   | Tree drawings have a context menu (rename, duplicate, move, trash) and can be dragged onto a collection; expanded collections are remembered; `subscribeDrawingMutations` lets the tree reload after any drawing change                                                                                                                                                                           |
| `frontend/src/components/command-palette/`, `App.tsx`, `pages/dashboard/useDashboardSelection.ts`           | Command palette on Cmd/Ctrl+K (Cmd/Ctrl+Shift+K in the editor) to open drawings and collections; the dashboard search box moved to `/`                                                                                                                                                                                                                                                            |
| `frontend/src/pages/editor/animation-export/`, `pages/Editor.tsx`, `pages/editor/EditorView.tsx`            | Export animation dialog: replays the SMIL of the animated SVG export frame by frame and encodes a GIF (`gifenc`) or records a video, for tools such as Google Slides that cannot play an animated SVG                                                                                                                                                                                             |
| `frontend/src/utils/templates.ts`, `pages/dashboard/NewDrawingControl.tsx`, `useDashboardDrawingActions.ts` | Templates: the drawings of the user's own top-level "Templates" collection are offered in a menu next to New Drawing; picking one duplicates it into the collection on screen. No backend change                                                                                                                                                                                                  |
| `frontend/Dockerfile`                                                                                       | Extra first stage that runs the build script                                                                                                                                                                                                                                                                                                                                                      |

Animation settings live in each element's `customData`, which the stock backend already stores. The backend differs from upstream only in the additions below.

### Favorites, recents and nested collections

| Path                                                                             | Change                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/prisma/schema.prisma`, `migrations/*/20261207000000_*`                  | New `DrawingMark` table (per-user star and last-opened time) and a nullable `Collection.parentId`. Both are additive: the upstream backend still runs against a migrated database and ignores them                         |
| `backend/src/routes/dashboard/drawingMarkRoutes.ts`                              | `GET /drawing-marks`, `PUT /drawing-marks/:id/favorite`, `POST /drawing-marks/:id/opened`. Kept out of the drawing routes so those, and their caches, stay as upstream has them                                            |
| `backend/src/routes/dashboard/collections.ts`, `collectionTree.ts`               | `parentId` on create and update (loops and more than 6 levels are rejected); deleting a collection moves its subcollections up. Recipients of a shared collection always get `parentId: null`                              |
| `backend/src/routes/importExport/`                                               | Backups carry `parentId` and restore the tree                                                                                                                                                                              |
| `frontend/src/components/sidebar/`, `utils/collectionTree.ts`, `DrawingCard.tsx` | Sidebar: Favorites and Recent lists, nested collections with New Subcollection and Move to, collections draggable onto each other. Cards and tree entries get a star. The frontend hides the stars against a stock backend |

### Scheduled backups from the admin page

Upstream schedules SQLite backups with `BACKUP_SCHEDULE` and `BACKUP_RETENTION_DAYS` only. Here an admin can also set them on the Admin page; the environment stays the default until settings are saved there, and saved settings take over from then on.

| Path                                                                                    | Change                                                                                                                                                              |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/prisma/schema.prisma`, `migrations/*/20261208000000_*`                         | Three nullable columns on `SystemConfig` (`backupScheduleEnabled`, `backupScheduleCron`, `backupRetentionDays`). Additive: the upstream backend ignores them        |
| `backend/src/backups/manager.ts`                                                        | Runs the schedule and can be reconfigured without a restart; lists, resolves and deletes backup files. It calls upstream's `createSqliteBackup`, which is unchanged |
| `backend/src/backups/adminBackupRoutes.ts`                                              | Admin only, under `/auth/backups`: status, save schedule, back up now, download and delete a backup. Downloads are written to the audit log                         |
| `frontend/src/pages/admin/BackupsCard.tsx`, `useBackupSettings.ts`, `backupSchedule.ts` | "Database backups" card: on/off, frequency (hourly to weekly, or a cron expression), days to keep, Back up now, and the stored backups                              |

A schedule saved from the page may fire at most once every five minutes. Only files named `excalidash-sqlite-*.db` in `BACKUP_DIR` are listed, served or deleted. PostgreSQL servers show the card as not available.

The last scheduled run and the count of failures in a row are kept in `excalidash-backup-status.json` in the backup directory. A failed run shows a banner in the admin page and, when mail is configured, sends one email per run of failures to the active admins. `backend/src/backups/failureNotice.ts`.

### Presentations

Frontend only, in `frontend/src/pages/editor/presentation/`. Every frame is a slide. `slides.ts` holds the rules (order, titles, keys); the order lives in each frame's `customData.slideOrder`, written through `updateScene`, so it is saved, synced to collaborators and backed up like any other change. `SlidesPanel.tsx` is the panel behind the header's **Slides** button and `PresentationOverlay.tsx` is present mode. A slide is drawn with `exportToSvg` and `exportingFrame`, which is also what makes the Animate panel's animations play: they are SMIL in that SVG, and each slide gets a new node, so they start from the beginning.

A link with `?present=1` opens straight into present mode; `&slide=N` picks the slide and `&auto=SECONDS` (2 to 120) advances on its own. The panel has a button that copies that link. While presenting, L or the toolbar button turns on a laser pointer, and slides cross-fade. Frames that share an order number (pasted, or from a template) are renumbered so the later ones go last. `pages/editor/presentation/LaserLayer.tsx`, `motion.ts`.

### Batch export and subcollections on the dashboard

With drawings selected, the download button in the selection toolbar exports them as `.excalidraw`, PNG or SVG files in one zip (`excalidash-export-YYYY-MM-DD.zip`); with nothing selected and a collection open it exports the collection. At most 200 drawings and about 300 MB; failures and skipped drawings are listed in `failed.txt`. `utils/batchExport.ts`, `pages/dashboard/useBatchExport.ts`.

"Include subcollections" shows the drawings of the open collection and of everything under it. The choice is kept in the browser. In that mode the dashboard loads each collection whole and sorts in the browser, so there is no paging. `pages/dashboard/useIncludeSubcollections.ts`.

### Speaker notes, presenter view and PDF

Each slide can carry notes, kept in the frame's `customData.slideNotes`. While presenting, P opens a presenter window (current slide, next slide, notes, timer); its keys drive the presentation. "Print / save as PDF" in the Slides panel builds a print document with one page per slide and opens the browser's print dialog. `pages/editor/presentation/{SlideNotesEditor,PresenterWindow}.tsx`, `presenterPopup.ts`, `printDocument.ts`, `printDeck.ts`.

A slide with "Reveal step by step" (`customData.slideReveal`) shows its top-level parts one at a time: groups count as one part, in reading order. It is drawn as a stack of SVG layers, one per part. The deck follows the drawing while presenting. "Add slide" in the panel appends an empty frame after the last slide. `pages/editor/presentation/reveal.ts`, `RevealSlide.tsx`.

### Minimap

A toggle in the editor header shows an overview of the scene with the viewport; clicking or dragging in it moves the canvas. Off by default, kept in the browser. `pages/editor/minimap/`.

### Search inside drawings

With the toggle next to the dashboard search on, the drawings lists take `searchContent=1` and also match the text of text elements and the names of frames, within the same access rules as the list. Matches carry a `contentMatch` snippet. There is no index: at most 300 candidates or 4 MB of scene data are checked per request, and the response says so with `contentSearchTruncated`. Content searches have their own limit of 30 a minute per user (429 with code `CONTENT_SEARCH_RATE_LIMITED`; the dashboard then falls back to names). `backend/src/routes/dashboard/drawingContentSearch.ts`.

### Favorites in backups

The account backup's manifest has an optional `favorites` list (stars on the user's own drawings); the import restores them onto the new ids. Old backups import as before. `backend/src/routes/importExport/backupFavorites.ts`.

### Smaller additions

- A star in the editor header marks the drawing as a favorite.
- The command palette offers "New from template: <name>" (`utils/templates.ts` `createDrawingFromTemplate`).
- The 404 and error pages are in Spanish for a Spanish language setting or browser.
- The password-reset email names the app ExcaliMagic (`backend/src/mail/appName.ts`).
- The animation export has a "Transparent background" option for GIF (`animation-export/gifTransparency.ts`): one-bit transparency, each frame replaces the previous one.

### Wizard mark and error pages

`frontend/src/components/pixel/` is a port of the pixel-art module of the owner's re:Invent sessions site: sprites written as rows of characters and turned into SVG paths (`pixel.ts`), the 404 and wizard scenes, the 12x12 wizard mark and the CSS that animates them (`pixel.css`; motion only on wide screens with a mouse and no reduced-motion request). `Logo.tsx` and the three favicons in `frontend/public/` are that mark; the favicons are generated, and `UPDATE_FAVICON=1 npx vitest run tests/pixel.test.tsx` rewrites them. `pages/errors/` has the 404 page (the router's catch-all, which used to redirect to the dashboard) and the generic error page, used by the error boundary around the app, by `AuthStatusErrorPanel` when the server cannot be reached, and by the `/error` route.

## CI

`.github/workflows/fork-ci.yml` runs the upstream checks (backend tests, repo checks, both E2E modes) after `.github/actions/excalidraw-animate` restores or builds the packed editor packages. The upstream `CI` workflow (`test.yml`) is kept unmodified, so merges from upstream stay clean, and is disabled in this repository's Actions settings: it installs the frontend without those packages and ends in upstream's release jobs.

## Published images

`.github/workflows/publish-frontend.yml` and `publish-backend.yml` push `ghcr.io/<owner>/excalidash-frontend:<tag>` and `ghcr.io/<owner>/excalidash-backend:<tag>` (linux/amd64) when a tag like `v0.7.0-animate.8` is pushed, or when run by hand with an explicit tag. Both images carry the same tag and are meant to be deployed together: the frontend from `animate.8` on expects the fork's backend for favorites, recents and nested collections, and from `animate.9` on for the backup card.

Going back to the upstream backend image is safe for the data (the extra table and columns are ignored), but those features stop working until the fork's backend runs again; backups then follow `BACKUP_SCHEDULE` again.

## Build

```bash
# image (cluster nodes are amd64)
docker buildx build --platform linux/amd64 -f frontend/Dockerfile \
  -t <registry>/excalidash/frontend:<tag> --push .

# local development
scripts/build-excalidraw-animate.sh        # once, and after changing the pinned commit
cd frontend && npm ci && npm run dev
```

The tarballs are git-ignored and rebuilt on every image build, so `package-lock.json` carries no integrity hash for them.

## Updating

- **New ExcaliDash release:** rebase this branch onto the new tag. Conflicts are limited to the files in the table.
- **New 8gears commit:** change `EXCALIDRAW_ANIMATE_REF` in the script (or pass it as a build arg), rebuild, and run `npm install` in `frontend/` if its dependencies changed.
