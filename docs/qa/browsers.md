# Browser and accessibility checks

The [1.0 scope decision](https://github.com/gregor-dela/demo-chess-board/issues/67#issuecomment-7738597783)
moved the remaining [device checks](https://github.com/gregor-dela/demo-chess-board/issues/70)
and [screen reader observations](https://github.com/gregor-dela/demo-chess-board/issues/72)
to [1.1](../MILESTONES.md#preneseno-iz-10). The release report still lists
these checks as outstanding. Automated gameplay and accessibility tests continue
to run for 1.0.

## Run the production checks

Use a clean checkout with full Git history and [Node.js 26](../../README.md#getting-started).
Run the following from the repository root.

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm run qa:release
```

With Google Chrome installed, use `npm run qa:release -- chrome` to replace
Chromium with Chrome. For pre-publication verification, set `RELEASE_SHA` to
the full approved commit from #67 and `RELEASE_VERSION=1.0.0` before running
the command. A mismatch fails before the build. The report checks versions,
release notes and the changelog marker, builds the app, runs browser and
[endgame checks](endgames.md), then compares the build checksums again.
It writes `qa-results.local/readiness.md` and invalidates the previous result
at the start of each run. Keep the report with the tested SHA.

[CI](../../.github/workflows/ci.yml) runs this job on PRs into `release/**`,
PRs from `release/**` to `main`, pushes to `release/**` and `main`, and manual workflow runs
after the Node 24 and 26 jobs succeed. The Actions summary identifies the checked-out commit. For PRs
the report labels GitHub's synthetic merge and shows the PR head separately.
Before tagging, use the push run on the approved commit. CI checks the event
SHA. Set the approved SHA and version explicitly for a local comparison.
Every build job checks the changelog marker. Use a merge commit to preserve
its history. The release check rejects any diagnostics on build stderr,
including npm notices, and checks stdout for warning labels, Browserslist
notices and Vite's `(!)` marker.
A local run needs separate evidence for both CI jobs. This command has no
publication step.

For faster iteration, run `npm run build` then `npm run test:browser -- chrome firefox webkit`.
The [runner](../../scripts/browser-smoke.mjs) accepts any subset of `chrome`,
`chromium`, `firefox` and `webkit`. It serves the existing `dist` on a loopback
port and uses a fresh browser context per scenario. Uncaught page errors,
missing browsers and failed assertions fail the run. Failures include the
scenario, browser and move history where available.

### What the report covers

Each desktop engine runs nine scenarios. Chromium or Chrome and WebKit
each add a touch scenario, giving 29 checks for a three-engine run.

- Board dimensions, rank and file labels, controls, reset and continued play.
  The mobile profiles test taps, viewport changes and undo/redo.
- Keyboard turn, check and mate status in the polite, atomic live region.
  Reset and promotion exercise focus, tab wrapping, Escape and confirmation.
  Both piece sets are checked at 320 × 240 CSS pixels, equivalent in layout
  to a 1280 × 960 window at 400% zoom.
- axe-core checks WCAG 2.0 and 2.1 A/AA rules on the initial board, AI
  controls and both dialogs. For undecided checks the report groups affected
  elements by reason and shows an example selector. See `AXE_TARGETS` in the
  run log for the full list.
  Inspect actual speech with the script below.
- [Gameplay](gameplay.md) includes checkmate with either AI color, history,
  special moves and a delayed worker completion during reset.

## Automated results · 15 December 2026

The [1.0 candidate `842b7e8`](https://github.com/gregor-dela/demo-chess-board/issues/70#issuecomment-7738326133)
passed all 29 scenarios on Fedora 44 with Chrome 158.0.8127.107, Firefox 159.0
and WebKit 27.2. The two touch scenarios used emulation. The
[release job](https://github.com/gregor-dela/demo-chess-board/actions/runs/49562425317/job/152606780784)
also passed on this commit.

### Earlier run on e4630d0

The [combined candidate e4630d0](https://github.com/gregor-dela/demo-chess-board/issues/67#issuecomment-7733719150)
passed all eleven scenarios, including three high-zoom checks. Its production build
had no Browserslist warning. For later revisions, record new results against the
tested commit in [#67](https://github.com/gregor-dela/demo-chess-board/issues/67).

### Earlier run on 660cc4b

Application commit `660cc4b2b0eb1af3f3e11c916ffc444fdb1f08b1` on a Fedora Linux 44
x86-64 VM with Node.js 24.19.0 and Playwright 1.65.1. The build succeeded with the
existing Browserslist data warning. Two runs of
`node scripts/browser-smoke.mjs chrome firefox webkit` passed all eight scenarios.
All dimensions below are CSS pixels.

| Browser or engine | Profile and viewport | Scenarios | Result |
| --- | --- | --- | --- |
| Google Chrome 158.0.8127.107 | Linux desktop 1366×900 | Keyboard, dialogs, drag and mate | Pass |
| Firefox 159.0 (Playwright build 1572) | Linux desktop 1366×900 | Keyboard, dialogs, drag and mate | Pass |
| WebKit 27.2 (Playwright build 2388) | Linux desktop 1366×900 | Keyboard, dialogs, drag and mate | Pass |
| Google Chrome 158.0.8127.107 | Emulated Pixel 7, 412×839 → 839×412 → 412×839 | Touch, resize, history, reset | Pass |
| WebKit 27.2 | Emulated iPhone 13, 390×664 → 664×390 → 390×664 | Touch, resize, history, reset | Pass |

Playwright used Ubuntu 24.04 fallback builds on Fedora. WebKit ran with temporary
copies of Ubuntu's libicu74 and libjpeg-turbo8. Host validation was skipped for the
missing GStreamer libav plugin. These tests do not exercise media playback.
Linux WebKit cannot certify Safari. Playwright touch and viewport changes cannot
verify a physical phone, native rotation or mobile browser controls.

<details>
<summary>Production asset checksums (SHA-256)</summary>

```text
1b143ebd6d7f8c428b192d9cee2949ab4ca932b97402c1bdd804305960661a7f  dist/assets/aiWorker-ThTUZLdY.js
28af531f6d9f343cdaa819183a27bf92cbcc4936efe7a8fce08b14b280fcd6c0  dist/assets/index-BUb2hN0j.js
02e54ca21b98d4368582726d8fab6c7564eeec8fbf015d8230fb9a38bf68fd32  dist/assets/index-acSFcn-t.css
```

</details>

On `5a86a097cc10a1f989ac0ec8fb005bd4dae1e42d`, WebKit left keyboard focus on
the reset opener in five of five isolated attempts. The dialog's focus timer could
fire before its portal mounted. The [regression test](../../src/components/__tests__/ConfirmationDialog.focus.test.tsx)
failed before the fix. After the fix, the browser checks verified initial focus,
Tab wrapping, Escape, confirmation and return to the opener.

## Manual release matrix

For 1.1, record the date, exact SHA, hardware, OS, browser version, observed
result and any defect link in #70. Record one complete reader session with
VoiceOver **or** NVDA in #72. Include the reader version and review the
contrast and empty capture lists flagged for manual inspection by axe-core.

| Target | Date and SHA | Device, OS and browser versions | Result and defect link |
| --- | --- | --- | --- |
| Safari on macOS | — | — | Pending |
| Safari on iOS | — | — | Pending on a real device |
| Chrome on Android | — | — | Pending on a real device |
| VoiceOver or NVDA | — | Include reader version and interaction mode | Speech and focus observations pending |

Open the candidate's production URL. For a local desktop run, use
`npm run preview -- --host 127.0.0.1 --port 0` after building.
Use the deployed candidate at the same SHA for phones.

1. Verify the starting position, visible pieces and rank/file labels. Scroll to the
   settings, history and reset controls. Check that controls are readable and usable.
2. On desktop, drag e2 to e4. Click the remaining moves in
   [Scholar's mate](https://github.com/gregor-dela/demo-chess-board/pull/58)
   with `e7–e5, f1–c4, b8–c6, d1–h5, g8–f6, h5–f7`. Check the final history
   entry `Qxf7#` and White's win.
3. On phones, tap e2 then e4 in portrait. Rotate to landscape and confirm the move
   survived. Tap e7 then e5, rotate back and check the board and controls again.
   Undo and redo the black pawn move.
4. Choose **Reset game** and confirm. Expect White to move, the starting pieces
   and an empty move history. Check that a new move is possible.

### Keyboard and reader script

Start with the reader enabled. Use Tab to enter the board, arrows to navigate,
Enter to select and Space to move. Record the **actual words heard** below,
including omissions or repeats. The automated checks inspect the polite, atomic
status region and focus. They cannot establish what the reader speaks.

| Action | Expected status content | Actual speech |
| --- | --- | --- |
| Start, then e2–e4 | White to move, then Black to move | Pending |
| d7–d5, f1–b5 | Black to move, King in check. History shows Bb5+ | Pending |
| Reset and play the full mate line above by keyboard | Checkmate — White wins! | Pending |

- **Reset** — While in check, Tab to Reset game and press Enter. Focus should land
  on Reset Game inside the dialog. Tab should wrap to Cancel and Shift+Tab back.
  Escape must preserve check and restore focus to the opener. Reopen, confirm
  with Enter and verify the same focus return. Shift+Tab back to the board.
- **Promotion** — From a new game play
  `a2–a4, h7–h5, a4–a5, h5–h4, a5–a6, h4–h3, a6xb7, h3xg2, b7xa8`.
  Focus should land on White Queen. Shift+Tab wraps to Confirm queen and Tab
  returns to White Queen. Escape returns focus to a8 with the pawn still on b7.
  Retry b7xa8, press Right for White Rook, Tab to Confirm rook and press Enter.
  Expect a focused white rook on a8. Continue with b8–c6.
