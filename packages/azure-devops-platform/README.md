# Azure DevOps Platform

## 4.1.1：修正發布驗證版本

發布驗證使用目前的 4.1.1 套件，避免誤與歷史 4.0.0 套件比較。4.1.0 tag 的 CI 未完成發布。

## 4.1.0：正式發布（以前一個遠端 tag 4.0.0 為基準）

整合 Service Hooks、事件 JSON 文字處理、通用 Browser Remote SSO、POST callback、登入後自動關閉視窗及返回按鈕。以下 4.5.x／4.6.x 為本機開發階段紀錄，未作為遠端發布版本。

## 本機開發紀錄 4.6.2：登入成功自動關閉視窗

- 自動輪詢或手動重新檢查確認登入成功後，立即關閉此次登入開啟的 Browser Remote 視窗，再載入 Projects。

## 4.6.1：Microsoft SSO form_post callback

- 通用 Browser Remote、Backend 與 Azure CLI callback 支援 POST 表單回傳，避免 Microsoft 登入完成後出現 `Method Not Allowed`。
- 登入回傳參數保留在 request body，並沿用原始登入 session 的 state、有效期限與單次處理限制。
- 需同步部署支援 POST callback 的 Backend 與 Browser Remote 映像。

## 4.6.0：Backend SSO 使用通用 Browser Remote

登入入口改為 `sso/login`，不依賴 OpenCode／Project Runtime 容器。Azure CLI 登入程序由 backend 管理的專用容器執行，使用 backend 的 Extension 資料卷（只掛載 `extensions` subpath）及共用服務網路。Project 的 `.azure` 路徑與既有登入資料保留。

維持 Microsoft Entra 自動跳轉登入，不使用裝置碼。通用 `browser-remote` 開啟 Microsoft 登入頁並接收 loopback callback；宿主依 Browser Remote 登記的 session/state/port/path，將 callback 轉交該 Extension、Project 綁定的原始 CLI 容器。Callback 一次性、具期限；登出、取消或套件卸載時撤銷綁定。Project Runtime 停止不影響 backend SSO。

需要新版宿主的 `registerBrowserOAuthSession` / `cancelBrowserOAuthSession` 能力，以及 `agent-system-extensions/azure-devops-cli-runtime:browser-remote-20261201` 映像。建置：在此套件目錄執行 `docker build -f runtime/Dockerfile -t agent-system-extensions/azure-devops-cli-runtime:browser-remote-20261201 .`。可用 `AZURE_DEVOPS_CLI_RUNTIME_IMAGE` 指定已建置映像，`BROWSER_REMOTE_BASE_URL` 指向通用瀏覽器控制服務。

## 4.5.1：test Project 驗看版本

保留 JSON 轉文字、個別 Agent／群組 Hook 配置與正式事件的新 Session 派送。此版交付採下方連線驗收流程，不向真實 Agent 發送測試事件。

## 現行連線驗收方式

Live 驗收只讀取 Tunnel 狀態及 Hook 目標配置，並對公開入口送出無事件內容的 GET，確認收到入口拒絕非 POST 的 405。**不送出合成事件、不修改規則、不建立 Session、不呼叫 Agent 或要求回覆。** Agent 派送與 Session 建立行為只在本機 fixture 測試。這能確認連線及配置，不代表已實際執行 Agent。

命令：設定 `HOOK_LIVE=1` 與 `HOOK_LIVE_PROJECT` 後執行 `npx playwright test --config=playwright.azure-hooks-live.config.ts --grep "connectivity"`。下方較早版本的送訊息驗收紀錄僅為歷史資料，對應測試流程已退役。

## 4.5.0：Webhook JSON 轉為事件文字

所有 Hook 在交付 Agent 前，先以本機確定性轉換整理為欄位文字。工作項目變更顯示變更前／後，陣列以項次列出，巢狀欄位以縮排保留關係；未知事件同樣處理，不限定 eventType。摘要優先使用 text，其次 markdown、html，避免重複三種格式；HTML 描述移除標籤並保留超連結。Agent 不再收到 JSON 序列化內容。

保留使用者處理指示及外部資料標示。文字內容限制約 14,000 字元、300 個欄位、20 層深度，截短時明確標示；原始 JSON 繼續保存於接收紀錄。此轉換不呼叫模型或額外 Azure API。驗證只使用本機測試與模擬 dispatch，不向真實 Agent 發送測試事件。

## 4.4.0：選目標即可配置，事件抵達時開新 Session

頁面自動載入目標與 Tunnel 狀態；選群組、個人 Agent 或 Workspace Main，勾事件、填指示後新增，系統保存配置並啟動共用 Hook Tunnel。登入／預設設定、舊版入口及自訂事件收進可展開的進階區。個人 Agent 無需先加入一般群組；沿用宿主的個人對話與隔離 Runtime 模型。

**新 Session 在 Webhook 觸發時建立，不是在配置時建立，也不用使用者先建立或選擇 Session。** 每個新事件／規則各自開一個 session，群組依原協作規則討論，個人 Agent 只交給該 Profile。相同事件重送沿用該次派送，成功項目不再執行。Workspace Main 使用 Runtime 預設模型與 Agent；既有綁定對話的規則僅沿用該對話設定，新訊息送到全新 session。需搭配支援 group/profile 目標與 session 建立的宿主 backend。

群組 Session 建立接受持久化 `requestID`，重送或 backend 重啟仍回傳同一 Session；訊息沿用既有 requestID 去重。Workspace 以派送識別標記的 Session 與訊息恢復未完成派送。Hook 派送結果保存新 Session ID，`sent` 表示已交付訊息，不代表模型已完成工作。

2026-12-01 已部署 STG `test`，backend `dwf-55dd942daeafb7ff`。真實 Cloudflare 驗收向 Workspace Main、個人 Agent、群組各發送兩個合成事件，確認每個目標產生兩個不同 Session，第二個事件不寫入第一個 Session，重送回覆 duplicate；測試後恢復原 Hook 配置。新增配置會沿用已連線或啟動中的 Tunnel，不會為每個目標重啟 Tunnel。

命令：設定 `HOOK_LIVE=1`、`HOOK_LIVE_PROJECT`、`HOOK_LIVE_BOT_TARGET=profile:<id>`、`HOOK_LIVE_GROUP_TARGET=group:<id>` 後執行 `npx playwright test --config=playwright.azure-hooks-live.config.ts --grep "creates new sessions"`。成功影片：`test-results/azure-hooks-live-2026-12-01T04-50-44-780Z/hooks-live-live-Cloudflare-356e8--individual-Agent-and-group/video.webm`（4,494,325 bytes），已遮蔽接收金鑰。此驗收從測試端送出 Azure 格式事件，未替使用者建立 Azure DevOps 訂閱，也不代表模型工作完成。

## 4.3.0：個別 Agent Bot／Workspace Main 的獨立 Hook

同一 Project 仍共用 SSHDeck 的一條 Cloudflare Tunnel。先選派送目標，再勾選多種事件、填寫處理指示並新增配置；每條新配置有獨立接收金鑰與專屬 URL，請貼到該目標的 Azure DevOps 訂閱。即使兩個 Bot 訂閱相同事件，呼叫 A 的 URL 也不會派送給 B。

可編輯每條配置的事件與指示、停用或刪除。編輯保留 URL，目標不可變更；另一個目標需新增配置。停用入口回覆 410，刪除後原金鑰回覆 401。同一 Azure 事件分別送至兩個入口時，去重與失敗重試各自獨立。舊版共用入口規則保留；編輯儲存後轉成獨立入口，需更新 Azure DevOps 訂閱 URL。Project 共用 URL 不派送至獨立配置。

驗收：`npx playwright test --config=playwright.azure-hooks.config.ts` 使用真實 HTTP、套件 backend 與持久儲存；Tunnel discovery 和 Agent dispatch 使用 fixture，驗證同源不同入口、不混送、編輯、事件篩選與停用。外網驗收測試另見 `hooks-live.spec.ts`。

## 4.2.0：多事件規則與捲動介面

Hook 事件改為可搜尋、多選的清單，支援「全選目前結果」、清除、萬用 `*` 與自訂 eventType。一次選取的事件共用派送目標及處理指示；每個事件對同一規則只派送一次。舊版單一 `eventType` 規則仍可讀取。面板及事件清單各自支援滑鼠滾輪，不需縮小瀏覽器。

內建 38 種已核對 Microsoft Learn 的事件；登入及保存 Organization 後，可按「從組織同步完整事件清單」，透過官方 Publishers API 取得該組織的 `supportedEvents`，包含組織可用的新事件。同步使用既有 Azure CLI runtime／登入設定，失敗時保留上次清單與選取內容。內建清單不宣稱涵蓋新版 SARIF、Advanced Security validity 等未公開 eventType 的事件。

來源（2026-12-01 核對）：[事件文件](https://learn.microsoft.com/en-us/azure/devops/service-hooks/events?view=azure-devops)、[Publishers API](https://learn.microsoft.com/en-us/rest/api/azure/devops/hooks/publishers/list?view=azure-devops-rest-7.1)。`hooks/catalog` 提供快取清單，`refresh: true` 從已設定的 Organization 更新。

此處多選設定的是接收後的派送規則；Azure DevOps 端仍需為各事件建立 Service Hook 訂閱，可共用相同完整 Webhook URL。

## 4.1.0：Project Service Hooks 接收入口

保留 Organization、Project 與 Microsoft Entra SSO。新增 Service Hooks 卡片：啟動 Project Hook Tunnel、取得完整 Webhook URL、更新接收紀錄及重設接收金鑰。Azure DevOps 訂閱由使用者自行配置。

1. 宿主 backend 與 Project Runtime 必須包含 Hook ingress 支援。既有 Runtime 固定其映像版本，僅更新 backend 不會更新既有 Runtime；不支援的 Runtime 會回報 `PROJECT_RUNTIME_HOOK_UPGRADE_REQUIRED`。
2. 在此 Extension 的 Service Hooks 卡片按「啟動 Hook Tunnel」。這會將目前 Project 的 Quick Tunnel 目的埠改為 `4099`；若原本使用 Tunnel 發布其他應用 Port，該用途會被取代。
3. 按「更新 Hook 狀態」，複製完整 `https://<name>.trycloudflare.com/hooks/azure-devops-platform/<key>`。
4. Azure DevOps → Project Settings → Service Hooks → Web Hooks，選擇事件與篩選條件。Action 選 Post via HTTP，貼入完整 URL。無需 Basic Auth，不勾選 Accept untrusted SSL certificates。
5. 按 Test，再更新此 Extension 的 Hook 狀態，確認接收紀錄。Tunnel 網址改變或重設金鑰後需手動更新 Azure DevOps 訂閱。

接收端不限定 eventType；驗證 `id`、`eventType`、`resource` 及 1 MiB 大小上限，完整事件保留最近 50 筆，最近 1,000 個 ID 用於重送去重。同 ID 不同內容回覆 409。資料保存於 backend 私有 `extension-secrets/azure-devops-hooks/<Agent System Project>.json`，事件不能指定另一個 Agent System Project。

### 依規則派送 Agent Bot／Workspace Main

在「Hook 派送規則」載入目標，選擇此 Project 的 Workspace Main 對話或 Bot 群組成員，填事件種類（例如 `workitem.updated` 或 `*`）及處理指示，再新增規則。Workspace 對話需先建立並選定模型；Bot 必須是群組目前成員。Organization、ADO Project 的來源篩選由 Azure DevOps 訂閱配置。

收到事件時固定符合規則的快照，各目標分別派送；事件資料不能覆寫規則目標與指示。多條規則可以送至不同目標。成功保存並完成派送接受後回覆 202（代表訊息已交付，不代表 Agent 工作完成）。部分派送失敗會保存狀態並回覆 503，Azure DevOps 重送或「重試派送」只補未成功的目標；Bot 使用固定 requestID，Workspace 重試會先查詢帶 delivery 標記的訊息。主機不可達或無法確認結果時不回報成功。每個事件的派送結果顯示於接收紀錄。

Azure DevOps Test 也會觸發符合的規則。可停用或刪除規則。此版本不直接執行 Workflow；Bot 後續使用 Workflow 仍走既有能力與指派模型。

Package backend 的 POST 路由為 `hooks`、`hooks/status`、`hooks/start`、`hooks/rotate`、`hooks/targets`、`hooks/rules`、`hooks/retry`。`hooks` 需接收金鑰的 Bearer header；公開接收入口會從 URL 擷取金鑰並經 Project 私有通道轉送。宿主提供此 Project 的 `host.hookIngress(start)`、`host.hookTargets()` 與 `host.dispatchHook(input)`，套件不自行建立 Cloudflare 容器或自行選擇另一個 Project。

驗證：`node --test packages/azure-devops-platform/tests/*.test.js`、`npm run typecheck:azure-devops`；UI：`npx playwright test --config=playwright.azure-hooks.config.ts`。UI 使用真實套件 backend／HTTP／持久儲存，Cloudflare 網址取得使用測試替身；WebM 位於 `test-results/azure-hooks-*/`。

### 2026-12-01 STG 外網驗收

已在 STG `test` 安裝 4.1.0，升級 Project Runtime 至 `dwf-2fb4213d47259965`，保留原 Runtime ID 與兩個資料卷。SSHDeck 同一條 Project Tunnel 的目的埠為 4099。

`HOOK_LIVE=1` 搭配 `HOOK_LIVE_PROJECT`、`HOOK_LIVE_WORKSPACE_TARGET`、`HOOK_LIVE_BOT_TARGET`，執行 `npx playwright test --config=playwright.azure-hooks-live.config.ts`。此測試使用真實 STG UI／backend、公開 Cloudflare URL、SSH Runtime 與兩種對話 API；從測試端發送合成 Azure DevOps 格式事件，不代表已替使用者建立 Azure DevOps 訂閱。

通過影片：`test-results/azure-hooks-live-2026-12-01T03-44-51-317Z/hooks-live-live-Cloudflare-ea5ed-Main-and-the-configured-Bot/video.webm`（561,265 bytes）。錄影遮蔽正式接收金鑰；驗收結束恢復原規則。驗收確認 Workspace Main 與 PR Bot 對話均收到事件；PR Bot 後續執行因既有模型免費額度耗盡而暫停，不將訊息送達視為 Agent 工作完成。實際 Azure DevOps 訂閱仍由使用者配置並按 Test。

## 4.0.0：Agent 直接使用 shell

移除 `azure_devops_cli` Tool／Plugin 與 `run-cli` backend 入口。Agent 從 managed Project 工作目錄直接執行 `az`，支援 `az devops`、`az repos`、`az boards` 及完整 Azure CLI 命令群組。

前端維持 Organization、Project、SSO；main 與 workflow-test 共用既有 Project profile。前端設定同步成官方 CLI defaults，SSO 的 tenant 與 MSA 修正保留。請依 [`source/runtime/README.md`](source/runtime/README.md) 在兩個 runtime 執行安裝器，與 gcloud 的手動安裝方式相同。

升級 metadata 會退役原 Plugin 及 Tool，不刪除登入資料。下方章節為歷史版本說明。

## 3.0.2：修正 Microsoft 個人帳號 guest 的 TF400813

已確認正確租戶及有效 token 仍可能被官方 SDK 的 `X-VSS-ForceMsaPassThrough: true` 解讀為另一個 MSA 使用者。獨立 runtime image 的固定版本相容性修補關閉此預設，保留 Entra 租戶身分。部署需重新建置 [`runtime/`](runtime/README.md) image；不需刪除登入資料或重新登入。

## 3.0.1：依 Organization 選擇登入租戶

從 Azure DevOps challenge 讀取 `X-VSS-ResourceTenant`，瀏覽器登入指定 `az login --tenant`。已登入其他租戶時，前端顯示租戶不符並允許重新登入，不再只因取得任意租戶 token 就判定登入成功。無法辨識租戶時提供明確錯誤。

Project-scoped Azure DevOps Extension 套件。`2.0.0` 首版依 [`source.json`](source.json) 記錄的 source tree 重建；backend、frontend、Project 設定、Plugin、Tools、Skills 與退役 MCP context migration 均由套件負責。

## 3.0.0：官方 CLI 與瀏覽器 SSO

前端保留 Organization、Project 與 Microsoft Entra SSO。舊工具與專用 Skill 退役，Agent 使用 `azure_devops_cli` 傳入 `az devops` 後的 argv；`invoke` 可使用帳號在該 Organization 的權限。Project 是預設 context，不是權限邊界。

部署前先依 [`runtime/README.md`](runtime/README.md) 建置獨立 CLI image（Azure CLI 2.93.0、azure-devops 1.0.11）。CLI 不依賴 backend／OpenCode image 內的安裝；登入由共用瀏覽器完成，設定保存在 Project 專屬目錄，既有設定與秘密儲存不刪除。

宿主安裝交易會同步 Plugin 到 main 與 workflow-test，兩邊使用同一 Project 設定與 CLI backend。需要支援 backend hooks 及 `retirePreviousPluginContributions` 的宿主。獨立測試使用 `npm test`，Plugin 型別檢查使用 `npm run typecheck:azure-devops`。

以下為 2.x 歷史說明；`policy/` 與舊 `host-tests/` 僅記錄原工具行為，不包含於 3.0.0 封裝。

## 2.0.2：完成來源與政策拆分

- `policy/` 唯一維護原宿主的參數政策、context 驗證與工具 request 解析。
- `backend-module.ts` 將政策與 backend 組合；builder 使用 esbuild 產生自包含的 archive `backend/entry.js`，可由宿主的 data URL loader 載入。
- 套件匯出 `prepareRequest`、`normalizeSettings`、`runtimeContext` 通用 hooks。需搭配支援這些 hooks 的 Agent System 宿主；舊宿主仍可使用既有工具路徑。
- 主 repo 舊有 Azure DevOps 測試完整移至 `host-tests/`；GitLab 對應測試移至該套件 `host-tests/`，以既有外部版本為準更新預期。

在此 repo 執行跨 repo 整合驗證：

```powershell
$env:AGENT_SYSTEM_BACKEND_ROOT = "C:\path\agent-system\backend"
npm run test:host
```

需先安裝兩個 repo 的 npm 相依套件，並準備宿主既有 Default Workflow build assets。
Runner 在暫存目錄組裝實際候選 archive 內容，連接指定宿主的 source，保留原有案例的相對路徑，
測試後清除。產品程式與 `.aicxt` 不依賴該測試路徑；`npm test` 的獨立套件測試不需宿主。

## 2.0.1：使用者手動安裝 Azure CLI

Azure CLI 固定版本及手動安裝入口改由本擴充套件管理，位於 [`source/runtime/`](source/runtime/README.md)，並隨 `.aicxt` 發布。套件安裝或啟動不會自動下載 Azure CLI；使用者依說明自行下載並執行腳本。

可下載此版本的安裝腳本與版本檔：

- [install-azure-cli-runtime.sh](https://raw.githubusercontent.com/bojii-custom-harness/agent-system-extensions/azure-devops-platform-2.0.1/packages/azure-devops-platform/source/runtime/install-azure-cli-runtime.sh)
- [azure-cli-versions.env](https://raw.githubusercontent.com/bojii-custom-harness/agent-system-extensions/azure-devops-platform-2.0.1/packages/azure-devops-platform/source/runtime/azure-cli-versions.env)

兩個檔案放在同一目錄後，依 runtime README 在實際需要 CLI 的環境手動安裝。
