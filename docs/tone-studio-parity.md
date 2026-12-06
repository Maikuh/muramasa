# BOSS Tone Studio feature comparison

This comparison covers the Katana-100 MkII. Muramasa’s hardware-tested target is firmware v2.00. The Tone Studio column follows the [BOSS Tone Studio for Katana MkII manual](https://static.roland.com/assets/media/pdf/BTS_KTN-Mk2_eng07_W.pdf). Availability can vary by amp model and firmware.

The [compatibility list](../README.md#compatibility) tracks checks for the other MkII models. The Katana-50 MkII uses two memories per bank. The 50 MkII EX uses four per bank. Both 50 variants omit the effects loop controls, and the standard 50 omits GA-FC assignments.

**Available** means Muramasa supports the listed workflow. **Partial** means it covers some controls or steps. **Missing** means that workflow needs Tone Studio.

See the [ordered implementation plan](parity-plan.md) for the implementation order and verification status.

## Live editing

| Feature | BOSS Tone Studio | Muramasa | Current coverage |
| --- | --- | --- | --- |
| Panel and channel recall | Recall Panel and saved sounds | Available | Shows names and recalls Panel, A1–A4, and B1–B4 |
| Stock amp voices | Five voices and their variations | Available | All ten voices with gain, volume, bass, middle, treble, and presence |
| Cabinet resonance and contour | Resonance and three editable Contour presets | Available | Vintage, Modern, and Deep with Contour type and frequency shift |
| Noise suppressor | Bypass, threshold, and release | Available | Immediate bypass and editable threshold and release |
| Signal chain | Firmware chain patterns and block positions | Available | Seven patterns with EQ 1, EQ 2, Pedal FX, and FX loop positions |
| Effect colors | Choose and assign three colors per effect | Available | Green, Red, and Orange model assignments. Delay 2 and Reverb share the selector and layer settings |
| Booster | Model selection and booster parameters | Available | Drive, Bottom, Tone, Solo, effect level, and direct mix |
| Mod and FX | Algorithm selection and per-algorithm parameters | Available | 31 models and their individual controls on both blocks, including custom Harmonist scales and the shared key |
| Delay 1 and Delay 2 | Delay types and type-specific parameters | Available | All eight types with high cut, Pan tap time, modulation rate and depth, and SDE-3000 settings where applicable |
| Reverb | Reverb types and detailed parameters | Available | Includes low cut, high cut, and Spring Color |
| Patch EQ 1 and EQ 2 | Edit both patch EQs | Available | Independent placement, bypass, parametric EQ, and graphic EQ in half-decibel steps |
| Pedal FX | Edit pedal effects and their parameters | Available | Pedal Wah, Pedal Bend, and Wah 95E with model-specific controls |
| Send/return loop | Placement, mode, and levels | Available | Placement, bypass, Series or Parallel mode, and independent send and return levels |
| Amp Solo | Solo, Solo level, and Solo EQ | Available | Independent Solo switch, level, and three-band EQ |
| Artist Solo Delay | Dedicated Solo Delay with carryover, filter, and modulation | Available on Artist MkII and Artist MkII Head | Separate editor and bypass. Edits and file round-trips verified with simulated MIDI |
| Sync after amp-side changes | Connected editor refreshes its current state | Available | Refreshes from patch and channel messages the amp reports and stops queued writes when the amp changes a control being edited |

## Memories and library

| Feature | BOSS Tone Studio | Muramasa | Current coverage |
| --- | --- | --- | --- |
| Write the current sound to amp memory | Write and name the edited tone | Available | **Editor → Write to amp** captures the currently playing patch, prompts for a destination and name, then verifies the stored result. Direct workflow tested with simulated MIDI |
| Write a Live Set patch to amp memory | Transfer a library tone to the amp | Available | **Library → Amp Live Sets →** select a populated set. **Write to amp** appears on each captured or imported patch row. Choose and confirm the destination |
| Capture and organize amp tones | Import from the amp and organize Live Sets | Available | Capture the current patch, one stored patch, or all eight. Rename and reorder sets, and organize patches individually or in batches. Audition directly in the temporary patch |
| Transfer `.tsl` files | Import and export Live Sets, including import from original Katana models | Available | Imports MkII revisions 0000–0002, converts original Katana 1.0.0 Live Sets to MkII, and exports MkII revision 0002 |
| Back up and restore amp memories | Import the amp’s tones as a Live Set and restore them | Available | Eight-slot restore from an eight-patch Live Set or a Muramasa JSON backup, with a destination preview and per-slot verification |
| All Data Backup | Export and restore Panel, stored tones, and amp-wide settings in an `.alb` file | Available for v2.00 | Download a Tone Studio-compatible backup, review and restore its slots and supported amp-wide settings, or recover its tones into a Live Set |

## Amp-wide settings

| Feature | BOSS Tone Studio | Muramasa | Current coverage |
| --- | --- | --- | --- |
| Global EQ | Global preset selection, EQ type, and position | Available | Three colors, parametric or ten-band graphic EQ, and input, output, Line Out, or speaker placement |
| Line Out | Air Feel and custom mic settings | Available | Rec, Live, and Blend, plus two custom mic memories |
| USB audio and MIDI configuration | USB audio routing and MIDI settings | Available | USB levels, routing and loopback, MIDI receive channel, CC assignments, and memory program numbers |
| Power Amp In filtering | Power Amp In system settings | Available | High-pass slope and frequency with input gain |
| Artist Power Control | Customize the middle power switch position | Available on Artist MkII and Artist MkII Head | 10–90% in 10% steps. Edits and backup verified with simulated MIDI |
| Knob, footswitch, and expression assignments | Panel knob, rear jack, GA-FC, and GA-FC EX controls | Available on compatible models | Effect-knob targets, footswitch and expression assignments, per-effect heel and toe limits, GA-FC EX Expand inputs, MIDI CC assignments, and amp-wide function-mode switches |

## Muramasa extras

| Feature | Muramasa |
| --- | --- |
| Sneaky Amps | 21 additional models in the Amp type menu |
| Tap tempo and note divisions | One editor BPM with independent divisions for both delays. Use Set delay time to send the calculated value to the selected delay. Recall loads the stored delay times |
| Browser demo and offline use | Four editable demo tones, local presets, and an installable production app |
