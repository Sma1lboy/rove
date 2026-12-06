"""Real Mandarin-English code-switched speech for `bench.py --recordings`: clips from ASCEND (HKUST,
CC BY-SA 4.0), every English word marked as a term. Synthetic `say` voices pronounce English too
cleanly to show Whisper translating it.

  python3 scripts/voice/fetch_ascend.py ~/.cache/rove-voice-bench/ascend
"""

import collections
import json
import re
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

FILLERS = {"uh", "um", "oh", "ok", "okay", "yeah", "eh", "ah"}
PER_SPEAKER = 4
WANT = 40


def rows(split: str, offset: int) -> list[dict]:
    query = urllib.parse.urlencode({
        "dataset": "CAiRE/ASCEND", "config": "main", "split": split, "offset": offset, "length": 100,
        "where": "\"language\"='mixed' AND \"duration\">3 AND \"duration\"<12",
    })
    with urllib.request.urlopen(f"https://datasets-server.huggingface.co/filter?{query}") as res:
        return [r["row"] for r in json.load(res)["rows"]]


def main() -> None:
    out = Path(sys.argv[1]).expanduser()
    out.mkdir(parents=True, exist_ok=True)
    seen: collections.Counter = collections.Counter()
    for split, offset in [("test", 0), ("validation", 0), ("train", 0), ("train", 3000), ("train", 6000)]:
        for row in rows(split, offset):
            text, speaker = row["transcription"], row["original_speaker_id"]
            # Letter-by-letter spellings and [UNK] have no fair reference.
            if sum(seen.values()) >= WANT or seen[speaker] >= PER_SPEAKER or "[UNK]" in text or re.search(r"\b[a-z] [a-z]\b", text):
                continue
            if not any(w.lower() not in FILLERS for w in re.findall(r"[A-Za-z][A-Za-z']+", text)):
                continue
            marked = re.sub(r"[A-Za-z][A-Za-z']+", lambda m: m[0] if m[0].lower() in FILLERS else f"[{m[0]}]", text)
            stem = out / f"ascend{speaker}_{split}{row['id']}"
            raw, _ = urllib.request.urlretrieve(row["audio"][0]["src"])
            subprocess.run(["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1", raw, f"{stem}.wav"], check=True)
            stem.with_suffix(".txt").write_text(marked)
            seen[speaker] += 1
    print(f"{sum(seen.values())} clips from {len(seen)} speakers in {out}")


if __name__ == "__main__":
    main()
