# Google Cloud Platform

## 2.1.0 正式發布

依遠端最新 tag `google-cloud-platform-2.0.4` 升版，整合本機開發版 2.1.0／2.1.1 的修復，並新增「← 返回」。沒有上一頁時返回目前 Agent System Project。

登入啟動與 callback 轉送改用官方 CLI 映像內建 Python 的完整路徑；程序提前結束會回報 `GCP_LOGIN_PROCESS_FAILED`，不再誤報網址逾時。

### 登入與 Project 設定

- 使用 Google 帳戶登入會開啟共用 Browser Remote；確認 CLI 登入完成後自動關閉本次視窗，顯示「已成功登入 Google Cloud」。
- GCP Project 設定僅在登入成功後顯示。可從帳號可存取的 Projects 選擇，或輸入 Project ID；儲存前確認可存取該 Project，並持久保存為 CLI 預設。
- 新宿主使用 Backend 管理的短生命週期 CLI 容器，透過 `registerBrowserOAuthSession` 綁定回呼；不再依賴已停用的固定 main OpenCode 容器。資料位於 Backend Extension volume 的 `google-cloud-platform/projects/<Agent System Project>/gcloud`；這裡的登入與選擇供 Backend CLI 使用，不會自動複製到 SSH Project Runtime。
- 宿主需提供通用 Browser OAuth session 能力，並先準備官方 CLI 映像：`docker pull gcr.io/google.com/cloudsdktool/google-cloud-cli:558.0.0-stable`。可用 `GCP_CLI_RUNTIME_IMAGE` 覆寫映像。
- 真實 Google OAuth 由使用者手動完成；歷史 runtime 安裝說明與舊登入實作保留供舊宿主使用。

## 歷史版本

`2.0.4` 將套件安裝與 runtime readiness 分開：缺少 gcloud 時仍可完成套件安裝，狀態與登入入口會明確提示準備 CLI，不再因前置檢查讓宿主安裝交易停在 `outcome-unknown`。`2.0.3` 將 CLI wrapper、專案選擇器、安裝器與 runtime 整合測試完整移入本套件。宿主 image 不預裝 gcloud，請依 [`runtime 安裝說明`](source/runtime/README.md) 安裝。升級清理政策由 manifest metadata 宣告；歷史失敗交易須確認回滾與副作用後再恢復。

宿主整合驗證：設定 `AGENT_SYSTEM_BACKEND_ROOT` 為主 repo 的 `backend` 絕對路徑後執行 `npm run test:gcp-host`；需可執行 Docker Compose CLI，測試僅解析設定，不啟動容器。

Project-scoped `gcloud` Extension 套件。`2.0.2` 使用通用 Extension data volume，GCP 設定位於 `extensions/google-cloud-platform/projects/<project>`，並由 main/workflow-test runtime 共用；保留 Extension 登入介面並移除 `gcloud_cli` Plugin Tool，一般 gcloud 操作改由 shell 執行。舊登入資料不遷移，使用者需重新登入。真實 Google OAuth 由使用者手動驗證，自動測試只驗證合成串接。歷史 `2.0.0`、`2.0.1` Releases 保持不變；精確來源快照見 [`source.json`](source.json)。
