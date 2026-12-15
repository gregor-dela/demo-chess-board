# Mobile app

iOS and Android wrap the existing web build with Capacitor 6. This delivery does not submit a listing to the App Store or Google Play.

## Offline play

The built files ship inside the app, so a game against the AI does not need a network. If `opening-book.json` fails to load on a cold start, the engine uses the lines compiled into the program. Balanced Black answers 1. e4 with 1...e5 from those lines. A move outside those lines, such as 1. a3, comes from search. The same path runs on iOS and Android.

## Room notifications

`roomTurnBody` returns a sentence only for the room where it is your turn and the room id is not blank:

```
Tvoj turn je v igri X proti Y (potek 2:15) - naredi potezo
```

X is the room id. Y is the opponent. The clock is the remaining time, written like 2:15. Any other room returns nothing. There is no room server in this delivery, so the app does not send the sentence yet. A later room caller should send that string.

On iOS, `AppDelegate` posts the device token and the registration error so the web view can read them. Turn on the Push Notifications capability for the App target. The token is not a server key, and this repository does not contain one.

## What you supply

Do not commit these. Keep them on the machine that signs the store binary.

- Apple Developer Team ID. Set it on the Xcode target under Signing & Capabilities, and turn on the Push Notifications capability for the App target.
- iOS signing certificate.
- iOS provisioning profile.
- APNs authentication key. Upload the `.p8` file to Firebase so iOS push can be sent. Leave the file out of git.
- Android upload keystore. Create it with Android Studio or `keytool`. Do not commit the `.jks` or `.keystore` file.
- Android keystore password. Put the store file path, alias, and passwords in `android/key.properties`. That file is gitignored.
- `google-services.json`. Download it from the Firebase project and place it at `android/app/google-services.json`.
- `GoogleService-Info.plist`. Download it from the same Firebase project and place it at `ios/App/App/GoogleService-Info.plist`.

## Build

On a Mac, install CocoaPods before `npx cap sync`. Without it, sync skips `pod install` and the Xcode project cannot link the iOS dependencies.

```bash
npm ci
npm run build
npx cap sync
npx cap open ios
npx cap open android
```

`npm run mobile:sync` builds the web app and copies it into both native projects. Open the iOS project on a Mac with Xcode. Open the Android project in Android Studio. The first simulator or emulator build can use the debug signing identity already on that machine. TestFlight, a Play Console upload, and a live push within one minute need the files above plus a room backend, which are outside this delivery.
