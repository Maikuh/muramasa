# Muramasa – Editor for BOSS Katana

Edit your Katana over USB from a browser. Muramasa is currently tested on the **Katana-100 MkII with firmware v2.00**. Support for the original Katana and Katana Gen 3 is experimental.

Open the [GitHub Pages editor](https://maikuh.github.io/muramasa/) for tagged releases or [run the current checkout locally](#run-locally).

## Features

- Recall **Panel and all available amp memories**. Use **Write to amp** in the editor to save the sound you’re playing to a stored channel.
- Edit the signal chain, switch blocks on and off, and set Green, Red, and Orange effect assignments.
- Shape your tone with the stock amp voices, 21 Sneaky Amps, cabinet resonance and contour, and a noise suppressor.
- Tap a BPM and choose independent note divisions for **Delay 1 and Delay 2** across all eight delay types.
- Edit both patch EQs, Amp Solo, the effects loop, Pedal FX, and expression and footswitch assignments, including GA-FC EX on compatible amps.
- Configure **Global EQ**, **Line Out**, **Power Amp In**, USB audio, and MIDI in Amp settings.
- Organize amp tones into Live Sets, exchange MkII and Gen 3 `.tsl` files, and back up or restore Panel, stored memories, and amp-wide settings.
- Install the production app for offline use. Live Sets and patch files work without an amp.

See the [Tone Studio feature comparison](docs/tone-studio-parity.md) for coverage and gaps.

## Compatibility

| Amp                                     | USB editing                                                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Katana-100 MkII, firmware v2.00         | Tested on hardware with eight memories                                                                            |
| Katana-50 MkII                          | Four-memory layout, recall, and backup tested with simulated MIDI                                                 |
| Katana-50 MkII EX                       | Eight-memory layout tested with simulated MIDI                                                                    |
| Katana-Artist MkII and Artist MkII Head | Solo Delay and middle-position Power Control tested with simulated MIDI                                           |
| Katana-100/212 MkII and Head MkII       | Recognized, pending hardware testing                                                                              |
| MkII firmware other than v2.00          | Pending hardware testing                                                                                          |
| Original Katana (Mk1)                   | Experimental. Editing, amp settings, and backup tested with simulated MIDI. Requires system program 4             |
| Katana Gen 3                            | Experimental. Built from Tone Studio’s address map and not yet tested on hardware. Please report what you observe |
| Other Katana families                   | Unsupported                                                                                                       |

On an experimental amp, Muramasa shows a notice after connecting and asks you to confirm every write to amp memories and every restore. Download a backup first.

| Browser                              | USB editing                             | Library |
| ------------------------------------ | --------------------------------------- | ------- |
| Chrome, Edge, and Firefox on desktop | Yes, with Web MIDI and SysEx permission | Yes     |
| Safari and browsers on iOS           | Unavailable                             | Yes     |

USB editing requires HTTPS or localhost. Install the BOSS USB driver if your OS requires it. [Katana-100 MkII downloads](https://www.boss.info/us/products/katana-100_mk2/downloads/)

## Run locally

Use Bun 1.4.4 or newer.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the localhost URL printed in the terminal and select **Connect USB**. Without an amp, open **Library** to organize Live Sets and open `.tsl` and `.alb` files.

If another tab saves first, Muramasa refreshes the library and asks you to review and retry your change. If saved data cannot be read, open **Library** to download the original data or keep only the readable entries. Library saves require HTTPS or localhost.

## Edit over USB

1. Connect the powered Katana over USB and close BOSS Tone Studio or any other amp editor.
2. Select **Connect USB** and grant MIDI with System Exclusive (SysEx) access when your browser asks. Firefox may also ask you to approve a site permission add-on. Muramasa finds the Katana automatically. If no MIDI port is named for a Katana, it asks which ports to use and remembers your choice. If more than one Katana is connected, it asks each time.
3. Choose **Panel** or a memory in **Amp channels**. Muramasa selects channels over USB the way Tone Studio does, so the amp’s MIDI receive channel and program assignments don’t affect recall. Select the channel that is already playing to discard unsaved edits and reload its stored sound.
4. Select a block to edit it. Dropdowns, on/off buttons, and color switches send changes immediately. When you browse a dropdown with the arrow keys, the choice is sent after a short pause, on Enter, or when you leave the dropdown. Drag a knob and release it to send its new value, or use the arrow keys or numeric input.
5. If a write fails, use **Refresh patch** to read the latest sound from the amp. For amp-wide settings, use **Read settings**.

Hover over a block or focus it with the keyboard to reveal its power button. On touchscreens the button stays visible. Cabinet, Amp Solo, and Solo Delay settings are in the **Amp** block. In **Edit routing**, drop a marked block in its new position or choose a pattern from the menu. For tempo, open either delay and choose **Set delay time** when the tempo and division are ready.

While Muramasa writes amp memories or restores a backup, the browser asks before you leave the page. Edits affect the sound the Katana is currently playing. To save it to amp memory, select **Write to amp** at the top of the editor, choose a destination, name the patch, and confirm the overwrite. After an edit here or a change made on the amp to a stored channel’s sound, the editor shows **Unsaved edits** and asks before a channel recall replaces them.

## Save, share, and back up tones

- Select a stored channel such as **A1** in the editor. Open the **A1 memory** menu to rename that memory, export it as `.tsl`, or import a `.tsl` patch and confirm replacing the memory. Switch away and back to hear an imported patch.
- In **Library → Amp Live Sets**, create a set and capture the current patch, a stored channel, or all stored channels for your model. Capturing a stored channel leaves the current patch selected. Use a set’s **⋯** menu to rename, reorder, restore, or remove it, and a patch’s **⋯** menu to rename, reorder, copy, move, or remove it. Select several patches to copy, move, or remove them together.
- **Try on amp** and **Write to amp** appear beside each captured or imported patch in a Live Set. Use **Try on amp** to hear it or **Write to amp** to choose and overwrite a stored channel.
- Import Katana MkII, Katana Gen 3, and original Katana `.tsl` files. Muramasa converts original Katana tones to MkII when you import them. Live Sets captured from a Gen 3 export in Gen 3 format, and their **⋯** menu also offers a MkII export. Other sets export in MkII format. Muramasa accepts files up to 2 MiB and Live Sets with up to 256 imported patches. Tone Studio reads up to 15 patches per file. Import a MkII or Gen 3 Tone Studio `.alb` backup to recover its tones into a Live Set.
- Under **Amp backup**, download an `.alb` with Panel, stored memories, and amp-wide settings. MkII backups open in Tone Studio. Gen 3 backups use Gen 3 Tone Studio’s format but haven’t been checked in it yet, and original Katana backups only open in Muramasa. Open an `.alb` or a Muramasa JSON memory backup from an earlier version (eight-memory amps only) and review the restore before confirming. To restore from a Live Set, choose one with as many patches as your amp has memories and review the destinations before writing.

## Install and use offline

Open the production site once while online and wait for **Offline ready** in the footer. When a new release is available, reloading the page applies it if you haven’t started working yet. Once you have, the footer offers **Reload to update** instead. Use your browser’s install option when available, or reopen the cached site in a regular tab. Offline use includes the editor, local library, and USB editing with MIDI permission.

To try the production build locally, run `bun run build` and then `bun run preview`. Use the same browser profile and URL for the cached app and your saved presets.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development checks, hardware reports, and the release process.

## License

Copyright © 2026 Miguel Araujo. Muramasa is licensed under the [GNU General Public License, version 3 or later](LICENSE.txt) and comes without warranty. The GitHub logo is a trademark of GitHub, Inc., used under its [logo guidelines](https://brand.github.com/foundations/logo). The editor’s **License & source** panel links to the source for its release and the notices for bundled dependencies.
