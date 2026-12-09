# DCO cooperative skill: native loading and installation

Status: SELF-005 implementation, prepared for independent review. The repository
does not install this skill into the live desktop profile and does not enable,
renew, or approve anything.

## What it is

`skills/dco-cooperative/SKILL.md` is the production cognitive-collaboration
skill. It tells the coordinator when Fast Path is enough, when a genuine
public-safe bottleneck may justify one `dco_consult` proposal, how to compress
the request, how to treat the returned candidate, and how to handle
`unavailable`, `declined`, `expired`, `cancelled`, `unknown`, and `completed`.

It is not the synthetic `dco_delegate` skill under `skills/dco/`. That skill
belongs to the offline/synthetic profile and must not be used for production
consultation.

The skill grants no execution, disclosure, or configuration authority. Every
real consultation still requires the native per-call human approval, and the
skill cannot enable or renew Daily. The cooperative tool returns a structured
`dispatchStarted` flag: `unavailable`, `declined`, `expired`, and pre-dispatch
`cancelled` are non-execution outcomes; `unknown` means a dispatch may have
occurred and must never be described as “not executed.”

## Native loading mechanism (DSH 0.2.2-rc.5)

DSH mounts `@deepseek-ai/dsh-skill` and `@deepseek-ai/dsh-skill-filesystem` in
the base bundle. The filesystem provider discovers a skill as either
`<root>/<name>/SKILL.md` or `<root>/<name>.md`, one level deep, and reads its
YAML frontmatter (`name`, `description`, optional invocation flags). The
default roots, in priority order, are:

| Rank | Source | Path |
|---|---|---|
| 100 | project | `<projectRoot>/.dsh/skills` |
| 200 | project | `<projectRoot>/.agents/skills` |
| 300 | custom | configured `customSkillDirs` |
| 400 | user | `<dshHome>/skills` |
| 500 | user | `<agentsHome>/skills` |
| 600 | bundled | configured `bundledSkillDir` |

`<projectRoot>` is the nearest ancestor containing `.git`; `<dshHome>` is
`$DSH_HOME` or `~/.dsh`. For an ordinary desktop session, the user root is the
natural home because it is discovered in every workspace without changing the
profile or starting another server.

## Recommended installation (owner-driven)

Preview first:

```powershell
pwsh -NoProfile -File scripts/install-cooperative-skill.ps1 -WhatIf
```

Install as a directory junction into the native user root:

```powershell
pwsh -NoProfile -File scripts/install-cooperative-skill.ps1
```

The default target is `%USERPROFILE%\.dsh\skills\dco-cooperative`. A junction
keeps the installed skill tied to the reviewed checkout; use `-Mode Copy` if
junctions are unavailable. `-Force` replaces an existing target. The script
does not modify `package.json`, `cordis.patch.yml`, Daily state, or the
canonical ledger.

On a host without `pwsh`, run the same script with
`powershell.exe -NoProfile -ExecutionPolicy Bypass -File ...`.

Then open a new desktop session. The skill catalog should list
`dco-cooperative`; loading it returns the current reviewed body. No restart of
the Web GUI or a new server is required.

To remove it, delete the `dco-cooperative` directory or junction under
`<dshHome>\skills`; no profile change is needed.

## Same-name shadowing risk

Discovery priority means a project root or custom directory can shadow the user
root: project `.dsh/skills` (100) and `.agents/skills` (200) win over a
configured custom root (300), which wins over `<dshHome>/skills` (400). A
project or custom skill named `dco-cooperative` would therefore be loaded
instead of the reviewed user-root copy.

Before trusting a session, verify the loaded path and content digest, not only
the skill name:

```powershell
Get-FileHash "$env:USERPROFILE\.dsh\skills\dco-cooperative\SKILL.md" -Algorithm SHA256
Get-FileHash "E:\Development\DCO-SELF-005\skills\dco-cooperative\SKILL.md" -Algorithm SHA256
```

The two digests must match. Also inspect the session's loaded skill body/path in
a new session; if a repository `.dsh/skills/dco-cooperative` or a custom root
exists, remove or rename the shadowing skill explicitly. Do not overwrite a
user's existing skill silently. The install script refuses an existing target
unless the owner passes `-Force`.

## Unified deployment and rollback (prepared, not executed)

The SELF-005 deployment unit is:

- linked bundle `@dco/dsh-daily` from `E:\Development\DCO-SELF-005\bundle\dco-daily`;
- linked bundle `@dco/dsh-coop` from `E:\Development\DCO-SELF-005\bundle\dco-coop`;
- native user skill `<dshHome>\skills\dco-cooperative` pointing at
  `E:\Development\DCO-SELF-005\skills\dco-cooperative`.

Deployment sequence after independent review: back up the desktop profile,
verify no same-name shadowing skill, install/link both SELF-005 bundles, install
the skill with the owner script, start a new session, verify `/dco status` is
off, verify the skill catalog/path/digest, prepare and update the policy with
the newly reviewed implementation digest, then `/dco ready`. It does not
authorize a real consultation.

Rollback: `/dco disable`; remove or replace the skill target; re-link both
bundles to SELF-004; restore the profile manifest backup
(`deployment-backups\20261209-115243-coop`); verify `/dco status` is disabled
and the old policy is active. Never rewrite or migrate the canonical ledger.

## Verification boundaries

- Native discovery and body loading are exercised by the offline native test
  (`tests/dsh-offline/coop-skill.cjs`) with an isolated temporary `DSH_HOME`
  and the installed Electron runtime. It does not touch the live profile.
- The skill's routing quality is not proven by a large model benchmark. Only
  mechanism and policy-following fixtures are asserted; real-task routing still
  needs operational observation.
- The skill cannot be proven to prevent every model mistake. The enforced
  controls remain: the human approval card, `dco_consult`'s policy checks, and
  the canonical ledger fence.

## Production versus synthetic

- Production: `dco_consult` (native cooperative tool) with the human approval
  card and the active Daily policy.
- Synthetic: `dco_delegate` and `skills/dco/`; offline fixtures only, never a
  live provider path.
