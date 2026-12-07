# DCO status

Generated from `tasks/registry.json`. This is not a second task registry.

| Task | Phase | Title | Status | Dependencies |
|---|---|---|---|---|
| DCO-001 | -2 | Project initialization | accepted | — |
| DCO-002 | -1 | Prior art and reuse assessment | accepted | DCO-001 |
| DCO-003 | 0 | Local capability and authorization audit | accepted | DCO-001 |
| DCO-004 | 1 gate | Select MVP architecture | accepted | DCO-002, DCO-003 |
| DCO-005 | 1 implementation | Minimal offline cognitive core | accepted | DCO-004 |
| DCO-006 | 2 host integration | DSH native integration with offline fake provider | accepted | DCO-005 |
| DCO-007 | 3 activation gate | Real provider authorization and safety admission | blocked | DCO-006 |
| DCO-008 | 4 evaluation | Collaboration quality and resource economy benchmark | blocked | DCO-007 |
| DCO-009 | 5 deployment | Personal environment deployment and maintenance | blocked | DCO-008 |
| DCO-010 | Offline collaboration | Offline Cognitive Collaboration MVP | accepted | DCO-005, DCO-006 |
| DCO-011 | Offline collaboration | Cognitive Escalation Protocol and Lean Skill | accepted | DCO-006, DCO-010 |
| DCO-012 | Offline evaluation | Independent Evaluation and Adversarial Benchmark Validation | review_ready | DCO-010, DCO-011 |
