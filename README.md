# Muramasa – Editor for BOSS Katana

A browser-based editor for BOSS Katana amplifiers. The first release targets the Katana MkII v2.00 editor protocol, with the Katana-100 MkII as the first bench target.

## Run locally

Use Bun 1.4.4 or newer.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the printed localhost URL. Demo mode includes four editable tones, the seven chain layouts, and noise suppressor settings. Open a chain block to edit its controls. Drag a knob up or down with a mouse, drag it horizontally on a touchscreen, or adjust it with the arrow keys. Enter an exact value below the knob. Hold Shift while dragging with a mouse for finer control. **Save a copy** adds a preset to the Library in this browser. Reopen a saved preset to update it with **Save changes**. USB mode lets you hear the edited tone through the amplifier.

For USB editing, use desktop Chrome, Edge, or Firefox on localhost or HTTPS. Connect the powered Katana over USB, close other amp editors, then select **Connect USB** and allow MIDI with System Exclusive (SysEx) access. Firefox may prompt for a site permission add-on. Safari and iOS can use the demo editor and browser library. Install the BOSS driver if required for your OS. [Web MIDI support](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/requestMIDIAccess#browser_compatibility) · [Firefox site permission add-ons](https://support.mozilla.org/en-US/kb/site-permission-add-ons) · [BOSS Katana-100 MkII downloads](https://www.boss.info/us/products/katana-100_mk2/downloads/)

## Install and use offline

Open the production site once while online and wait for **Offline ready** in the footer. Use the browser’s install option when available. Chrome and Edge offer it from the address bar or browser menu. You can also reopen the cached site in a regular tab. The editor and local preset library work offline once cached. USB editing also works offline after you grant MIDI access. The footer shows the current app version.

For a local production preview, run `bun run build` followed by `bun run preview`. Open the preview once while it is running so the browser can cache it. Keep using the same browser profile and URL when working offline.

## USB editor

- **Amp channels** in the sidebar recalls Panel and all eight named memories on the Katana-100 MkII. Recall uses the amp’s default MIDI Program Change assignments and replaces the temporary patch. Set the MIDI receive channel in **Recall settings** if the amp uses a channel other than 1.
- **Signal chain** shows the current block order and bypass state. Use **Edit routing** to pick from seven firmware-supported patterns and change the positions of EQ 1, Pedal FX and the effects loop. A grip marks each block that can move in the current pattern. Drag a marked block onto a highlighted position. The pattern selector provides the same editing path on keyboard and touch.
- Hover over an effect block or focus it with the keyboard to reveal its power button. On touchscreen devices the button is always visible. The larger power button in the block’s controls does the same thing. Both switch the block immediately, and bypassed blocks have a dashed border and a **Bypassed** label.
- **Noise suppressor** exposes bypass, threshold and release. The **Amp type** menu groups the ten stock voices and twenty-one Sneaky Amps. Booster and Reverb have type, bypass and common controls. Mod and FX offer algorithm selection and bypass, with parameter knobs for supported algorithms such as Chorus, Phaser, Compressor and Tremolo.
- **Cabinet** controls the temporary patch’s Vintage, Modern or Deep resonance and its three Contour presets. Each Contour preset has a type and frequency shift.
- **Effect colors** switch Green, Red and Orange from each effect’s controls. **Configure colors** assigns models to the three slots. Delay 2 and Reverb share the Reverb selector and layer settings. These controls edit the current temporary patch.
- **Delay 1 and Delay 2** expose type, time, bypass, feedback, effect level and direct mix. Tap tempo and note divisions work with all eight delay types. At 120 BPM, a quarter note yields 500 ms and a dotted eighth yields 375 ms.
- **Refresh patch** rereads the temporary patch when you change a control on the amp or footswitch. Selecting an amp or effect model writes it immediately and reloads the block’s parameters. Knob drags stage changes locally. **Apply edits** sends those changes and verifies them by reading them back. The MIDI session runs operations in order and spaces parameter writes by at least 25 ms. Recall and Refresh patch discard staged browser edits.
- **Amp settings** edits Global EQ and Line Out for every channel and Panel. Global EQ has Green, Red and Orange presets, each with parametric or ten-band graphic EQ and selectable placement. Line Out offers Rec, Live and Blend Air Feel and two custom mic memories. **Apply edits** writes the selected section to the amp. **Read settings** refreshes both sections and clears their staged edits.

USB mode requires Katana identity family `33 03` and protocol byte `08`. The first hardware target is the Katana-100 MkII. The editor writes temporary patch parameters and the amp-wide settings named above. Tempo calculations apply on demand.

## Stack

Svelte 5, TypeScript, Vite, and native form controls with CSS. The build is a static site with a service worker for offline use. Web MIDI talks directly to the OS MIDI port, and the browser stores the local preset library. The address map, Roland frame codec, patch parsing, and MIDI queue use plain TypeScript in `src/lib/`. [Svelte TypeScript guide](https://svelte.dev/docs/svelte/typescript) · [Vite static deployment guide](https://vite.dev/guide/static-deploy)

```sh
bun run check
bun test
bun run build
```

The tests cover known SysEx packets, all nine recall targets, patch and amp-wide edits, algorithm-specific controls, stale state, failed readback, disconnect, and tempo conversion. The production site builds to `dist/`.

## Tone Studio parity

| Area | First release | Work remaining |
| --- | --- | --- |
| Editor | Rotary controls, seven chain patterns, EQ 1/Pedal FX/loop placement, noise suppressor, cabinet resonance and contour, core amp and effects controls | Remaining algorithm parameters, dedicated patch EQ and Pedal FX settings, loop levels and mode, solo, assignments, automatic panel sync |
| Amp memories | Read and recall Panel and all eight Katana-100 MkII channels | Channel writes, per-model bank layout, protected backup and restore |
| Librarian | Local demo presets, save and search | Tone Studio `.tsl` import/export, Live Sets, round-trip fixtures, amp-to-library capture, Tone Exchange workflow |
| System | USB connection, protocol check, disconnect, Global EQ, Line Out | USB audio settings, MIDI, Power Amp In filter, footswitch and expression controls |
| Beyond Tone Studio | Sneaky Amps, tap BPM and independent delay divisions | BPM across preset recalls, A/B comparison and undo, setlists and stage view |

The initial target is MkII v2.00. Gen 3 has a different identity, model header and address map. MkI also needs independent address and hardware checks. Use the [BOSS MkII Tone Studio manual](https://static.roland.com/assets/media/pdf/BTS_KTN-Mk2_eng07_W.pdf) as the parity checklist and verify each model on hardware before listing it as supported.

## Protocol references

- Haze's chain-first editing workflow informed the layout. Its [MkII parameter map](https://github.com/wiktor-jozwiak/haze/blob/8e1bd9d423d7c199ef99d903cd7e3d64de2412d3/crates/katana-core/src/map_gen.rs), [amp voice mapping](https://github.com/wiktor-jozwiak/haze/blob/8e1bd9d423d7c199ef99d903cd7e3d64de2412d3/crates/katana-core/src/map.rs), and [MkII routing map](https://github.com/wiktor-jozwiak/haze/blob/8e1bd9d423d7c199ef99d903cd7e3d64de2412d3/crates/katana-core/src/chain.rs) informed interoperability. Its [model definitions](https://github.com/wiktor-jozwiak/haze/blob/8e1bd9d423d7c199ef99d903cd7e3d64de2412d3/crates/katana-core/src/model.rs) also document a distinct Gen 3 profile.
- The [FxFloorBoard MkII archive](https://sourceforge.net/projects/fxfloorboard/files/KatanaFxFloorBoard/Katana%20FxFloorboard%20for%20MK2%20Desktop/) is a reference for broader effects, assignments and file compatibility. The first release uses independently written TypeScript with the implemented fields checked against Haze and [VController's Katana implementation](https://github.com/sixeight7/VController_v3/blob/master/Firmware/VController_v3/MD_KTN.ino).
- The parent workspace's [Katana MkII research](../research/katana-mkii-v200.md) records physical delay writes and readbacks on the Katana-100 MkII. Those bytes back the packet fixtures here. The connected MkII confirmed all nine stored name addresses, noise suppression at `60 00 05 66` and the routing fields at `60 00 06 20`. A native USB test verified Program Change recall from Panel to A:CH1 and restored Panel. Browser effect and routing writes were exercised with a simulated MIDI device.
