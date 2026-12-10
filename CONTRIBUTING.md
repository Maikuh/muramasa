# Contributing to Muramasa

## Development setup

Use Bun 1.4.4 or newer. CI uses the exact version declared in `package.json`.

```sh
bun install --frozen-lockfile
bun run dev
```

Use Bun for dependency changes. Pin new direct dependencies to exact versions and include the matching `bun.lock` changes.

## Check your changes

Run the same checks as CI before opening a pull request against `main`.

```sh
bun run check
bun run lint
bun run format:check
bun test
bunx playwright install chromium firefox --only-shell
bun run test:browser
bun run build
```

Run `bun run format` to fix formatting. The build writes to `dist/`. Use `bun run preview` to check the production app and offline behavior. The unit and browser tests simulate MIDI and run without an amplifier. On Linux, add `--with-deps` when installing Chromium if system dependencies are missing.

Keep SysEx framing, address maps, parsing, and the MIDI queue in plain TypeScript under `src/lib/`. The [architecture notes](docs/architecture.md) map the modules and data flow. For a protocol change, include a packet fixture or mock amp test that covers the behavior. Bench checks should record the amp model, firmware, and readback observed. Update the README or the [parity table](docs/tone-studio-parity.md) when a change affects compatibility or feature coverage.

## Report a problem or open a pull request

Include the Muramasa version from the footer, browser, OS, and steps to reproduce. For USB issues, include the amp model, firmware version, and whether the issue occurred on Panel or a memory. Muramasa logs MIDI traffic at the browser console’s Verbose level with `[usb]`, `[recall]`, and `[gen3]` prefixes. Those lines help most with original Katana and Gen 3 reports, which have no hardware coverage yet. In a pull request, describe the user-visible change and which checks ran. For hardware changes, identify what you tested on an amp and what you verified with simulated MIDI.

## Release to GitHub Pages

CI runs for pull requests into `main` and every push to `main`. The Pages workflow checks, builds, and deploys the commit referenced by a pushed `v*` tag. Muramasa’s GitHub Pages source and tag rule are already configured.

1. Set the version in `package.json`, merge the release commit into `main`, and wait for CI to pass. The package version is shown in the app footer.
2. From the release commit on `main`, create and push a matching annotated tag. For example, for version `0.1.0`:

   ```sh
   git tag -a v0.1.0 -m "Muramasa v0.1.0"
   git push origin v0.1.0
   ```

3. Check **Deploy to GitHub Pages** in the repository’s Actions tab. Open the URL from its deployment job and verify that the editor loads and the footer shows the release version.

For a fork, choose **GitHub Actions** under **Settings → Pages → Build and deployment → Source**. If the `github-pages` environment restricts deployments, allow tags matching `v*` in its deployment rules. [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Environment rules](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
