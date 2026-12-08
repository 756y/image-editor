# 圖片剪輯室｜檔案架構與維護指南

這份文件用來快速查找各檔案的職責。修改功能前，可以先依照下方的分類找到對應檔案。

## 一、專案檔案總覽

```text
image-editor-modular-v2/
├── index.html
├── editor-core.js
├── editor-tools.js
├── editor-export.js
├── editor-effects.js
├── editor-animation.js
├── trpg-database-bridge.js
└── README.md
```

## 二、各檔案負責內容

| 檔案 | 主要負責範圍 | 什麼情況下要找它 |
|---|---|---|
| `index.html` | 網頁基本結構、操作介面、表單欄位、按鈕、CSS 樣式，以及 JavaScript 載入順序 | 調整版面、文字、按鈕、欄位、樣式或載入設定 |
| `editor-core.js` | 編輯器共用狀態、去背演算法、去背背景運算 Worker、去背流程、畫布顯示、處理結果快取與畫面更新 | 修改去背邏輯、去背參數運算、畫布顯示或去背結果更新 |
| `editor-tools.js` | 基礎圖片操作工具，例如畫筆／擦除、智慧橡皮擦、魔術棒、取色、筆畫操作、復原／重做，以及裁切框與裁切操作 | 修改筆刷、擦除、選取、取色、復原重做或裁切功能 |
| `editor-export.js` | 圖片輸出流程與編碼器，包含 PNG、GIF、APNG、WebP 等格式處理、輸出前處理、尺寸／容量計算及編碼工作 | 修改輸出格式、編碼方式、輸出品質、尺寸或輸出流程 |
| `editor-effects.js` | 色彩調整、色相／曲線／漸層映射、關鍵影格資料與編輯、動畫特效計算及即時預覽 | 修改色彩面板、曲線、漸層映射、關鍵影格或特效效果 |
| `editor-animation.js` | 動圖影格管理、影格匯入與解碼、影格縮圖、影格時間、素材／片段管理、時間軸、圖層與合成預覽，以及 IndexedDB 自動暫存 | 修改 GIF／動圖編輯、影格管理、時間軸、素材片段、合成或自動暫存 |
| `trpg-database-bridge.js` | 與外部 TRPG 角色網站透過 `postMessage` 溝通：接收網站傳入的圖片、通知編輯器就緒、將輸出結果傳回網站，並建立「送回網站」按鈕 | 修改 TRPG 網站與編輯器之間的資料接收、傳送或訊息格式 |
| `README.md` | 專案架構與維護索引 | 查找功能應該修改哪個檔案 |

> 功能可能會跨檔案合作。例如，特效的設定與計算主要在 `editor-effects.js`，但實際輸出時會由 `editor-export.js` 的輸出流程呼叫相關處理。因此，修改跨流程功能時，可能需要同時查看兩個檔案。

## 三、JavaScript 載入順序

目前 `index.html` 使用以下順序載入 JavaScript：

```html
<script src="editor-core.js"></script>
<script src="editor-tools.js"></script>
<script src="editor-export.js"></script>
<script src="editor-effects.js"></script>
<script src="editor-animation.js"></script>
<script src="trpg-database-bridge.js"></script>
```

**請保留這個順序。** 各檔案不是完全獨立的模組，後載入的檔案會使用前面檔案建立的共用狀態、函式或 DOM 元素。例如：

- `editor-tools.js` 會使用核心檔案提供的共用狀態與去背設定。
- `editor-export.js` 會使用編輯器的影格與畫面資料。
- `editor-effects.js` 會使用編輯器的影格資料，並與輸出流程配合。
- `editor-animation.js` 會使用核心、工具、輸出與特效相關功能。
- `trpg-database-bridge.js` 會使用動圖／素材管理與輸出結果相關的全域資料及函式。

如果新增或調整載入順序，請確認所有依賴都已經先建立，並測試一般單獨開啟及由 TRPG 網站開啟的情況。

## 四、常見修改位置速查

| 想修改的項目 | 優先查看 |
|---|---|
| 網頁排版、顏色、按鈕或欄位 | `index.html` |
| 去背演算法、去背速度或去背結果 | `editor-core.js` |
| 筆刷、橡皮擦、魔術棒、吸色 | `editor-tools.js` |
| 復原／重做、裁切操作 | `editor-tools.js` |
| PNG／GIF／APNG／WebP 輸出 | `editor-export.js` |
| 輸出品質、輸出尺寸、容量限制 | `editor-export.js` |
| 色彩調整、曲線、漸層映射 | `editor-effects.js` |
| 關鍵影格、旋轉／縮放等動畫特效 | `editor-effects.js` |
| 動圖影格新增、刪除、排序、時間 | `editor-animation.js` |
| 時間軸、素材片段、圖層、合成預覽 | `editor-animation.js` |
| 自動暫存與復原上次編輯 | `editor-animation.js` |
| TRPG 網站傳入圖片 | `trpg-database-bridge.js` |
| 「送回網站」及輸出結果傳送 | `trpg-database-bridge.js` |

## 五、維護時注意事項

1. **不要只看檔名就把程式碼任意搬動。** 各檔案仍會共用全域變數、函式與 DOM 元素，移動程式碼可能造成載入時找不到依賴。
2. **新增暫存資料時要檢查自動暫存流程。** 若新增的狀態需要在重新整理後保留，請檢查 `editor-animation.js` 中 IndexedDB 儲存與還原的資料內容，確認新欄位有被一併保存及還原。
3. **修改輸出功能時要測試不同格式。** PNG、GIF、APNG、WebP 的編碼流程不同，不應只測試其中一種格式。
4. **修改 TRPG 連動時要保留訊息來源檢查。** `trpg-database-bridge.js` 會檢查訊息來源與來源網域；不要為了讓傳送成功而直接移除這些檢查。
5. **修改後請至少測試主要操作流程。** 包含直接開啟編輯器、匯入圖片、編輯、復原／重做、輸出，以及由 TRPG 網站開啟後接收與送回圖片。