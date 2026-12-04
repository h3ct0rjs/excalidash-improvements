# excalidash-improvements

Fork of [ZimengXiong/ExcaliDash](https://github.com/ZimengXiong/ExcaliDash) that swaps the stock Excalidraw editor for [8gears/excalidraw-animate](https://github.com/8gears/excalidraw-animate), adding an **Animate** panel (flow, draw, pulse, moving dots) and animated SVG export.

## What differs from upstream

| Path                                                                                              | Change                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/build-excalidraw-animate.sh`                                                             | Clones the 8gears fork at a pinned commit, applies the patch below, builds its packages and packs them into `frontend/vendor/excalidraw-animate/`                                                                                                                                                                                                                                                 |
| `patches/excalidraw-animate-exports.patch`                                                        | Exports the animation UI from `@excalidraw/excalidraw`, and the label modules from `@excalidraw/element` (the 8gears fork only ships them to its own app). Also makes the library search match the text inside an item, not only its name. Adds shape and group animations (pulse, fade in) to the Animate panel, and an Export GIF / video button there that asks the host for its export dialog |
| `frontend/package.json`                                                                           | `@excalidraw/*` come from the packed tarballs instead of npm                                                                                                                                                                                                                                                                                                                                      |
| `frontend/src/pages/editor/EditorView.tsx`                                                        | Renders `<AnimationSidebar />` and its trigger, passes `onDuplicate`, `userToFollow` and `viewportStatusFrame`; `excalidrawAPI` prop renamed to `onExcalidrawAPI` (API of the newer Excalidraw)                                                                                                                                                                                                   |
| `frontend/src/pages/editor/useEditorCollaboration.ts`                                             | Follow mode: the newer Excalidraw leaves `userToFollow` to the host, so the hook owns that state and reacts to follow intents; `zoomToFitBounds` takes `fit: "contain"` instead of `fitToViewport`                                                                                                                                                                                                |
| `e2e/tests/`                                                                                      | Selectors for the newer editor: tools are toggle buttons (`aria-pressed`), and the follow frame is `.viewport-status-frame__border`                                                                                                                                                                                                                                                               |
| `frontend/src/components/Sidebar.tsx`, `sidebar/`                                                 | Each collection has a +/− toggle that lists its drawings under it (`CollectionDrawings`), with links straight to the editor                                                                                                                                                                                                                                                                       |
| `frontend/src/components/sidebar/`, `pages/dashboard/useDashboardData.ts`                         | Tree drawings have a context menu (rename, duplicate, move, trash) and can be dragged onto a collection; expanded collections are remembered; `subscribeDrawingMutations` lets the tree reload after any drawing change                                                                                                                                                                           |
| `frontend/src/components/command-palette/`, `App.tsx`, `pages/dashboard/useDashboardSelection.ts` | Command palette on Cmd/Ctrl+K (Cmd/Ctrl+Shift+K in the editor) to open drawings and collections; the dashboard search box moved to `/`                                                                                                                                                                                                                                                            |
| `frontend/src/pages/editor/animation-export/`, `pages/Editor.tsx`, `pages/editor/EditorView.tsx`  | Export animation dialog: replays the SMIL of the animated SVG export frame by frame and encodes a GIF (`gifenc`) or records a video, for tools such as Google Slides that cannot play an animated SVG                                                                                                                                                                                             |
| `frontend/Dockerfile`                                                                             | Extra first stage that runs the build script                                                                                                                                                                                                                                                                                                                                                      |

The backend is untouched: animation settings live in each element's `customData`, which the stock backend already stores.

## CI

`.github/workflows/fork-ci.yml` runs the upstream checks (backend tests, repo checks, both E2E modes) after `.github/actions/excalidraw-animate` restores or builds the packed editor packages. The upstream `CI` workflow (`test.yml`) is kept unmodified, so merges from upstream stay clean, and is disabled in this repository's Actions settings: it installs the frontend without those packages and ends in upstream's release jobs.

## Published images

`.github/workflows/publish-frontend.yml` pushes `ghcr.io/<owner>/excalidash-frontend:<tag>` (linux/amd64) when a tag like `v0.6.6-animate.1` is pushed, or when run by hand with an explicit tag. Only the frontend is built here; the backend is the upstream image.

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
