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
skill cannot enable or renew Daily.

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
