# Agent System Extensions 分發 repo

此公開 repo 維護共用 Extension Catalog 契約、精確版本下載器、僅更新 catalog 的 CLI，以及發布自動化。五套正式 Extension 的 source、專屬測試、builder 與發布產物位於 `packages/`；各 Extension 獨立演進版本，GCP runtime 更新版為 `2.0.2`，既有 `2.0.0`、`2.0.1` Releases 保持不變。

## Release 契約

- Extension release tag 格式固定為 `<extensionId>-<SemVer>`，例如 `gitlab-2.1.0-dev.1`。Tag、`.aicxt` 根目錄 `extension.json` 的身分／版本，以及 Release prerelease 標記必須一致。
- 每個 Release 恰有一個名為 `<tag>.aicxt` 的套件 asset，例如 `gitlab-2.1.0-dev.1.aicxt`。Workflow 會驗證 ZIP archive 與 manifest、保留既有 asset 位元組，並匿名讀回確認大小與 SHA-256。
- Stable SemVer 對應 `stable`；SemVer prerelease 對應 `dev`，且 GitHub Release 必須標記為 prerelease。Build metadata 不改變 channel。
- `catalog.json` 採 schema v1（`packages/cli/schemas/catalog-v1.schema.json`）。每筆項目固定 `id`、`version`、`channel`、tag、公開 asset URL、SHA-256、大小、host 相容性與套件 metadata。Catalog 選版不使用 repo-wide `latest`。
- Catalog 更新只會累加，不移除舊版本。GitHub Contents API 寫入會附上目前檔案 SHA；併發衝突時，job 重新讀取最新 catalog，與已發布 Release 合併後重試。同一 `id`／version 的 metadata 衝突會直接失敗，不覆寫已發布身分。
- `synthetic-` ID namespace 專供分發測試。公開 workflow 會在測試 Release 附加 `synthetic-catalog.json` 供匿名驗證，但不會寫入正式 `catalog.json`。
- CLI 使用 `cli/v<version>` tag 發布零相依 npm `.tgz`。套件只作為 GitHub Release asset 發布，不會上傳 npm registry。

## CLI 使用（Node.js 24+）

### 精確版本套件下載

```powershell
npx --yes --package="https://github.com/bojii-custom-harness/agent-system-extensions/releases/download/cli/v1.1.0/agent-system-extension-distribution-cli-1.1.0.tgz" -- aicxt-download --id gitlab --channel stable --version 2.0.0 --output gitlab-2.0.0.aicxt
```

此命令只下載 catalog 指定的精確項目，並在寫入目的檔前驗證位元組。版本不存在或 hash 不符時會失敗，不會 fallback 到 `latest`。如需指定其他 catalog 來源，使用 `--catalog <url>`。

### 僅更新 catalog

```powershell
npx --yes --package="https://github.com/bojii-custom-harness/agent-system-extensions/releases/download/cli/v1.1.0/agent-system-extension-distribution-cli-1.1.0.tgz" -- extension-catalog latest --output .\catalog.json
```

此命令取得並驗證目前完整的公開 `catalog.json`；`latest` 指 Catalog 的最新完整 JSON，不會選取或下載任何 Extension 版本。既有的 `extension-catalog --output ...` 語法仍相容；不會下載 `.aicxt` asset，也不會安裝或切換 Extension。未指定 `--output` 時，通過驗證的 JSON 會輸出至 stdout。

### 本機安裝

```powershell
Invoke-WebRequest "https://github.com/bojii-custom-harness/agent-system-extensions/releases/download/cli/v1.1.0/agent-system-extension-distribution-cli-1.1.0.tgz" -OutFile .\agent-system-extension-distribution-cli-1.1.0.tgz
npm install --global .\agent-system-extension-distribution-cli-1.1.0.tgz
aicxt-download --help
extension-catalog latest --help
```

Linux 請使用 `curl -fL <release-asset-url> -o agent-system-extension-distribution-cli-1.1.0.tgz` 下載，再執行 `npm install --global ./agent-system-extension-distribution-cli-1.1.0.tgz`。

## 維護者流程

- 使用 Node 24 執行 `npm ci` 與 `npm test`；GCP release 另執行 `npm run test:gcp-ui`，使用合成 API／瀏覽器狀態，不進行真實 Google OAuth。
- `npm run fixture:build` 可確定性地重建保留的 synthetic `.aicxt`；`npm run fixture:verify` 驗證已追蹤 archive 可重現。
- `npm run extensions:build` 會從五套 `packages/<extensionId>/source/` 重建各自版本的穩定 ZIP、更新 manifest integrity，並產生含來源 revision／tree、正式 tag、asset 大小與 SHA-256 的 `build-info.json`；`npm run extensions:verify` 只驗證、不寫入。
- XMind 專屬 builder 將 `builder-tools/` 內的 converter／editor 內嵌到 Workflow 資產；生成內容只寫入 builder 的隔離暫存目錄，不改寫 source。
- 發布 Extension 時，先將已驗證的 `.aicxt` 放在 `packages/<extensionId>/<extensionId>-<SemVer>.aicxt`，再推送完全相符的 tag。Release workflow 會建立不可變 Release 並更新完整 catalog。
- 發布 CLI 時推送 `cli/v<package-version>`。Workflow 會打包並附加 `.tgz`；不執行 `npm publish`。
