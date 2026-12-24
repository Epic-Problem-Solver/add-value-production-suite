/// <reference types="vite/client" />

declare const __BUILD_ID__: string
declare const __LIVE_SYNC_ENABLED__: boolean
declare const __SYNC_RELAY_URL__: string

declare module 'virtual:pwa-register' {
  export function registerSW(options?: {
    onNeedRefresh?: () => void
    onOfflineReady?: () => void
  }): (reloadPage?: boolean) => Promise<void>
}
