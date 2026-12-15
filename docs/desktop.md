# Desktop app

`npm run dev` and `npm run build` stay the Vite app. The desktop window is a separate command.

```bash
npm run desktop:dev
npm run desktop:build
```

The window is a Tauri shell around the same React app. File, Open PGN reads a `.pgn` file. File, Save PGN writes the current game and keeps a copy in the app data `games` directory. File, Export archive zips that directory. The tray icon shows the window or quits.

On Linux the build needs the WebKit and GTK packages Tauri documents for the distro, plus the appindicator package used by the tray.

## What you must supply

The unsigned installers do not need a key. None of the values below belong in git. Create them on your machine and store the private ones as GitHub Actions secrets.

| Name | Where it lives | When it is needed |
| --- | --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | GitHub Actions secret from `npx tauri signer generate` | Automatic updates |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | GitHub Actions secret | Only if that key has a password |
| Updater public key | `src-tauri/tauri.conf.json` in the change that turns updates on | Automatic updates |
| `APPLE_CERTIFICATE` | Secret, base64 of the Developer ID Application `.p12` | Signed macOS build |
| `APPLE_CERTIFICATE_PASSWORD` | Secret | That `.p12` |
| `APPLE_SIGNING_IDENTITY` | Secret, Developer ID Application identity | `codesign` |
| `APPLE_ID` | Secret | Notarization |
| `APPLE_PASSWORD` | Secret, app-specific password | `notarytool` |
| `APPLE_TEAM_ID` | Secret | Notarization |

There is no Windows certificate in this version. The `.msi` is unsigned. There is no Dropbox or Google account. Save the `.pgn` or the zip into a folder you already sync.

## Updates stay off

`src-tauri/Cargo.toml` does not depend on the updater plugin. `bundle.createUpdaterArtifacts` is false. The config has no updater public key and no update URL. `.github/workflows/desktop.yml` does not receive a signing key.

Turn updates on in one later change: generate the key pair outside the repo, store the private key as the secret, add the plugin, put the public key and the GitHub Releases URL in `tauri.conf.json`, and set `createUpdaterArtifacts` to true. Until that change, the binary does not check for updates.

Apple notarization is not part of this version. The macOS job still builds a `.dmg`. Gatekeeper will warn until the Apple secrets exist. The 10x memory comparison is not measured here.
