"""Validate canonical task registry and optionally regenerate STATUS.md. Stdlib only."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {"ready", "blocked", "in_progress", "review_ready", "accepted", "failed"}


def load_validate():
    data = json.loads((ROOT / "tasks/registry.json").read_text(encoding="utf-8"))
    tasks = data["tasks"]
    ids = [t["id"] for t in tasks]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate task ID")
    by_id = {t["id"]: t for t in tasks}
    for t in tasks:
        if t["status"] not in ALLOWED:
            raise ValueError(f"Invalid status: {t['id']}")
        if not t["acceptance"] or not (ROOT / t["spec"]).is_file():
            raise ValueError(f"Missing spec or acceptance: {t['id']}")
        for dep in t["depends_on"]:
            if dep not in by_id or dep == t["id"]:
                raise ValueError(f"Invalid dependency: {t['id']} -> {dep}")
            if t["status"] in {"ready", "in_progress", "review_ready", "accepted"} and by_id[dep]["status"] != "accepted":
                raise ValueError(f"Unaccepted dependency: {t['id']} -> {dep}")
        if t["status"] in {"review_ready", "accepted"} and not t["evidence"]:
            raise ValueError(f"Missing evidence reference: {t['id']}")
        if t["status"] == "accepted" and not t.get("review"):
            raise ValueError(f"Missing acceptance review: {t['id']}")
    visiting, done = set(), set()
    def visit(tid):
        if tid in visiting:
            raise ValueError(f"Dependency cycle: {tid}")
        if tid in done:
            return
        visiting.add(tid)
        for dep in by_id[tid]["depends_on"]:
            visit(dep)
        visiting.remove(tid)
        done.add(tid)
    for tid in ids:
        visit(tid)
    return tasks


def render(tasks):
    lines = ["# DCO status", "", "Generated from `tasks/registry.json`. This is not a second task registry.", "", "| Task | Phase | Title | Status | Dependencies |", "|---|---|---|---|---|"]
    for t in tasks:
        lines.append(f"| {t['id']} | {t['phase']} | {t['title']} | {t['status']} | {', '.join(t['depends_on']) or '—'} |")
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write-status", action="store_true")
    args = parser.parse_args()
    tasks = load_validate()
    expected = render(tasks)
    status = ROOT / "STATUS.md"
    if args.write_status:
        status.write_text(expected, encoding="utf-8")
    elif not status.exists() or status.read_text(encoding="utf-8") != expected:
        raise SystemExit("STATUS.md stale; rerun with --write-status")
    print(f"OK: {len(tasks)} tasks; registry and STATUS consistent")


if __name__ == "__main__":
    main()
