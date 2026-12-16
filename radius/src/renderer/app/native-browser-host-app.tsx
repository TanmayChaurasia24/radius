import * as React from 'react'

import { rendererAuthSessionStore } from '@renderer/features/auth/renderer-auth-session-store'
import {
  rendererNativeBrowserShellModeStore,
  type NativeBrowserShellFailure,
} from '@renderer/features/native-shell/native-browser-shell-mode'
import { useBrowserShellBenchmarkBridge } from '@renderer/features/tabs/hooks/use-browser-shell-benchmark-bridge'
import { useBrowserTabRuntime } from '@renderer/features/tabs/hooks/use-browser-tab-runtime'

import { useBrowserWindowFramePresentation } from './browser-window-frame-presentation'

const CompatibilityAuthGate = React.lazy(async () => {
  const module = await import('./AuthGate')
  return { default: module.AuthGate }
})

function NativeAuthLoading() {
  return (
    <main className="radius-auth-splash" aria-label="Loading Radius Browser" aria-busy="true">
      <div className="radius-auth-splash__logo" aria-hidden="true" />
    </main>
  )
}

function NativeAuthBoundary({
  children,
  failure,
}: {
  children: React.ReactNode
  failure: NativeBrowserShellFailure | null
}) {
  const auth = React.useSyncExternalStore(
    rendererAuthSessionStore.subscribe,
    rendererAuthSessionStore.getSnapshot,
    rendererAuthSessionStore.getSnapshot,
  )

  React.useEffect(() => {
    rendererAuthSessionStore.start()
  }, [])

  if (auth.session.authenticated || auth.session.authDisabled) return <>{children}</>
  if (failure) return <NativeBrowserShellFailurePanel failure={failure} />
  if (auth.checking) return <NativeAuthLoading />
  return (
    <React.Suspense fallback={<NativeAuthLoading />}>
      <CompatibilityAuthGate>{children}</CompatibilityAuthGate>
    </React.Suspense>
  )
}

/**
 * Explicit recovery view rendered on regular macOS browser windows when the
 * AppKit shell fails to attach or rejects a subsequent state update.
 */
export function NativeBrowserShellFailurePanel({
  failure,
  onReload = () => window.location.reload(),
  onRetry = () => {
    rendererNativeBrowserShellModeStore.retry()
  },
}: {
  failure: NativeBrowserShellFailure
  onReload?: () => void
  onRetry?: () => void
}) {
  const title = failure.phase === 'attach'
    ? 'The native browser shell could not attach to this window.'
    : 'The native browser shell stopped updating this window.'

  return (
    <main
      role="alert"
      className="native-shell-failure"
      aria-label="Native browser shell unavailable"
      data-native-shell-failure=""
      data-native-shell-failure-phase={failure.phase}
    >
      <div className="native-shell-failure__card">
        <h1 className="native-shell-failure__title">{title}</h1>
        <p className="native-shell-failure__description">
          Retry attaching the macOS window shell or reload this window.
        </p>
        <pre className="native-shell-failure__reason" data-native-shell-failure-reason="">
          {failure.reason}
        </pre>
        <div className="native-shell-failure__actions">
          <button
            type="button"
            className="native-shell-failure__button native-shell-failure__button--secondary"
            data-native-shell-reload=""
            onClick={onReload}
          >
            Reload Window
          </button>
          <button
            type="button"
            className="native-shell-failure__button native-shell-failure__button--primary"
            data-native-shell-retry=""
            onClick={onRetry}
          >
            Retry Native Shell
          </button>
        </div>
      </div>
    </main>
  )
}

/**
 * Service-only renderer host for the AppKit browser window.
 *
 * AppKit owns persistent shell geometry. This root keeps browser/chat services
 * alive while contributing no visible chrome unless native attachment/update
 * fails and needs an explicit recovery prompt.
 */
function NativeBrowserContentHost({ failure }: { failure: NativeBrowserShellFailure | null }) {
  const { frameStyle, privateBrowsing, windowContext } = useBrowserWindowFramePresentation()
  return (
    <div
      className="native-browser-content-host window-frame"
      data-app-mode={windowContext.mode}
      data-native-browser-content-host=""
      data-native-sidebar-mode="native"
      data-native-sidebar-reason={failure ? 'native-shell-unavailable' : 'native-content-root'}
      data-native-shell-failure-phase={failure?.phase}
      data-private-browsing={privateBrowsing ? 'true' : 'false'}
      style={frameStyle}
    >
      {failure ? <NativeBrowserShellFailurePanel failure={failure} /> : null}
    </div>
  )
}

function NativeBrowserRuntimeHost({ children }: { children: React.ReactNode }) {
  const { windowContext } = useBrowserWindowFramePresentation()
  const { currentProfile, runtime } = useBrowserTabRuntime({
    compatibilityTabPresentation: false,
    closeWindowOnLastTab: windowContext.mode === 'page-popup',
    initialUrl: windowContext.mode === 'page-popup' ? windowContext.url : undefined,
  })
  useBrowserShellBenchmarkBridge(runtime, {
    enabled: window.browserShell.isTestBridgeEnabled,
    currentProfileId: currentProfile?.id,
  })
  return <>{children}</>
}

export default function NativeBrowserHostApp() {
  const nativeShellMode = React.useSyncExternalStore(
    rendererNativeBrowserShellModeStore.subscribe,
    rendererNativeBrowserShellModeStore.getSnapshot,
    rendererNativeBrowserShellModeStore.getSnapshot,
  )

  React.useEffect(() => {
    if (nativeShellMode.failure) {
      document.querySelector('[data-window-startup-splash]')?.remove()
    }
  }, [nativeShellMode.failure])

  return (
    <NativeAuthBoundary failure={nativeShellMode.failure}>
      <NativeBrowserRuntimeHost>
        <NativeBrowserContentHost failure={nativeShellMode.failure} />
      </NativeBrowserRuntimeHost>
    </NativeAuthBoundary>
  )
}
