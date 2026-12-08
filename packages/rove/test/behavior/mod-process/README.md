# Native mod process acceptance

`bun native.mjs` runs the real ModHost and hook runner under Bun. It checks pane
publication and presses, captured hook output, and termination of live child
and grandchild PIDs after mod stop, disable, replacement, hook timeout, and
shutdown. Windows mods run through `cmd /c`, so killing only the wrapper
cannot pass. The test cleans up any surviving fixture processes after recording
the result.

The Windows mod acceptance workflow pins Bun 1.4.3 and runs the host inside a
real ConPTY console. Node owns the console transport; Bun executes the host and
its mod spawn code. A Node-hosted Vitest run is not a substitute.

`compare.mjs` runs the acceptance against the checked-out head and writes its
report, log and revision to `mod-evidence/`, which the workflow uploads as the
`windows-mod-evidence` artifact. It used to run the same checks first against
the mod host from before the Windows fix (#1313) to show them failing; that
half went when the files it swapped in stopped fitting the tree (#3028).

With `ROVE_MOD_SCENARIO=clients`, the same runner launches the real
source daemon, web client, and TUI through `/harness` at 1280×800. It records
screenshots and Playwright traces. On the fixed code, a web press updates the
TUI, and a TUI press updates the web counter. No mocked client or renderer is
used. The ports 5273, 5274, and 5276 must be available.
