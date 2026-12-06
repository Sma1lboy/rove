# Dictation

**Cloud dictation and optional cleanup send your audio or transcript to the API endpoint you configure.** Local dictation keeps audio and vocabulary on your Mac and writes no audio to disk.

![Settings Voice panel showing the Off, On this Mac, and Cloud dictation selector](assets/clients/web-dictation-settings.png)

The mic button stays hidden until you enable dictation in **Settings → Voice**:

- **Off** (default): no mic button and no background service.
- **On this Mac**: runs Whisper large-v3 locally on Apple Silicon (needs [uv](https://docs.astral.sh/uv/) and ~3.5 GB free; ~4 GB on disk). Click **Install** to download; **Uninstall** removes the model and keeps your vocabulary.
- **Cloud**: set the base URL, model, and API key of any OpenAI-compatible `/audio/transcriptions` service (stored in `~/.rove/voice/config.json`, mode `0600`). Click **Forget** to delete it.

On desktop, tap the mic to start and stop. On a phone, hold to talk and let go to send right away, or slide up to edit first. Local dictation streams partial words while you hold; a single take caps at 60 seconds.

Rove pulls technical terms and names from the last 30 messages of the session you are dictating into, and learns corrections when you edit a phone take before sending (with an **undo** toast), including a misheard name fixed to its spelling. Learned terms live in `~/.rove/voice/vocab.json` and apply only in sessions that mention them, so many sessions at once don't trade vocabulary. Edit `~/.rove/voice/config.json` to change `model`, disable `simplified` / `learn` / `phonetic`, or add a `polish` chat model for cleanup; it also reads the end of the session to spell its names.
