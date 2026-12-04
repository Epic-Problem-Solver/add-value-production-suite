import { registerSW } from 'virtual:pwa-register'
import { applyAppUpdate } from './ui/update'

let applyUpdate: ((reloadPage?: boolean) => Promise<void>) | null = null

export function listenForAppUpdate(onReady: () => void) {
  let update: (reloadPage?: boolean) => Promise<void> = async () => {}
  update = registerSW({
    onNeedRefresh() {
      applyUpdate = update
      onReady()
    },
  })
}

export function reloadReadyUpdate() {
  if (!applyUpdate) return Promise.resolve(false)
  return applyAppUpdate(applyUpdate)
}
