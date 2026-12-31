# 做完先玩 / DoFirst — 內容資產與網頁試玩專案

呢個資料夾係「做完先玩 / DoFirst」嘅 **跨平台內容基地**。所有題庫（11 科 1,100 題）、語言包同美術資產都同程式碼完全分離，日後買咗 Mac mini 之後，可以直接將 `data/`、`i18n/`、`assets/` 拖入 Xcode 專案用，唔使重做。

## 快速入口（直接雙擊即可用）
- 🎮 **電腦試玩 Demo**：雙擊 [demo/index.html](file:///c:/Users/user/OneDrive/桌面/親子APP/demo/index.html)
- 📱 **iPhone／iPad 同 Wi-Fi 試玩**：雙擊 `demo\手機WiFi試玩啟動器.bat`
- 📚 **檢視全部 1,100 題（含 50 張真實國旗）**：雙擊 [data/questions/preview_questions.html](file:///c:/Users/user/OneDrive/桌面/親子APP/data/questions/preview_questions.html)
- 🎨 **檢視角色與寶箱視覺佔位圖**：雙擊 [assets/preview.html](file:///c:/Users/user/OneDrive/桌面/親子APP/assets/preview.html)
- 🔄 **改完題庫或文案後一鍵同步**：雙擊 `demo\更新Demo題庫.bat`
- 📖 **完整操作手冊與日後搬入 Xcode 指南**：[HANDOFF_GUIDE.md](file:///c:/Users/user/OneDrive/桌面/親子APP/HANDOFF_GUIDE.md)

## 資料夾一覽

| 資料夾 | 內容摘要 | 日後搬入 Xcode 對應位置 |
|---|---|---|
| `/data/questions/` | **11 大學科共 1,100 題雙語 JSON**（5 大校內核心科 K1–P5 800 題 ＋ 6 大 Level 2–3 拓展科 300 題）＋ 體藝生活行動卡 ＋ 三級寶箱設定 | Xcode App Bundle 內建題庫 |
| `/i18n/` | `zh-Hant.json`（繁中／廣東話親切風格）、`en.json`（英文）介面語言包 | Xcode 多語系字串資源 |
| `/assets/` | 角色表情／寶箱規格書與佔位圖、V2 皮膚 DLC 清單、18 張生活數學圖解、50 張官方標準全彩國旗 SVG | Xcode `Assets.xcassets` ＋ Lottie 動畫 |
| `/demo/` | 手機比例純網頁試玩 Demo ＋ 一鍵同步＆手機 Wi-Fi 試玩工具 | 前期親子實測驗證用，日後由 SwiftUI 取代 |

## 四個製作階段進度（全數完成！）

- [x] **Step 1**：建立資料夾結構 ＋ 角色與視覺資產規格清單 ＋ 視覺佔位圖
- [x] **Step 2**：撰寫港澳課程標準題庫（擴充至 **11 科 1,100 題＋50 張真實國旗＋體藝行動卡**）＋ 中英語言包
- [x] **Step 3**：製作手機網頁版試玩 Demo（含歲數自動升級、家長算術鎖、三級寶箱抽獎、加速測試工具列）
- [x] **Step 4**：電腦／真手機試玩教學 ＋ 免寫 Code 改題工具 ＋ 日後搬入 Mac Xcode 銜接指南
