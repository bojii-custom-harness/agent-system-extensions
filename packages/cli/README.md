# Extension 分發 CLI

此 Node.js 24 LTS CLI 套件提供兩個職責分離的命令：

- `aicxt-download`：依精確的 `id`／`channel`／`version` 下載 catalog 指定 asset，寫入目的檔前驗證位元組大小與 SHA-256。
- `extension-catalog [latest]`：取得並驗證最新完整的公開 `catalog.json`；`latest` 是明確的目錄選擇語法，不代表套件版本選取；不下載或安裝 `.aicxt` asset。

兩個命令均無相依套件，並以預先建置的 npm tarball 附加於 `bojii-custom-harness/agent-system-extensions` 的 GitHub Release `cli/v<version>`。

`extension-catalog --output <file>` 既有語法仍可使用；也可寫成 `extension-catalog latest --output <file>`。兩種寫法都取得同一份目前完整 Catalog。只有 `aicxt-download` 下載 Extension，且必須指定精確的 `id`、channel 與 SemVer。
