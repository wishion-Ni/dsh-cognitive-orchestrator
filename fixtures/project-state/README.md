# Project-state fixtures

`valid/synthetic-project.json` is a fully synthetic state used by
`tests/project-state.test.ts`. It is not a real scientific result.

It covers units and exact conditions, a verified observation, a negative
result, a refuted explanation, an open conflict, a superseded calculation, a
missing-integrity evidence reference, review status, and a blocked task.

Invalid cases are deterministic in-memory mutations of this file (unknown
field, duplicate ID, dangling link, missing conditions, missing evidence,
unsupported verification, digest mismatch, supersession cycle, dependency
cycle, disclosure block, budget overflow). They are created by the tests rather
than stored as many near-duplicate 33 KB files, so the valid fixture remains
the single source of synthetic data.
