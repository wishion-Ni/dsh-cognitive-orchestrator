
# DCO-006 — Disposable offline host test plan

The task uses a unique empty temporary workspace and a separate empty state/profile root beneath it. Existing DSH state and production profiles are neither read nor modified. The installed DSH application is read only. No component is installed, updated or copied from a third party into the project.

Before loading any host plugin or executing any host loop, the test launcher starts the installed Electron executable as Node with a fresh, explicit environment, redirects HOME, USERPROFILE, APPDATA, LOCALAPPDATA, TEMP, TMP and DSH_HOME to the disposable root, disables telemetry, and preloads a network/process-spawn denial guard. The guard rejects socket, DNS, HTTP(S), TLS, UDP, fetch and subprocess entry points before any requested host modules are imported. The composition registers only a scripted local model adapter and uses a synthetic DCO provider; the separate native comparison may register that mock provider only; actual account, key, Claude, DeepSeek, web, MCP, telemetry and production profile modules must not be loaded. A guard self-test must fail closed before further host execution. Merely observing zero requests afterwards is not the safety control.

The guard is test-process containment, not an OS sandbox or proof about real DSH/provider isolation. If a test cannot safely use this constrained composition, leave the test blocked. Report actual observed results and unknowns, not simulated host success.

Rollback: dispose all Cordis fibers and processes; verify every existing ancestor and the exact task-created directory are not reparse points; refuse cleanup if any descendant is a reparse point; then remove only that exact root using the operator's native filesystem tools. Do not delete production paths or pre-existing folders. No background service or persistent profile is needed. The temporary source checkout can be retained for debugging; only sanitized project artifacts and evidence may be committed.
