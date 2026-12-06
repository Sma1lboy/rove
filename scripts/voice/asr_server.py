"""Dictation endpoint for rove's web client.

The phone records 16 kHz mono PCM, rove-bridge POSTs the WAV here with the text of the
conversation being dictated into, and this process returns the transcript. The recognizer is
local Whisper unless `~/.rove/voice/config.json` names a cloud endpoint (`engine.py`); the
vocabulary is `vocab.py`, sound-alike fixes `phonetic.py`. Everything this process keeps lives
under `~/.rove/voice`.

Run: `uv run --project scripts/voice --extra local scripts/voice/asr_server.py` (or Settings → Voice).
Binds 127.0.0.1 only; the bridge is the one public surface.

  POST /transcribe {wav: hex, session?, conversation?, context?, language?} -> {text, raw, language, ...}
  POST /stream {session, seq, pcm: hex int16, final?, conversation?, context?, language?}
       -> {partial} per chunk, the /transcribe reply at final (live.py)
  GET  /health
  GET  /takes -> {takes}: the last finished takes, newest first, with each stage's text and a streamed
       take's partials (memory only)
  GET  /progress?session=<id> -> {stage: "polishing", text} while that take is being polished, else {}
"""

from __future__ import annotations

import io
import json
import os
import secrets
import sys
import threading
import time
import wave
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from urllib.parse import parse_qs, urlsplit

import numpy as np

import engine
import learn
import live
import phonetic
import polish
import vocab

PORT = int(os.environ.get("ROVE_VOICE_PORT", "8791"))
MIN_AUDIO_SEC = 0.25
SILENCE_RMS = 0.004  # 16-bit speech sits far above this; fan noise and dead mics do not.
MAX_AUDIO_SEC = 240
# Settings → Dev → Voice takes. Words stay in this process: never logged, never written to disk.
_takes: deque[dict[str, Any]] = deque(maxlen=30)
_progress: dict[str, dict[str, str]] = {}

_ready = threading.Event()
_warm_ms: float | None = None
_error: str | None = None
_backend: engine.Backend | None = None
_partial: engine.Backend | None = None
_config: dict[str, Any] = {}


def read_token() -> str:
    """One shared secret so a stray local process cannot drive the microphone path."""
    path = engine.HOME / "token"
    engine.HOME.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text(secrets.token_hex(24))
        path.chmod(0o600)
    return path.read_text().strip()


def decode_wav(data: bytes) -> np.ndarray:
    with wave.open(io.BytesIO(data)) as wav:
        if wav.getnchannels() != 1:
            raise ValueError("expected mono audio")
        width = wav.getsampwidth()
        rate = wav.getframerate()
        frames = wav.readframes(wav.getnframes())
    if width != 2:
        raise ValueError(f"expected 16-bit samples, got {width * 8}-bit")
    if rate != engine.SAMPLE_RATE:
        raise ValueError(f"expected {engine.SAMPLE_RATE} Hz, got {rate}")
    return np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0


def silent(pcm: np.ndarray) -> bool:
    return not len(pcm) or float(np.sqrt(np.mean(np.square(pcm)))) < SILENCE_RMS


def dictate(
    backend: engine.Backend,
    pcm: np.ndarray,
    *,
    conversation: str | None,
    draft: str | None,
    language: str | None,
    config: dict[str, Any],
    final: bool = True,
    trace: dict[str, Any] | None = None,
    on_stage: Callable[[str, str], None] | None = None,
) -> dict[str, Any]:
    """One dictation: rank the vocabulary, recognize, normalize the script, then fix the English:
    stored mishearings first, then whatever lands close to a term the recognizer was given. A final
    take is then cleaned up by a chat model when config.json asks for it (polish.py); a live take's
    partials never are."""
    stored = vocab.load()["terms"]
    terms = vocab.rank(conversation, draft, stored, backend.max_terms)
    # Measured on large-v3: terms in the prompt cost a term when they were not said (68 -> 67 with the
    # conversation's, 68 -> 64 with 15 learned ones) and gain less (70) than using them only to correct
    # (72, and 68 when not said). Cloud recognizers take the prompt without that cost, so they get it by default.
    in_prompt = config.get("promptContext", not isinstance(backend, engine.LocalWhisper))
    hinted = terms if in_prompt else vocab.rank(None, draft, stored, backend.max_terms)
    recognizing = time.monotonic()
    raw, detected = backend.transcribe(pcm, hinted, language)
    recognizer_ms = round((time.monotonic() - recognizing) * 1000)
    stages = [{"stage": "raw", "text": raw}]
    text = raw
    if config.get("simplified", True):
        text = engine.simplified(raw)
        stages.append({"stage": "simplified", "text": text})
    text = vocab.correct(vocab.apply_spoken(text, stored), terms, fuzzy=config.get("fuzzy", True))
    stages.append({"stage": "vocab", "text": text})
    # Bench: +1 to +3 terms when the conversation holds them, no change otherwise (phonetic.py).
    if config.get("phonetic", True):
        text = phonetic.correct(text, terms)
        stages.append({"stage": "phonetic", "text": text})
    out = {"text": text, "raw": raw, "language": detected, "terms": len(terms)}
    if final and polish.enabled(config):
        if on_stage:
            on_stage("polishing", text)
        started = time.monotonic()
        polished, error = polish.polish(text, terms, config, conversation)
        stages.append({"stage": "polish", "text": polished})
        # The model copies a name's casing from whatever the session last showed ("rove api" -> rove).
        polished = vocab.correct(polished, terms, fuzzy=False)
        stages.append({"stage": "casing", "text": polished})
        out |= {"text": polished, "unpolished": text, "polishMs": round((time.monotonic() - started) * 1000)}
        if error:
            out["polishError"] = error
            sys.stderr.write(f"voice: polish failed, kept the recognizer's text: {error}\n")
        if trace is not None:
            sent = polish.messages(text, terms, context=conversation)
            trace["polish"] = {
                "model": config["polish"].get("model"),
                "promptChars": sum(len(m["content"]) for m in sent),
                "contextChars": min(len((conversation or "").strip()), polish.CONTEXT_CHARS),
                "ms": out["polishMs"],
                "error": error,
            }
    if trace is not None:
        prompted = set(hinted)
        trace |= {
            "backend": backend.name,
            "recognizerMs": recognizer_ms,
            "terms": [{"term": t, "prompt": t in prompted} for t in terms],
            "stages": stages,
        }
    return out


def warm() -> None:
    """A cold graph costs seconds; pay it at boot, not on the first press."""
    global _warm_ms, _error, _backend, _config, _partial
    started = time.monotonic()
    try:
        _config = engine.load_config()
        _backend = engine.backend(_config)
        _partial = engine.partial_backend(_backend, _config)
        if _partial is not None:
            _partial.transcribe(np.zeros(engine.SAMPLE_RATE, dtype=np.float32), [], "en")
        engine.simplified("說")
    except Exception as err:  # noqa: BLE001 - surfaced on /health, the server stays up
        _error = str(err)
        sys.stderr.write(f"voice: backend failed: {err}\n")
        return
    _warm_ms = round((time.monotonic() - started) * 1000)
    _ready.set()


class Handler(BaseHTTPRequestHandler):
    token = ""

    def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A003 - stdlib signature
        sys.stderr.write("voice %s\n" % (fmt % args))

    def reply(self, code: int, body: dict[str, Any]) -> None:
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802 - stdlib signature
        if self.path == "/takes" or self.path.startswith("/progress?"):
            if self.headers.get("x-voice-token", "") != self.token:
                self.reply(401, {"error": "bad_token"})
                return
            if self.path == "/takes":
                self.reply(200, {"takes": list(reversed(_takes))})
            else:
                session = parse_qs(urlsplit(self.path).query).get("session", [""])[0]
                self.reply(200, _progress.get(session, {}))
            return
        # /health stays open: the bridge probes it before the user says anything.
        if self.path != "/health":
            self.reply(404, {"error": "not_found"})
            return
        name = _backend.name if _backend else None
        body = {"ready": _ready.is_set(), "model": name, "warm_ms": _warm_ms, "error": _error}
        # Which copy answers: two bridges (release and a checkout) may each have started one.
        self.reply(200, {**body, "pid": os.getpid(), "code": str(Path(__file__).resolve().parent)})

    def body(self) -> dict[str, Any] | None:
        if self.headers.get("x-voice-token", "") != self.token:
            self.reply(401, {"error": "bad_token"})
            return None
        length = int(self.headers.get("content-length") or 0)
        if length <= 0 or length > 32 * 1024 * 1024:
            self.reply(400, {"error": "bad_size"})
            return None
        try:
            return json.loads(self.rfile.read(length))
        except ValueError:
            self.reply(400, {"error": "bad_json"})
            return None

    def do_POST(self) -> None:  # noqa: N802 - stdlib signature
        routes = {
            "/transcribe": self.transcribe,
            "/stream": self.stream,
            "/learn": self.learn_edit,
            "/unlearn": self.unlearn_edit,
        }
        route = routes.get(self.path)
        if route is None:
            self.reply(404, {"error": "not_found"})
            return
        request = self.body()
        if request is not None:
            route(request)

    def transcribe(self, request: dict[str, Any]) -> None:
        try:
            pcm = decode_wav(bytes.fromhex(request["wav"]))
        except Exception as err:  # noqa: BLE001 - every failure is the caller's audio
            self.reply(400, {"error": f"bad_audio: {err}"})
            return
        session = request.get("session")
        self.finish_take(
            pcm,
            request.get("conversation"),
            request.get("context"),
            request.get("language"),
            session=session if isinstance(session, str) else None,
        )

    def finish_take(
        self,
        pcm: np.ndarray,
        conversation: str | None,
        draft: str | None,
        language: str | None,
        streamed: live.Take | None = None,
        session: str | None = None,
    ) -> None:
        seconds = round(len(pcm) / engine.SAMPLE_RATE, 2)
        trace: dict[str, Any] = {"at": round(time.time() * 1000), "seconds": seconds, "requested": language}
        if streamed is not None:
            trace |= {
                "chunks": streamed.seq,
                "partialBackend": _partial.name if _partial else None,
                "partials": streamed.partials,
            }
        reason = (
            "too_short"
            if seconds < MIN_AUDIO_SEC
            else "too_long"
            if seconds > MAX_AUDIO_SEC
            else "silent"
            if silent(pcm)
            else None
        )
        if reason:
            _takes.append({**trace, "text": "", "reason": reason})
            self.reply(200, {"text": "", "reason": reason, "seconds": seconds})
            return
        if _backend is None or not _ready.is_set():
            self.reply(503, {"error": _error or "warming up"})
            return
        started = time.monotonic()
        key = session

        def on_stage(stage: str, text: str) -> None:
            if key:
                _progress[key] = {"stage": stage, "text": text}

        try:
            out = dictate(
                _backend,
                pcm,
                conversation=conversation,
                draft=draft,
                language=language,
                config=_config,
                trace=trace,
                on_stage=on_stage,
            )
        except Exception as err:  # noqa: BLE001 - report, never take the server down
            _progress.pop(key or "", None)
            _takes.append({**trace, "text": "", "error": str(err), "ms": round((time.monotonic() - started) * 1000)})
            self.reply(500, {"error": f"transcribe: {err}"})
            return
        _progress.pop(key or "", None)
        ms = round((time.monotonic() - started) * 1000)
        _takes.append({**trace, "text": out["text"], "language": out["language"], "ms": ms})
        # Counts only, never the words: enough to see the conversation arrived and what a take cost.
        heard = len(conversation or "")
        terms = out["terms"]
        sys.stderr.write(f"voice: {seconds}s audio, {heard} chars of conversation, {terms} terms, {ms} ms\n")
        self.reply(200, {**out, "seconds": seconds, "ms": ms})

    def stream(self, request: dict[str, Any]) -> None:
        """One chunk of a live take (live.py): the text so far while it grows, the transcript at `final`."""
        session, seq = request.get("session"), request.get("seq")
        if not isinstance(session, str) or not isinstance(seq, int):
            self.reply(400, {"error": "bad_args"})
            return
        try:
            raw = bytes.fromhex(request.get("pcm") or "")
            pcm = np.frombuffer(raw[: len(raw) // 2 * 2], dtype="<i2").astype(np.float32) / 32768.0
            take = live.append(session, seq, pcm, request)
        except live.Gap as err:
            self.reply(409, {"error": f"gap: {err}"})
            return
        except ValueError as err:
            self.reply(400, {"error": f"bad_audio: {err}"})
            return
        if request.get("final"):
            live.finish(session)
            self.finish_take(take.pcm(), take.conversation, take.draft, take.language, take, session=session)
            return
        backend = _partial
        if backend is None or not _ready.is_set() or not live.due(take, backend):
            self.reply(200, {"partial": None})
            return
        # Never queue behind another decode: the next chunk asks again.
        if not engine.GPU.acquire(blocking=False):
            self.reply(200, {"partial": None})
            return
        decoding = time.monotonic()
        failed = None
        try:
            take.decoded = take.samples
            pcm = take.pcm()
            text = (
                ""
                if silent(pcm)
                else dictate(
                    backend,
                    pcm,
                    conversation=take.conversation,
                    draft=take.draft,
                    language=take.language,
                    config=_config,
                    final=False,
                )["text"]
            )
        except Exception as err:  # noqa: BLE001 - a failed partial only means no partial
            sys.stderr.write(f"voice: partial failed: {err}\n")
            text = None
            failed = str(err)
        finally:
            engine.GPU.release()
        # A decode cut off mid-character leaves U+FFFD; the next partial has the whole word.
        text = text.replace("\ufffd", "") if text else text
        take.partials.append(
            {
                "audio": round(take.decoded / engine.SAMPLE_RATE, 2),
                "text": text or "",
                "ms": round((time.monotonic() - decoding) * 1000),
                **({"error": failed} if failed else {}),
            }
        )
        self.reply(200, {"partial": text})

    def learn_edit(self, request: dict[str, Any]) -> None:
        """A sent message against the draft its takes left: the fixes inside them join the vocabulary."""
        base, sent, spans = request.get("base"), request.get("sent"), request.get("spans")
        if not isinstance(base, str) or not isinstance(sent, str) or not isinstance(spans, list):
            self.reply(400, {"error": "bad_args"})
            return
        if not _config.get("learn", True):
            self.reply(200, {"learned": []})
            return
        pairs = [(int(s[0]), int(s[1])) for s in spans if isinstance(s, list) and len(s) == 2]
        added = learn.remember(learn.fixes(base, pairs, sent))
        sys.stderr.write(f"voice: learned {len(added)} from an edit\n")
        self.reply(200, {"learned": added})

    def unlearn_edit(self, request: dict[str, Any]) -> None:
        learned = request.get("learned")
        if not isinstance(learned, list):
            self.reply(400, {"error": "bad_args"})
            return
        self.reply(200, {"undone": learn.forget([x for x in learned if isinstance(x, dict)])})


def main() -> None:
    Handler.token = read_token()
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError as err:
        # Another sidecar already answers here; it serves every bridge on this machine.
        sys.stderr.write(f"voice: port {PORT} is taken ({err}); leaving it to that process\n")
        raise SystemExit(0) from err
    pidfile = engine.HOME / "sidecar.pid"
    pidfile.write_text(str(os.getpid()))
    threading.Thread(target=warm, daemon=True).start()
    sys.stderr.write(f"voice listening on http://127.0.0.1:{PORT}\n")
    try:
        server.serve_forever()
    finally:
        if pidfile.exists() and pidfile.read_text().strip() == str(os.getpid()):
            pidfile.unlink()


if __name__ == "__main__":
    main()
