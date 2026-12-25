"""Validate rendered Markdown, local references, and Markdown heading fragments."""

import json
import subprocess
from pathlib import Path
from urllib.parse import unquote, urlsplit


def walk(node):
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from walk(value)
    elif isinstance(node, list):
        for value in node:
            yield from walk(value)


root = Path(__file__).resolve().parent.parent
tracked = subprocess.check_output(
    ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "*.md"],
    cwd=root,
)
paths = sorted({root / raw.decode() for raw in tracked.split(b"\0") if raw})
if not paths:
    raise SystemExit("Aucun document Markdown.")
documents = {}
for path in paths:
    document = json.loads(subprocess.check_output(["pandoc", "-f", "gfm", "-t", "json", path]))
    if not document["blocks"]:
        raise SystemExit(f"Document vide : {path.relative_to(root)}")
    documents[path] = list(walk(document["blocks"]))

headings = {
    path: {node["c"][1][0] for node in nodes if node.get("t") == "Header"}
    for path, nodes in documents.items()
}
errors = []
count = 0
for path, nodes in documents.items():
    for node in nodes:
        if node.get("t") not in {"Link", "Image"}:
            continue
        url = node["c"][-1][0]
        target = urlsplit(url)
        if target.scheme or target.netloc:
            continue
        count += 1
        destination = (path.parent / unquote(target.path)).resolve() if target.path else path
        fragment = unquote(target.fragment)
        if (not destination.is_relative_to(root) or not destination.exists() or
                (fragment and destination in headings and fragment not in headings[destination])):
            errors.append(f"{path.relative_to(root)} → {url}")
if errors:
    raise SystemExit("\n".join(errors))
print(f"{len(paths)} documents Markdown, {count} références internes vérifiées.")
