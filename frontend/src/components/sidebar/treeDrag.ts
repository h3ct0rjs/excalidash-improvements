import * as api from "../../api";
import { mutateDashboardDrawings } from "../../pages/dashboard/useDashboardData";

/** Drag payload of a drawing picked up from the sidebar tree. */
export const TREE_DRAWING_MIME = "application/x-excalidash-tree-drawing";

/** Moves a drawing and tells every open list (tree and dashboard) about it. */
export const moveTreeDrawing = (id: string, collectionId: string | null) =>
  mutateDashboardDrawings(() => api.updateDrawing(id, { collectionId }));

/** Drag payload of a collection picked up from the sidebar tree. */
export const TREE_COLLECTION_MIME = "application/x-excalidash-tree-collection";
