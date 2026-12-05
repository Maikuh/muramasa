# Muramasa – Editor for BOSS Katana

Edit your Katana over USB from a browser. Muramasa is currently tested on the **Katana-100 MkII with firmware v2.00**. You can explore the demo editor without an amp.

Open the [GitHub Pages editor](https://maikuh.github.io/muramasa/) for tagged releases or [run the current checkout locally](#run-locally).

## Features

- Recall **Panel and all eight amp memories** on the Katana-100 MkII.
- Edit the signal chain, switch blocks on and off, and set Green, Red, and Orange effect assignments.
- Shape your tone with the stock amp voices, 21 Sneaky Amps, cabinet resonance and contour, and a noise suppressor.
- Tap a BPM and choose independent note divisions for **Delay 1 and Delay 2** across all eight delay types.
- Edit **Global EQ** and **Line Out** settings that apply across amp channels.
- Try four editable demo tones, save copies in the browser library, and install the production app for offline use.

See the [Tone Studio feature comparison](docs/tone-studio-parity.md) for coverage and gaps.

## Compatibility

| Amp | USB editing |
| --- | --- |
| Katana-100 MkII, firmware v2.00 | Tested on hardware |
| Other Katana MkII models and firmware versions | Unverified |
| Original Katana, Katana Gen 3, and other Katana families | Unsupported |

| Browser | USB editing | Demo and library |
| --- | --- | --- |
| Chrome, Edge, and Firefox on desktop | Yes, with Web MIDI and SysEx permission | Yes |
| Safari and browsers on iOS | Unavailable | Yes |

USB editing requires HTTPS or localhost. Install the BOSS USB driver if your OS requires it. [Katana-100 MkII downloads](https://www.boss.info/us/products/katana-100_mk2/downloads/)

## Run locally

Use Bun 1.4.4 or newer.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the localhost URL printed in the terminal. To try the editor without hardware, pick a demo tone, open a block, and adjust its controls. Use **Save a copy** to add it to the **Library** in this browser.

## Edit over USB

1. Connect the powered Katana over USB and close BOSS Tone Studio or any other amp editor.
2. Select **Connect USB** and grant MIDI with System Exclusive (SysEx) access when your browser asks. Firefox may also ask you to approve a site permission add-on.
3. Choose **Panel** or a memory in **Amp channels**. Use **Recall settings** if the amp listens on a MIDI channel other than 1.
4. Select a block to edit it. Model changes, effect color changes, and power buttons take effect immediately. Knob and routing changes are staged until you select **Apply edits**.
5. After a panel or footswitch change, select **Refresh patch** to reload the current amp settings for that patch. Recall and refresh both clear staged edits.

Hover over a block or focus it with the keyboard to reveal its power button. On touchscreens the button stays visible. In **Edit routing**, drag blocks marked with a grip or choose a pattern from the menu. For tempo, open either delay, select **Stage time**, then **Apply edits**.

USB patch edits affect the temporary patch. Recalling another channel can replace those edits. Use Tone Studio to write amp memories or back them up. **Amp settings** applies Global EQ and Line Out changes across all channels.

## Install and use offline

Open the production site once while online and wait for **Offline ready** in the footer. Use your browser’s install option when available, or reopen the cached site in a regular tab. Offline use includes the editor, local library, and USB editing with MIDI permission.

To try the production build locally, run `bun run build` and then `bun run preview`. Use the same browser profile and URL for the cached app and your saved presets.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development checks, hardware reports, and the release process.
