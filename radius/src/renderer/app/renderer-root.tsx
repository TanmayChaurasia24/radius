import * as React from 'react'

import { rendererNativeBrowserShellModeStore } from '@renderer/features/native-shell/native-browser-shell-mode'

const NativeBrowserHostApp = React.lazy(async () => {
  const module = await import('./native-browser-host-app')
  return { default: module.default }
})

const CompatibilityBrowserApp = React.lazy(async () => {
  const module = await import('./App')
  return { default: module.default }
})

function RendererRootFallback() {
  return (
    <main className="radius-auth-splash" aria-label="Loading Radius Browser" aria-busy="true">
      <div className="radius-auth-splash__logo" aria-hidden="true" />
    </main>
  )
}

/**
 * The only persistent renderer-root decision. Regular macOS browser windows
 * always use the native AppKit host and never load the compatibility shell;
 * standalone PWA windows and non-macOS platforms use CompatibilityBrowserApp.
 */
export default function RendererRoot() {
  const nativeShellMode = React.useSyncExternalStore(
    rendererNativeBrowserShellModeStore.subscribe,
    rendererNativeBrowserShellModeStore.getSnapshot,
    rendererNativeBrowserShellModeStore.getSnapshot,
  )

  return (
    <React.Suspense fallback={<RendererRootFallback />}>
      {nativeShellMode.mode === 'native'
        ? <NativeBrowserHostApp />
        : <CompatibilityBrowserApp />}
    </React.Suspense>
  )
}
