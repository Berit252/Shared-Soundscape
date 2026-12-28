# Area Sound Collector · Shanghai

A shared sound tower built from Shanghai field recordings and cement tile patterns. Participants can add a sound from their own devices, listen together and share an interactive 3D carrier.

## GitHub Pages

[Play solo in your browser](https://berit252.github.io/Shared-Soundscape/). The main QR code opens a fresh tower on a second device. Choose **Save & share**, assemble the tower, then use **Share** to copy a link containing its block order and library sounds. Personal recordings and names stay in the current tab and disappear on reload. To collaborate in real time, start the room server below.

The [Pages workflow](.github/workflows/pages.yml) runs the tests and publishes the output of `npm run build:pages` on pushes to `main`. In the repository's Pages settings, select **GitHub Actions** as the source. To check the static build locally, run `npm run build:pages` followed by `npx playwright test tests/pages.spec.js` with Playwright Chromium installed.

## Start a shared session

Use Node.js 22.12 or later and a browser with Web Audio and WebGL 2. On Windows, double-click **Start Area Sound Collector.cmd**. The launcher builds the project, starts the local server and opens the main screen. Leave the terminal open during the session. For a fresh checkout or a terminal launch, run these commands from this folder.

```sh
npm ci
npm start
```

Use the URL printed by Vite. The preview port usually starts at 4173. Use a trusted Wi-Fi network where participants can reach the host computer. A firewall or client isolation on guest Wi-Fi can prevent phones from connecting. If the QR code picks a different network adapter, open the main screen from the Network URL of the desired adapter and keep the room query string.

1. **Join.** The main screen creates a six-character room. Keep its URL to reopen the session later. Click **Scan to join** to enlarge the QR code, copy the phone link, join by code or start another room. People using the code must be connected to this same server.
2. **Choose.** Phones open a lightweight sound picker. Listen to any of the 25 library sounds, choose a local audio file up to 20 MB or record up to 15 seconds with the microphone. Live microphone capture requires HTTPS or localhost. Over ordinary Wi-Fi HTTP, use a recording from the phone. A longer file is reduced to a continuous excerpt of up to 15 seconds before preview.
3. **Contribute.** An optional name and the selected clip go to the room only on **Send to tower**. The next free block takes the new tile, keeping the original 20/80 mix. The main screen also supports dragging a floating cube to choose a specific free block. A room accepts 54 contributions. Existing contributions are never replaced. Click the live counter to listen by name. Playback, free pulls and swaps stay on the device operating the tower.
4. **Save & share.** The current contributions and bottom-to-top block order are captured together. Tap or rotate the assembled carrier, select a contribution by name, and choose **Share** for its own QR code or link. Phones in the session also receive a shortcut to the latest save. Later additions will only appear in the live room or in a newer save.

## Data and hosting

One running Node process handles a session. Both Vite development and preview use the room service in [server/rooms.js](server/rooms.js). The main screen uses `?room=CODE`, the contributor view uses `?join=CODE`, and a saved carrier uses `?share=ID`. A link works while the receiving device can reach that server. A static copy of `dist/` or GitHub Pages alone cannot run the room service.

The server keeps room metadata, immutable carrier snapshots and mono WAV excerpts in `.area-data/` inside the project. The folder is ignored by Git and stays outside the build. Back it up together with the project to retain the archive. Reuse the same host and port for old links. The service is intended for a trusted installation. Anyone with a room link can contribute, and anyone with a carrier link can listen. Use only sounds that can be shared. There is no automatic expiry or public hosting.

Run `npm test` for tower, audio, room concurrency, persistence and snapshot tests. For development use `npm run dev`. Stop the server with Ctrl+C.

## Credits

See [field recordings](public/field/CREDITS.md), [library sounds](public/presets/CREDITS.md), [tile studies](FIELDNOTES.md) and [font license](public/fonts/OFL.txt).
