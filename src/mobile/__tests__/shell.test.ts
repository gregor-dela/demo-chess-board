import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import capacitorConfig from '../../../capacitor.config'

const SECRET_PATHS = [
  'google-services.json',
  'GoogleService-Info.plist',
  '*.keystore',
  '*.jks',
  '*.p8',
  '*.p12',
  '*.mobileprovision',
  'android/key.properties',
] as const

const OWNER_SUPPLIES = [
  'Apple Developer Team ID',
  'iOS signing certificate',
  'iOS provisioning profile',
  'Android upload keystore',
  'Android keystore password',
  'google-services.json',
  'GoogleService-Info.plist',
  'APNs authentication key',
] as const

describe('Capacitor shell', () => {
  test('packages the web build and does not embed a signing or push secret', () => {
    expect(capacitorConfig).toEqual({
      appId: 'si.tomazb.demochessboard',
      appName: 'Chess',
      webDir: 'dist',
      server: { androidScheme: 'https' },
      plugins: {
        PushNotifications: {
          presentationOptions: ['badge', 'sound', 'alert'],
        },
      },
    })
  })

  test('git ignores signing keys and push secret files', () => {
    const ignore = readFileSync('.gitignore', 'utf8')
    for (const entry of SECRET_PATHS) {
      expect(ignore).toContain(entry)
    }
  })

  test('the mobile doc names every file the owner supplies outside git', () => {
    const doc = readFileSync('docs/mobile.md', 'utf8')
    for (const item of OWNER_SUPPLIES) {
      expect(doc).toContain(item)
    }
    expect(doc).toContain('Do not commit')
    expect(doc).toContain('App Store')
    expect(doc).toContain('Google Play')
  })
})
