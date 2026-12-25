import type { zh } from './zh'

export const zhTW = {
  sectionDesc:
    '關閉的編輯器會從新增文件清單中消失，開啟該格式的檔案時會詢問是否開啟。已開啟的文件不會被關閉。',
  aiOffKeeps:
    '關閉 AI 不會刪除登入、金鑰、技能和設定，重新開啟後一切照舊。終端機指令和 MCP 在 AI 關閉時仍照常運作。',
  aiOffAsk: '有 {count} 個 AI 工作正在執行。要停止它們並關閉 AI 嗎？',
  aiOffStop: '停止並關閉',
  aiOffCancel: '取消',
  saveFailed: '無法變更，請再試一次。',
  videoName: '影片編輯器',
  videoNone: '剪輯影片、加入字幕並儲存為 MP4。需要時再新增（下載約 {size} MB）。',
  videoOutdated: '此版本需要重新下載（約 {size} MB）。已製作的影片會保留。',
  videoAdd: '新增',
  videoAddFile: '從檔案新增…',
  videoUpdate: '更新',
  videoGetting: '正在下載 {percent}%',
  videoUnpacking: '正在安裝 {percent}%',
  videoReady: '已新增。按一下分頁列上的 + 建立新影片（佔用 {size} MB）。',
  videoRemove: '刪除',
  videoRemoving: '正在刪除…',
  videoRemoveAsk: '要刪除影片編輯器嗎？已製作的影片會保留。',
  videoFailedDownload: '下載失敗。請檢查網路連線後再試一次。',
  videoFailedFile: '此檔案不適用於目前版本。',
  videoFailedDisk: '無法儲存。請檢查磁碟剩餘空間。',
  videoFailedOpen: '請先關閉所有開啟的影片分頁，再刪除。',
  videoFailedRemove: '部分檔案無法刪除。請重新啟動應用程式後再試。',
} satisfies Record<keyof typeof zh, string>
