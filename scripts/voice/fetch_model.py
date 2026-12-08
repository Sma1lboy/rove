"""Download the local recognizer once, so the sidecar's first start does not wait on the network.

Run by the bridge's install job (`rove-bridge/src/ops/voice-setup.ts`) after `uv sync --extra local`,
with the model Settings picked as its argument. Prints one progress line per file; writes
`~/.rove/voice/installed.json` when the model is complete, then removes the model it replaced.
A rerun resumes: the Hugging Face cache keeps what already arrived. `--remove` is the uninstall.
"""

from __future__ import annotations

import json
import sys
import time

import engine

MARKER = engine.HOME / "installed.json"


def installed() -> str | None:
    return json.loads(MARKER.read_text()).get("model") if MARKER.exists() else None


def remove(model: str) -> None:
    """Through the hub's own cache API: the weights sit in a blob store the model's directory only links to."""
    from huggingface_hub import scan_cache_dir

    cache = scan_cache_dir()
    revisions = [rev.commit_hash for repo in cache.repos if repo.repo_id == model for rev in repo.revisions]
    if revisions:
        cache.delete_revisions(*revisions).execute()
    print(f"removed {model}", flush=True)


def main() -> None:
    from huggingface_hub import snapshot_download

    before = installed()
    if sys.argv[1:] == ["--remove"]:
        if before:
            remove(before)
        MARKER.unlink(missing_ok=True)
        return
    model = (sys.argv[1:] or [""])[0] or engine.local_model(engine.load_config())
    print(f"downloading {model}", flush=True)
    path = snapshot_download(model)
    engine.HOME.mkdir(parents=True, exist_ok=True)
    MARKER.write_text(json.dumps({"model": model, "path": path, "at": int(time.time())}))
    print(f"installed {model}", flush=True)
    if before and before != model:
        remove(before)


if __name__ == "__main__":
    sys.exit(main())
