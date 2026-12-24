# Architecture

Muramasa is a static Svelte 5 app. It has no server. It talks to the amp over Web MIDI SysEx and keeps the Library in `localStorage`.

## One patch layout for every family

All three Katana families are edited through one internal format: the **MkII patch image**. This is the MkII patch address range, 1992 bytes long (`patchImageLength` in `src/lib/patch-image.ts`). Field definitions in `mkii.ts` describe offsets in that image.

Other families are translated at the edge:

- **Original Katana (Mk1).** `mk1.ts` maps image offsets to Mk1 device offsets and converts values. It needs editor protocol 0x05, which comes from system program 4.
- **Katana Gen 3.** `gen3.ts` maps image offsets to Gen 3 offsets. These sit in 256-byte blocks whose position depends on the patch's effect color selection. A captured Gen 3 tone also keeps its raw Gen 3 bytes (`Gen3Patch`), so a Gen 3 export loses nothing.

`modelParameters(model, block, bytes)` returns only the fields and choices the connected amp has. UI, patch sync, and writes all use it.

## Modules

| Area               | Files                                                                                                   | Role                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Field definitions  | `fields.ts`, `mkii.ts`, `system-settings.ts`, `assignments.ts`                                          | Parameter types and builders, patch regions and effect fields, amp-wide settings regions per family, and control assignments      |
| Family translation | `mk1.ts`, `gen3.ts`, `family-protocol.ts`, `katana-model.ts`                                            | Offset and value maps, per-family addresses and channel encoding, and model capabilities                                          |
| MIDI               | `sysex.ts`, `parameter-codec.ts`, `midi-ports.ts`                                                       | Roland DT1/RQ1 framing and checksums, parameter encoding, and port discovery                                                      |
| Patch transfer     | `patch-io.ts`                                                                                           | Reads and writes whole or partial patches per family, translated to and from the MkII layout                                      |
| Session            | `katana.ts`                                                                                             | `KatanaSession`: one serialized queue for every amp operation, reads and verified writes, recall, memories, settings, and backups |
| Editor state       | `usb-connection.svelte.ts`, `patch-sync.ts`                                                             | Rune state for the UI, coalesced control edits, and refreshes after changes made on the amp                                       |
| Notices            | `notices.svelte.ts`                                                                                     | Status lines, alerts that stay until resolved or dismissed, and success toasts                                                    |
| Files              | `tsl.ts`, `mkii-files.ts`, `gen3-files.ts`, `original-katana-tsl.ts`, `amp-backup.ts`, `patch-image.ts` | Tone Studio `.tsl` and `.alb` import and export, and patch image helpers                                                          |
| Library            | `stored-library.ts`, `live-sets.ts`                                                                     | `localStorage` with Web Locks and conflict detection between tabs. Patch blocks are stored as base64                              |
| App shell          | `app-updates.svelte.ts`, `src/main.ts`, `service-worker.js`                                             | Service worker updates and the frame guard                                                                                        |

Svelte components in `src/` only render state and call `UsbConnection` or Library functions. They hold no protocol logic.

## Talking to the amp

1. `requestMidiAccess` asks for SysEx. `chooseEditorPorts` picks the Katana editor port pair, or asks the user when it can't tell.
2. `KatanaSession.connect` sends an identity request, picks the model and family, enables editor mode, and checks the editor protocol version.
3. Every operation runs through `enqueue`, so only one exchange is in flight. Replies that arrive after a read timed out are dropped as late replies.
4. Each write is read back and compared. When a whole patch is written, its name goes last.
5. Recall writes PATCH NUM over USB, as Tone Studio does, then collects the echo and the patch the amp pushes.
6. Messages the amp sends on its own reach `UsbConnection`, which collects them for 180 ms from the first one and then lets `planPatchRefresh` decide whether to reread blocks or the whole patch.

## Testing

- `tests/*.test.ts` run under Bun against mock amps in `tests/support/`. `tests/support/setup.ts` compiles rune modules with the Svelte compiler, so `UsbConnection` runs there too.
- `tests/browser/*.pw.ts` drive the dev server in Chromium and Firefox. They load the same mock amps as the Bun tests through the dev server.
- `tests/production/*.pw.ts` build the app and check the service worker and content security policy.

Only the Katana-100 MkII on firmware v2.00 has been checked on hardware. See the [parity plan](parity-plan.md) for verification status.
