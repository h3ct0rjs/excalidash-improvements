const messages = {
  en: {
    "sidebar.library": "Library",
    "sidebar.allDrawings": "All Drawings",
    "sidebar.sharedWithMe": "Shared with me",
    "sidebar.unorganized": "Unorganized",
    "sidebar.collections": "Collections",
    "sidebar.newCollection": "New Collection",
    "sidebar.newCollectionPlaceholder": "New Collection...",
    "sidebar.shared": "Shared",
    "sidebar.editor": "Editor",
    "sidebar.viewer": "Viewer",
    "sidebar.expandCollection": "Show drawings",
    "sidebar.collapseCollection": "Hide drawings",
    "sidebar.loadingDrawings": "Loading...",
    "sidebar.noDrawings": "No drawings",
    "sidebar.drawingsLoadFailed": "Could not load drawings",
    "sidebar.showAllDrawings": "Show all",
    "sidebar.search": "Search",
    "sidebar.renameDrawing": "Rename",
    "sidebar.duplicateDrawing": "Duplicate",
    "sidebar.moveDrawing": "Move to",
    "sidebar.deleteDrawing": "Move to Trash",
    "sidebar.drawingName": "Drawing name",
    "sidebar.favorites": "Favorites",
    "sidebar.recent": "Recent",
    "sidebar.addFavorite": "Add to favorites",
    "sidebar.removeFavorite": "Remove from favorites",
    "sidebar.subcollectionPlaceholder": "New subcollection...",
    "sidebar.moveCollectionFailed": "Could not move the collection",
    "sidebar.createCollectionFailed": "Could not create the collection",
    "palette.title": "Command palette",
    "palette.placeholder": "Search drawings, collections and actions...",
    "palette.drawings": "Drawings",
    "palette.recentDrawings": "Recent drawings",
    "palette.collections": "Collections",
    "palette.actions": "Actions",
    "palette.newDrawing": "New drawing",
    "palette.searching": "Searching...",
    "palette.noResults": "No results",
    "palette.hint": "↑↓ to move · Enter to open · Esc to close",
    "sidebar.owner": "Owner",
    "sidebar.deleteCollection": "Delete Collection",
    "sidebar.deleteCollectionMessage":
      "Are you sure you want to delete this collection? All drawings inside will be moved to Unorganized.",
    "sidebar.trash": "Trash",
    "sidebar.profile": "Profile",
    "sidebar.admin": "Admin",
    "sidebar.settings": "Settings",
    "sidebar.logout": "Logout",
    "settings.language": "Language",
  },
  "zh-CN": {
    "sidebar.library": "资料库",
    "sidebar.allDrawings": "全部绘图",
    "sidebar.sharedWithMe": "与我共享",
    "sidebar.unorganized": "未整理",
    "sidebar.collections": "集合",
    "sidebar.newCollection": "新建集合",
    "sidebar.newCollectionPlaceholder": "新建集合…",
    "sidebar.shared": "已共享",
    "sidebar.editor": "可编辑",
    "sidebar.viewer": "仅查看",
    "sidebar.expandCollection": "显示绘图",
    "sidebar.collapseCollection": "隐藏绘图",
    "sidebar.loadingDrawings": "加载中…",
    "sidebar.noDrawings": "暂无绘图",
    "sidebar.drawingsLoadFailed": "无法加载绘图",
    "sidebar.showAllDrawings": "查看全部",
    "sidebar.search": "搜索",
    "sidebar.renameDrawing": "重命名",
    "sidebar.duplicateDrawing": "创建副本",
    "sidebar.moveDrawing": "移动到",
    "sidebar.deleteDrawing": "移到回收站",
    "sidebar.drawingName": "绘图名称",
    "sidebar.favorites": "收藏",
    "sidebar.recent": "最近打开",
    "sidebar.addFavorite": "加入收藏",
    "sidebar.removeFavorite": "取消收藏",
    "sidebar.subcollectionPlaceholder": "新建子集合…",
    "sidebar.moveCollectionFailed": "无法移动集合",
    "sidebar.createCollectionFailed": "无法创建集合",
    "palette.title": "命令面板",
    "palette.placeholder": "搜索绘图、集合和操作…",
    "palette.drawings": "绘图",
    "palette.recentDrawings": "最近的绘图",
    "palette.collections": "集合",
    "palette.actions": "操作",
    "palette.newDrawing": "新建绘图",
    "palette.searching": "搜索中…",
    "palette.noResults": "没有结果",
    "palette.hint": "↑↓ 移动 · Enter 打开 · Esc 关闭",
    "sidebar.owner": "所有者",
    "sidebar.deleteCollection": "删除集合",
    "sidebar.deleteCollectionMessage":
      "确定要删除此集合吗？其中的所有绘图都将移至未整理。",
    "sidebar.trash": "回收站",
    "sidebar.profile": "个人资料",
    "sidebar.admin": "管理",
    "sidebar.settings": "设置",
    "sidebar.logout": "退出登录",
    "settings.language": "语言",
  },
} as const;

export type Locale = keyof typeof messages;
export type TranslationKey = keyof (typeof messages)["en"];

export const resolveLocale = (value: string | null | undefined): Locale =>
  value?.toLowerCase().startsWith("zh") ? "zh-CN" : "en";

export const translate = (locale: Locale, key: TranslationKey): string =>
  messages[locale][key] ?? messages.en[key];

// Fork: the texts of the error pages (404, generic error, server unreachable).
// They have their own catalog because Spanish exists only for these pages so
// far, and because the error boundary renders them outside every provider.
const errorPageMessages = {
  en: {
    "errors.back": "Back to the dashboard",
    "errors.retry": "Try again",
    "errors.settings": "Settings",
    "errors.waysOut": "Ways out",
    "errors.pauseAnimation": "Pause animation",
    "errors.notFound.title": "Page not found",
    "errors.notFound.lead": "The drawing you asked for is not in this bucket.",
    "errors.notFound.body":
      "That address does not match a page of this app. The link may be mistyped, or the drawing may have been deleted.",
    "errors.notFound.alt":
      "Pixel art, a night sky with a large 404: a small robot looks into an empty bucket while a cloud rains 4s and 0s that land beside it, next to a server rack with blinking lights.",
    "errors.generic.title": "Something went wrong",
    "errors.generic.lead":
      "Are you lost? You are not. Something went wrong on our side, and it is not your fault.",
    "errors.generic.body":
      "The page could not be shown this time. Try again in a moment, or go back to the dashboard.",
    "errors.generic.alt":
      "Pixel art, a night sky above the clouds: a bearded wizard in a pointed hat holds a staff with a glowing orb and asks “Are you lost?” in a speech bubble, next to a signpost pointing both ways.",
    // The two lines of the wizard's speech bubble. Each has at most 7
    // characters, all of them glyphs of the pixel font (components/pixel).
    "errors.generic.bubble1": "ARE YOU",
    "errors.generic.bubble2": "LOST?",
    "errors.auth.unreachable":
      "Unable to reach the backend API. Check BACKEND_URL, FRONTEND_URL, and your reverse proxy configuration.",
    "errors.auth.initFailed":
      "Unable to initialize authentication state. Check backend/API connectivity and refresh.",
  },
  es: {
    "errors.back": "Volver al panel",
    "errors.retry": "Intentar de nuevo",
    "errors.settings": "Configuración",
    "errors.waysOut": "Salidas",
    "errors.pauseAnimation": "Pausar animación",
    "errors.notFound.title": "Página no encontrada",
    "errors.notFound.lead": "El dibujo que buscas no está en este bucket.",
    "errors.notFound.body":
      "Esa dirección no corresponde a ninguna página de esta app. Puede que el enlace esté mal escrito o que el dibujo ya no exista.",
    "errors.notFound.alt":
      "Pixel art, un cielo nocturno con un 404 enorme: un robot pequeño mira dentro de un balde vacío mientras una nube llueve cuatros y ceros que caen a su lado, junto a un rack de servidores con luces que parpadean.",
    "errors.generic.title": "Algo salió mal",
    "errors.generic.lead":
      "¿Sin rumbo? Para nada. Algo falló de nuestro lado, y no es tu culpa.",
    "errors.generic.body":
      "No pudimos mostrar la página esta vez. Intenta de nuevo en un momento o vuelve al panel.",
    "errors.generic.alt":
      "Pixel art, un cielo nocturno sobre las nubes: un mago barbudo con sombrero puntiagudo sostiene un báculo con un orbe que brilla y pregunta «¿Sin rumbo?» en un globo de diálogo, junto a un poste con flechas hacia ambos lados.",
    "errors.generic.bubble1": "¿SIN",
    "errors.generic.bubble2": "RUMBO?",
    "errors.auth.unreachable":
      "No pudimos conectar con el servidor. Revisa BACKEND_URL, FRONTEND_URL y la configuración de tu proxy inverso.",
    "errors.auth.initFailed":
      "No pudimos iniciar la autenticación. Revisa la conexión con el servidor y recarga la página.",
  },
} as const;

export type ErrorPageLocale = keyof typeof errorPageMessages;
export type ErrorPageKey = keyof (typeof errorPageMessages)["en"];

/** Spanish for any "es" language tag ("es", "es-CO", "es-ES"), else English. */
export const resolveErrorPageLocale = (
  value: string | null | undefined,
): ErrorPageLocale => (/^es([-_]|$)/i.test(value ?? "") ? "es" : "en");

export const translateErrorPage = (
  locale: ErrorPageLocale,
  key: ErrorPageKey,
): string => errorPageMessages[locale][key] ?? errorPageMessages.en[key];

/**
 * The server-unreachable messages reach the error page already written in
 * English. This finds the same message in another language; a text that is
 * not in the catalog comes back unchanged.
 */
export const translateErrorDetail = (
  locale: ErrorPageLocale,
  detail: string,
): string => {
  if (locale === "en") return detail;
  const keys = Object.keys(errorPageMessages.en) as ErrorPageKey[];
  const key = keys.find(
    (candidate) =>
      candidate.startsWith("errors.auth.") &&
      errorPageMessages.en[candidate] === detail,
  );
  return key ? translateErrorPage(locale, key) : detail;
};
