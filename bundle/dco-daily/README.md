# DCO daily consultation bundle

This Host-only bundle adds one human command, `/dco`, to an ordinary DSH
profile. It does not add a model-callable tool and does not start a provider
when DSH loads. Daily is off until a validated `policy.json` and a current
`daily.enabled` state exist under the private Daily root.

## Commands

- `/dco consult [--dry-run] [--mode review] [--read] [--input <file>] <task>`
- `/dco status`
- `/dco enable`
- `/dco disable`
- `/dco policy template`
- `/dco policy validate <file>`
- `/dco policy install <file>`

`--input` reads a text file inside the caller's working directory (maximum
8192 bytes per file, 32768 bytes total) and includes only its exact content and
SHA-256 binding. The command builds one grant, budget, request, session/config
binding and argv digest, then runs one Claude process and publishes the parsed
candidate once to the caller's own Session. It never uses a model-selected
executable, model, root or allocation.

## Install (later, separately authorized)

The bundle is a local linked package. Keep the checkout in place and install
the absolute `bundle/dco-daily` directory with DSH `plugin_manager` or
**Plugins** > **Add plugin**. Do not copy the directory away from `src/`; the
entry imports the shared implementation by relative path.

Create the private Daily root before installing a policy. The root must already
be a protected local directory with the same ACL expectations as the Manual
private root:

`%LOCALAPPDATA%\DCO\consult-private\daily`

Then, in a private operator session:

1. `/dco policy template` -> save as a private UTF-8 file, fill every field from
   current evidence, and never place it in the repository.
2. `/dco policy validate <file>` -> check the digest and scope.
3. `/dco policy install <file>` -> create-only installation.
4. `/dco enable` -> bounded current enablement (at most one hour).
5. `/dco consult ...` -> one human-triggered consultation.

## Limits

This MVP is inert-test verified only in this increment. It does not authorize a
real provider call, an install into the desktop profile, a change to the Manual
path, or any widening of the existing economic/configuration/recipient gates.
Claude runs with the fixed no-tools argv. `usage`, `billing`, remote activity
and effects remain unknown; local process exit does not prove remote
quiescence. Unknown, timeout and cancellation outcomes are retained and do not
retry automatically.
