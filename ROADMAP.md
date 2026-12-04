# Roadmap

Features planned for this fork, on top of what upstream ExcaliDash already ships (trash, version history, sharing, duplicate, backup/import, API keys).

Status: `planned` · `in progress` · `done`

| #   | Feature                   | Scope              | Size | Status  |
| --- | ------------------------- | ------------------ | ---- | ------- |
| 1   | Sidebar tree improvements | frontend           | S    | done    |
| 2   | Command palette (Cmd+K)   | frontend           | S    | done    |
| 3   | Presentations             | frontend           | L    | planned |
| 4   | Templates                 | frontend           | S    | planned |
| 5   | Batch export              | frontend           | M    | planned |
| 6   | Favorites and recents     | frontend + backend | M    | planned |
| 7   | Nested collections        | frontend + backend | L    | planned |
| 8   | Library search            | frontend (editor)  | S    | done    |
| 9   | Animation export          | frontend           | M    | done    |
| 10  | Group and shape animation | frontend (editor)  | M    | done    |

The order is the suggested implementation order: frontend-only work first, since the cluster runs the upstream backend image. Items 6 and 7 need a schema change, which means building and publishing a backend image from this fork as well.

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

- [ ] Slide panel listing the frames of a drawing, with drag to reorder
- [ ] Present mode: full screen, arrow-key navigation, zoom to each frame
- [ ] Play each frame's animations when its slide is shown
- [ ] Decide where slide order is stored (likely `appState` or frame `customData`, so the backend stays untouched)
- [ ] Present from a shared read-only link

## 4. Templates

Start a new drawing from an existing one.

- [ ] A "Templates" collection whose drawings show up in the new-drawing control
- [ ] Creating from a template reuses the existing duplicate endpoint

## 5. Batch export

- [ ] Check what the existing backup/export already covers
- [ ] Select several drawings, or a whole collection, and download a zip of PNG, SVG or `.excalidraw` files

## 6. Favorites and recents

- [ ] Star a drawing; starred drawings listed at the top of the sidebar (new field on `Drawing`, migration)
- [ ] Recently opened drawings in the sidebar (can start client-side only)
- [ ] Backend image built and published from this fork

## 7. Nested collections

- [ ] `parentId` on `Collection`, with a migration
- [ ] Sidebar tree renders several levels
- [ ] Sharing and trash rules for nested collections
- [ ] Moving a collection into another one

## 8. Library search

The editor's library search only matched an item's `name`, so items without one (older libraries, shapes added by hand) could never be found.

- [x] Search also matches the text written inside an item (patch to the vendored editor)
- Icons with neither a name nor text can be named in the editor already: select them, open the library menu, **Rename or publish**, then **Save name(s) and exit**

## 9. Animation export (GIF and video)

Google Slides and most office tools do not play an animated SVG, so the animations could not leave the editor in a usable form.

- [x] **Export animation** button in the editor header: GIF, or a video (MP4 where the browser can record it, otherwise WebM)
- [x] Also reachable from the Animate panel and its preview dialog (**Export GIF / video**)
- [x] Size, frame rate and length options; the length defaults to the shortest clip that repeats without a jump
- [ ] Transparent background for GIF
- [ ] Encode video faster than real time (WebCodecs) instead of recording it

## 10. Group and shape animation

The Animate panel only knew lines and arrows, so an icon or a box made of several shapes could not be animated.

- [x] Every group is one item in the panel; **Pulse** or **Fade in** is written to all its members so it moves as one
- [x] A single shape can be animated once it is selected
- [ ] More effects (move along a line as a group, scale, staggered fade in)
