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
