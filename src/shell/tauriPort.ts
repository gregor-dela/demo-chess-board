import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { createDesktopFilePort, type FilePort } from './files'

export const tauriFilePort = (): FilePort =>
  createDesktopFilePort((command, args) => invoke(command, args))

export const tauriMenuSubscribe = (handler: (id: string) => void): (() => void) => {
  let stop = () => {}
  void listen<string>('menu', (event) => handler(event.payload)).then((unlisten) => {
    stop = unlisten
  })
  return () => stop()
}
