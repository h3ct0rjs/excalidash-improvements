export interface DrawingSummary {
  id: string;
  name: string;
  collectionId: string | null;
  updatedAt: number;
  createdAt: number;
  version: number;
  preview?: string | null;
  accessLevel?: "none" | "view" | "edit" | "owner";
  userId?: string;
  creatorName?: string | null;
  /**
   * Fork: only from a list searched with `searchContent`. The text inside the
   * drawing that matched, for a drawing found by its content.
   */
  contentMatch?: string;
}
export interface Drawing extends DrawingSummary {
  elements: any[];
  appState: any;
  files: Record<string, any> | null;
}
export interface Collection {
  id: string;
  name: string;
  createdAt: number;
  /** Fork: the collection this one sits in; null or absent at the top level. */
  parentId?: string | null;
  sharedRole?: "view" | "edit" | null;
  isOwner?: boolean;
  isShared?: boolean;
}

export type CollectionShareRole = "view" | "edit";

export interface CollectionShareUser {
  id: string;
  name: string;
  email: string;
}

export interface CollectionShareRow {
  id: string;
  collectionId: string;
  granteeUserId: string;
  granteeUser: CollectionShareUser;
  role: CollectionShareRole;
  createdAt: string;
  updatedAt: string;
}

/** Fork: a drawing the user starred or opened recently. */
export interface DrawingMark {
  id: string;
  name: string;
  collectionId: string | null;
  isOwner: boolean;
  updatedAt: number;
  favoritedAt: number | null;
  lastOpenedAt: number | null;
}

export interface DrawingMarks {
  favorites: DrawingMark[];
  recents: DrawingMark[];
}
