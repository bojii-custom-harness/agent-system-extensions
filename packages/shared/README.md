# Project CLI execution

`project-cli.js` is bundled into each provider's backend entry. The host supplies
`projectRuntime()` (captured Project placement and runtime generation, with
`execute(argv)`) and `readPackageFile(path)` (base64 bytes from this installed
package). No backend Docker socket or CLI image is used by the current production
entry points.

Each provider installs its pinned CLI in the Project container. `/state/extension-runtime/<extension>/config`
persists that provider's credentials and settings independently. Shell wrappers
select the same directory in a dedicated Project runtime. `restore.sh` reinstalls
missing tools before Agent startup after container reconstruction.

Browser Remote stays backend-controlled. The CLI process and localhost OAuth
listener run in the original Project container; callback execution checks its
captured generation. Login metadata is persisted for backend restarts and is
never a credential shared between providers. Existing backend-side credentials
are retained but not automatically copied: sign in again in the new Project scope.

Verification:

```sh
node --test test/project-cli.test.js
# Pass an explicitly disposable container with PROJECT_RUNTIME_ID set:
node scripts/verify-project-cli.mjs extension-cli-acceptance-<unique-id>
```
