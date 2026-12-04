# Tone Relay

A browser-based editor for BOSS Katana amplifiers. The first release targets the Katana MkII v2.00 editor protocol, with the Katana-100 MkII as the first bench target.

## Run locally

Use Node.js 24 LTS or a supported newer release.

```sh
npm ci
npm run dev
```

Open the printed localhost URL. Demo mode starts immediately and includes four editable tones. Open a signal-chain block to edit its controls. **Save a copy** adds a preset to the Library in the current browser. Reopen a saved preset to update it with **Save changes**. The demo settings represent a simplified patch, with audio playback supplied by the physical amp in USB mode.

For USB editing, use desktop Chrome or Edge on localhost or HTTPS. Connect the powered Katana over USB, close Tone Studio and any other amp editor, then select **Connect USB** and allow MIDI System Exclusive access. Install the BOSS driver if required for your OS. [Web MIDI standard](https://www.w3.org/TR/webmidi/) · [BOSS Katana-100 MkII downloads](https://www.boss.info/us/products/katana-100_mk2/downloads/)

## USB editor

- **Amplifier** reads and edits the ten stock amp voices, gain, volume, bass, middle, treble and presence. The current amp voice may also be reported as a custom voice code.
- **Delay 1 and Delay 2** report bypass state, algorithm and time. Time editing supports Digital. **Delay tempo** calculates a time from BPM, including tapped BPM, with an independent note division for each delay. At 120 BPM, a quarter note yields 500 ms and a dotted eighth yields 375 ms.
- **Read patch** refreshes the channel and parameters after a change on the amp. **Apply** writes an individual parameter to the temporary patch and verifies it by reading back the result. Tone Relay checks whether the active slot or relevant parameter changed before it writes. If a write cannot be verified, read the patch to recover the actual settings.

USB mode requires a Katana family identity reply and protocol byte `08`. It opens editor mode, queries the active patch, and sends parameter writes only to the temporary patch address range. Stored channels and backups are outside this release. Tempo calculations apply on demand. Preset recall on the amp can load its stored delay times.

## Stack

Svelte 5, TypeScript, Vite, and native form controls with CSS. The build is a static site. Web MIDI talks directly to the OS MIDI port, and the browser stores the local preset library. The MIDI transport and Roland frame codec are independent of the UI. [Svelte TypeScript guide](https://svelte.dev/docs/svelte/typescript) · [Vite static deployment guide](https://vite.dev/guide/static-deploy)

```sh
npm run check
npm test
npm run build
```

The tests cover known SysEx packet bytes, response validation, connection and edit flows with a simulated amp, channel changes, failed readback, disconnect, and tempo conversion. The production site builds to `dist/`.

## Tone Studio parity

| Area | First release | Work remaining |
| --- | --- | --- |
| Editor | Core amp controls, two Digital delay times, browseable demo signal chain | Full per-model effect and assignment maps, EQ, noise suppressor, solo, loop, chain routing, bidirectional panel sync |
| Amp memories | Read current channel and temporary patch | Channel recall and write, per-model bank layout, protected backup and restore |
| Librarian | Local demo presets, save and search | Tone Studio `.tsl` import/export, Live Sets, round-trip fixtures, amp-to-library capture, Tone Exchange workflow |
| System | USB connection, protocol check, disconnect | USB audio settings, MIDI, line out, global EQ, footswitch and expression controls |
| Beyond Tone Studio | Tap BPM and independent delay divisions | BPM across preset recalls, A/B comparison and undo, setlists and stage view |

The initial target is MkII v2.00. Gen 3 has a different identity, model header and address map. MkI also needs independent address and hardware checks. Use the [BOSS MkII Tone Studio manual](https://static.roland.com/assets/media/pdf/BTS_KTN-Mk2_eng07_W.pdf) as the parity checklist and verify each model on hardware before listing it as supported.

## Protocol references

- Haze's chain-first editing workflow informed the layout. Its [MkII parameter map](https://github.com/wiktor-jozwiak/haze/blob/8e1bd9d423d7c199ef99d903cd7e3d64de2412d3/crates/katana-core/src/map_gen.rs), [amp voice mapping](https://github.com/wiktor-jozwiak/haze/blob/8e1bd9d423d7c199ef99d903cd7e3d64de2412d3/crates/katana-core/src/map.rs), and [MIDI session](https://github.com/wiktor-jozwiak/haze/blob/8e1bd9d423d7c199ef99d903cd7e3d64de2412d3/crates/katana-midi/src/lib.rs) informed interoperability. Its [model definitions](https://github.com/wiktor-jozwiak/haze/blob/8e1bd9d423d7c199ef99d903cd7e3d64de2412d3/crates/katana-core/src/model.rs) also document a distinct Gen 3 profile.
- The [FxFloorBoard MkII archive](https://sourceforge.net/projects/fxfloorboard/files/KatanaFxFloorBoard/Katana%20FxFloorboard%20for%20MK2%20Desktop/) is a reference for broader effects, assignments and file compatibility. The first release uses independently written TypeScript with the implemented fields checked against Haze and [VController's Katana implementation](https://github.com/sixeight7/VController_v3/blob/master/Firmware/VController_v3/MD_KTN.ino).
- The parent workspace's [Katana MkII research](../research/katana-mkii-v200.md) records physical delay writes and readbacks on the Katana-100 MkII. Those bytes back the packet fixtures here. Tone Relay's browser-to-amp path still needs a physical bench run.
