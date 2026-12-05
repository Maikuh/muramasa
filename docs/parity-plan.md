# Tone Studio parity plan

Target the Katana-100 MkII on firmware v2.00 first. The order below reflects relative implementation and verification effort. Each row should reach the editor, exercise its MIDI or file path in tests, and update the [feature comparison](tone-studio-parity.md). Use physical readback for authorized hardware tests and restore temporarily changed settings. Keep temporary patch edits, amp-wide settings, and writes to stored memories distinct.

| Order | Gap | Effort | Implementation and acceptance | Current status |
| --- | --- | --- | --- | --- |
| 1 | Effects loop | Small | Add Series/Parallel mode and Send/Return levels to the loop inspector. Keep position in Edit routing and bypass on the block. Verify only the target bytes change. | Implemented. Mode and both levels passed amp readback and restoration. |
| 2 | Reverb parameters | Small | Add low cut, high cut, and Spring Color. Show Color only for Spring and preserve it when changing models. | Implemented. Both cuts passed amp readback on Modulate. Spring Color passed simulated testing. |
| 3 | Patch EQ 1 and EQ 2 | Small–medium | Expose both EQs with independent bypass, position, parametric bands, and graphic bands. Verify wire encoding and placement. | Implemented. Gain on each EQ and EQ 2 placement passed amp readback and restoration. |
| 4 | Pedal FX | Small–medium | Add the three pedal modes and their respective fields. Verify switching modes refreshes the correct controls and retains inactive values. | Implemented. Active pedal position passed amp readback and restoration. Model switching passed simulation. |
| 5 | Power Amp In filtering | Small UI, uncertain map | Confirm the control for this model and firmware before adding it to Amp settings. Verify it remains independent of Line Out and Global EQ. | Implemented. Read the section on hardware and tested editing with simulated MIDI. |
| 6 | Delay 1 and Delay 2 details | Medium | Add high cut and the parameters exposed for Pan, Modulate, and SDE-3000. Keep the current tempo flow and verify the fields independently for both blocks. | Implemented. Tested model-specific fields and common delay time on both slots using simulated MIDI. |
| 7 | Amp Solo and Solo EQ | Medium | Add Solo switch and level and the Solo EQ editor. Preserve Booster Solo as a separate control. | Implemented. Switch, level, and EQ passed simulated testing. |
| 8 | USB audio and amp MIDI settings | Medium | Add amp-wide USB routing and level controls plus the firmware’s MIDI settings. Handle receive-channel changes without leaving recall controls on the old channel. | Implemented. Read the sections on hardware. Tested USB settings and custom MIDI recall with simulated MIDI. |
| 9 | Sync after amp-side changes | Medium | Identify reliable panel and recall notifications. Refresh through the MIDI queue and preserve or explicitly flag staged edits when the hardware changes. | Implemented. Captured physical Gain updates over USB and tested draft conflicts in the browser. |
| 10 | Mod and FX parameter coverage | Medium–large | Add the missing algorithms and remaining fields in tested groups. Check ranges, shared layouts, and model-change behavior on both slots. | Implemented. Tested all 31 model maps and shared fields with simulated MIDI. |
| 11 | Assignments, footswitch and expression | Large | Add patch assignments and GA-FC configuration, including expression ranges and model-specific controls. Verify hardware routes and check GA-FC EX separately on supported firmware. | Implemented for v2.00. Footswitch and expression writes passed simulation. GA-FC EX starts at v2.0.1. |
| 12 | Capture amp tones and organize Live Sets | Large | Read complete patches into a versioned local library with named Live Sets. Preserve all patch data and existing browser presets. | Implemented. Physical capture passed. The librarian supports individual and batch organization and simulated temporary tone preview. |
| 13 | Write and name amp memories | Large | Add explicit destination selection and overwrite confirmation. Verify the stored result and handle interruption without retrying an ambiguous write. | Implemented. Destination isolation, verification, and failed writes passed simulated testing. |
| 14 | Transfer Tone Studio files | Large | Import and export MkII `.tsl` files with real Tone Studio fixtures. Round-trip unknown fields and confirm exported files open in Tone Studio. | MkII revisions 0001 and 0002 round-tripped with public fixtures. The installed Tone Studio librarian loader accepted both exports. Revision 0000 migration passed a synthetic test. Original Katana conversion remains open. |
| 15 | Back up and restore amp memories | Large | Reuse patch capture and verified memory writes for all eight slots. Show restore destinations and progress, and report which slots succeeded if a restore stops. | Implemented. Read all eight stored slots on hardware. Tested complete and interrupted restores with simulated MIDI. |
| 16 | Tone Exchange | External dependency | Identify a supported browse/download path. Route downloaded tones through the tested `.tsl` importer. Direct in-app parity depends on an official integration surface. | The official catalog link and downloaded-file import are available. An official direct integration surface has yet to be identified. |

Use simulated MIDI for validation of addresses, bounds, stale state, and readback failures. When a product capability or address is uncertain, verify the specific firmware behavior before exposing a write control. Complete read-only capture before adding restore, and validate the file import/export path before integrating a catalog.

## Remaining parity work, ordered by effort

| Effort | Work | Completion check |
| --- | --- | --- |
| Small | Verify the desktop import workflow | Open a Muramasa-exported MkII Live Set in the Tone Studio GUI and compare its patch names, order, and decoded values |
| Medium | Bench verification for stored writes, restore, and the remaining controls | Use a backed-up test memory and verify persistence after a power cycle. Test the relevant footswitch and expression hardware |
| Large | Original Katana Live Set conversion | Match Tone Studio’s conversion on real original Katana fixtures, including parameters with no direct MkII equivalent |
| Large | Expand firmware and model coverage | Test v2.0.1 and newer features on the relevant amp and controller, including GA-FC EX and Artist-only controls |
| External dependency | Direct Tone Exchange integration | Verify a supported catalog and download integration and test it through the same MkII importer |
