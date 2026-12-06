# Dictation

**Cloud dictation and optional cleanup send your audio or transcript to the API endpoint you configure.** Local dictation keeps audio and vocabulary on your Mac and writes no audio to disk.

![Settings Voice panel showing the Off, On this Mac, and Cloud dictation selector](assets/clients/web-dictation-settings.png)

The mic button stays hidden until you enable dictation in **Settings → Voice**:

- **Off** (default): no mic button and no background service.
- **On this Mac**: runs Whisper large-v3 locally on Apple Silicon (needs [uv](https://docs.astral.sh/uv/) and ~3.5 GB free; ~4 GB on disk). Click **Install** to download; **Uninstall** removes the model and keeps your vocabulary.
- **Windows, Linux and Intel Macs**: the local recognizer does not run there, so the selector offers only **Cloud**.
- **Cloud**: set the base URL, model, and API key of any OpenAI-compatible `/audio/transcriptions` service (stored in `~/.rove/voice/config.json`, mode `0600`). Click **Forget** to delete it.

On desktop, tap the mic to start and stop. On a phone, hold to talk and let go to send right away, or slide up to edit first. Words show while you talk: with the local model it decodes them itself; with a cloud service a local Whisper turbo already on this Mac shows them and the cloud has the final say (`"partialModel": null` in `config.json` turns that off, and nothing is downloaded for it). A single take caps at 60 seconds. **Settings → Voice → In this browser** (Auto / On / Off) is kept in that browser only: Off hides dictation there, On gives a touch-screen laptop the keyboard dictation a phone does not get, and the row says why dictation is hidden when it is (no https, no voice service on the computer Rove runs on, or a touch screen). A take the computer could not send (the voice process restarting, a session at a menu) is sent again once with its audio; if that fails too, a toast offers **Resend** for 30 seconds. The bridge also restarts a voice process that stopped answering. On a desktop browser, holding the right Command key (right Alt off macOS) dictates into the focused session, or into the prompt on the New session page, with the words in a bubble above the pill at the bottom of the window. After you let go the pill stays until the words reach the session, naming each step: Recognizing, Polishing (the bubble shows what was recognized) and Typing (the bubble shows the final text). Two more rows under **In this browser** are kept in that browser only: **Microphone** picks the input device (the system default is used if it is unplugged), and **Dictation key** records the key to hold instead of the right Command / right Alt.

**Settings → Dev → Voice takes** lists the last 30 takes: the partials shown while talking (what each one took back), the request (chunks, recognizer and its time, terms), and the text after every step. The words stay in the voice process's memory only.

Rove pulls technical terms and names from the last 30 messages of the session you are dictating into, and learns corrections when you edit a phone take before sending (with an **undo** toast), including a misheard name fixed to its spelling. Learned terms live in `~/.rove/voice/vocab.json` and apply only in sessions that mention them, so many sessions at once don't trade vocabulary. Edit `~/.rove/voice/config.json` to change `model`, disable `simplified` / `learn` / `phonetic`, or add a `polish` chat model for cleanup; it also reads the end of the session to spell its names.
