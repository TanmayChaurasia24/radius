import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

import { EMPTY_NATIVE_PANE_TOOLBAR_LAYOUT } from '../../src/renderer/features/native-shell/native-single-pane-layout-store.ts'
import type { NativeBrowserShellState } from '../../src/shared/native-shell/contracts.ts'
import { NATIVE_BROWSER_SHELL_PROTOCOL_VERSION } from '../../src/shared/native-shell/contracts.ts'
import { NativeBrowserShellApplicationBootstrap } from '../../src/renderer/features/native-shell/native-browser-shell-application-bootstrap.ts'
import { rendererAuthSessionStore } from '../../src/renderer/features/auth/renderer-auth-session-store.ts'
import { rendererNativeBrowserShellModeStore } from '../../src/renderer/features/native-shell/native-browser-shell-mode.ts'
import {
  NativeBrowserShellSessionController,
  type NativeBrowserShellTransport,
} from '../../src/renderer/features/native-shell/native-browser-shell-session.ts'
import { NativeBrowserShellTabsBridgeStore } from '../../src/renderer/features/native-shell/native-browser-shell-tabs-bridge.ts'
import type { NativeBrowserShellTabsSource } from '../../src/renderer/features/native-shell/native-browser-shell-tabs-source.ts'
import { RendererWindowContextStore } from '../../src/renderer/features/native-shell/renderer-window-context-store.ts'
import { RendererWindowTrafficLightController } from '../../src/renderer/features/native-shell/renderer-window-traffic-light-controller.ts'

let compatibilityAppImportCount = 0
let compatibilityAppMountCount = 0

  ; (globalThis as Record<string, unknown>).__radiusTestReact = React
  ; (globalThis as Record<string, unknown>).__radiusTestCompatibilityImported = () => {
    compatibilityAppImportCount += 1
  }
  ; (globalThis as Record<string, unknown>).__radiusTestCompatibilityMounted = () => {
    compatibilityAppMountCount += 1
  }

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parentURL = context.parentURL ?? ''
    if (specifier === './App' && parentURL.endsWith('/renderer-root.tsx')) {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,const React = globalThis.__radiusTestReact; globalThis.__radiusTestCompatibilityImported(); export default function CompatibilityStub() { React.useEffect(() => { globalThis.__radiusTestCompatibilityMounted(); }, []); return React.createElement("div", { className: "tabs-sidebar", "data-native-sidebar-mode": "react" }); }',
      }
    }
    if (specifier === '@renderer/features/tabs/hooks/use-browser-tab-runtime') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export function useBrowserTabRuntime() { return { currentProfile: { id: "default" }, runtime: {} }; }',
      }
    }
    if (specifier === '@renderer/features/tabs/hooks/use-browser-shell-benchmark-bridge') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export function useBrowserShellBenchmarkBridge() {}',
      }
    }
    if (specifier === './browser-window-frame-presentation' && parentURL.endsWith('/native-browser-host-app.tsx')) {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export function useBrowserWindowFramePresentation() { return { frameStyle: {}, privateBrowsing: false, windowContext: { mode: "browser" } }; }',
      }
    }
    return nextResolve(specifier, context)
  },
})

const dom = new JSDOM(
  '<!doctype html><html><body><div id="app"><main class="radius-auth-splash" data-window-startup-splash></main></div></body></html>',
  { url: 'http://127.0.0.1/' },
)
const globals = globalThis as Record<string, unknown>
for (const key of ['window', 'document', 'HTMLElement', 'HTMLButtonElement', 'Node', 'Event']) {
  globals[key] = (dom.window as unknown as Record<string, unknown>)[key]
}
globals.IS_REACT_ACT_ENVIRONMENT = true
Object.assign(dom.window, {
  browserShell: {
    isTestBridgeEnabled: false,
    auth: {
      getSession: async () => ({
        authenticated: true,
        user: { id: 'u1', email: 'test@example.test', firstName: 'Test', lastName: 'User' },
        expiresAt: Date.now() + 60_000,
        sessionId: 'sess-1',
        pendingEmailVerification: null,
      }),
      onChanged: () => () => { },
      markLoginCompleted: () => { },
    },
  },
})

const { default: RendererRoot } = await import('../../src/renderer/app/renderer-root.tsx')

async function flushPromises(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 10))
}

function makeState(revision = 1): NativeBrowserShellState {
  return {
    protocolVersion: NATIVE_BROWSER_SHELL_PROTOCOL_VERSION,
    revision,
    nativeRevision: revision,
    nativeLayoutRevision: revision,
    shellId: 'native-failure-test',
    profileName: 'Profile',
    accentColor: '#3366ff',
    dark: false,
    sidebarCollapsed: false,
    activeTabId: null,
    sidebarWidth: 220,
    sidebarMinimumWidth: 180,
    contentFullscreen: false,
    contentFullscreenWebContentsId: null,
    browserContentHidden: false,
    singlePaneLayout: {
      ...EMPTY_NATIVE_PANE_TOOLBAR_LAYOUT,
      layoutRevision: 1,
      enabled: false,
      targetWebContentsId: null,
    },
    splitPaneToolbars: [],
    addressBarPresentation: {
      tabId: null,
      url: '',
      displayTitle: null,
      displaySubtitle: null,
      displayPathLabel: null,
      displayPathLabelTrailingSlash: false,
      loading: false,
      loadProgress: 1,
      zoomPercent: null,
      zoomSequence: null,
      zoomCommand: null,
      zoomOccurredAtMs: null,
    },
    nativeSplitControlEnabled: true,
    projectsCollapsed: false,
    downloadsPresentation: { visible: false, showProgress: false, progress: 0, progressCompletionMs: 0, shimmering: false },
    updatePresentation: { visible: false, busy: false, label: 'Update', tooltip: '' },
    bookmarkBar: { revision: 0, visibility: 'never', items: [] },
    tabs: [],
    tabGroups: [],
    tabSections: [],
    splitLayout: {
      slots: [],
      activeSlotId: null,
      focusedCellId: null,
    },
  }
}

class ControllableTransport implements NativeBrowserShellTransport {
  readonly hiddenShellIds: string[] = []
  readonly hideCalls: Array<{ shellId: string; reset: boolean }> = []
  readonly shownStates: NativeBrowserShellState[] = []
  readonly updatedStates: NativeBrowserShellState[] = []
  showHandler: (state: NativeBrowserShellState) => Promise<boolean> = async () => true
  updateHandler: (state: NativeBrowserShellState) => Promise<boolean> = async () => true

  acknowledgeCommand = async (): Promise<boolean> => true
  hide = async (shellId: string, options?: { reset?: boolean }): Promise<boolean> => {
    this.hiddenShellIds.push(shellId)
    this.hideCalls.push({ shellId, reset: options?.reset === true })
    return true
  }
  onIntent = (): (() => void) => () => { }
  show = (state: NativeBrowserShellState): Promise<boolean> => {
    this.shownStates.push(state)
    return this.showHandler(state)
  }
  update = (state: NativeBrowserShellState): Promise<boolean> => {
    this.updatedStates.push(state)
    return this.updateHandler(state)
  }
}

function resetSplash(): void {
  if (!document.querySelector('[data-window-startup-splash]')) {
    const splash = document.createElement('main')
    splash.className = 'radius-auth-splash'
    splash.setAttribute('data-window-startup-splash', '')
    document.body.appendChild(splash)
  }
}

function setupFailureHarness(t: test.TestContext) {
  t.mock.method(console, 'error', () => { })
  compatibilityAppImportCount = 0
  compatibilityAppMountCount = 0
  resetSplash()

  rendererNativeBrowserShellModeStore.retry()
  rendererNativeBrowserShellModeStore.configure({
    isStandaloneWindow: false,
    pagePopupWindow: false,
    platform: 'darwin',
  })
  rendererAuthSessionStore.start()

  const transport = new ControllableTransport()
  const sessionController = new NativeBrowserShellSessionController(transport)
  const bridge = new NativeBrowserShellTabsBridgeStore()
  const windowContext = new RendererWindowContextStore()
  windowContext.resolve({ mode: 'browser' })

  const trafficLightVisibility: boolean[] = []
  const trafficLightController = new RendererWindowTrafficLightController(
    {
      setVisible: async (visible) => {
        trafficLightVisibility.push(visible)
        return true
      },
    },
    windowContext,
    rendererNativeBrowserShellModeStore,
  )

  let revision = 1
  const source = {} as NativeBrowserShellTabsSource
  let appStops = 0
  let latestOnUnavailable: ((reason: string, phase: 'attach' | 'update') => void) | null = null
  const bootstrap = new NativeBrowserShellApplicationBootstrap(
    bridge,
    rendererNativeBrowserShellModeStore,
    {
      stop: () => {
        appStops += 1
        sessionController.stop()
      },
      update: (binding) => {
        latestOnUnavailable = binding.onUnavailable
        sessionController.update({
          state: makeState(revision),
          onIntent: async () => ({
            status: 'accepted',
            acceptedRevision: null,
            acceptedLayoutRevision: null,
            message: null,
          }),
          onUnavailable: binding.onUnavailable,
        })
      },
    },
    { stop: () => { }, update: () => { } },
    { stop: () => { }, update: () => { } },
    { stop: () => { }, update: () => { } },
    { stop: () => { }, update: () => { } },
  )

  const mountTarget = document.createElement('div')
  document.body.appendChild(mountTarget)
  const reactRoot = createRoot(mountTarget)

  return {
    appStops: () => appStops,
    bridge,
    bumpRevision: () => {
      revision += 1
      if (latestOnUnavailable) {
        sessionController.update({
          state: makeState(revision),
          onIntent: async () => ({
            status: 'accepted',
            acceptedRevision: null,
            acceptedLayoutRevision: null,
            message: null,
          }),
          onUnavailable: latestOnUnavailable,
        })
      }
    },
    cleanup: async () => {
      await act(async () => {
        reactRoot.unmount()
      })
      mountTarget.remove()
      bootstrap.dispose()
      trafficLightController.dispose()
      rendererNativeBrowserShellModeStore.retry()
    },
    mountTarget,
    reactRoot,
    source,
    trafficLightVisibility,
    transport,
  }
}

test('native attachment (show) failure keeps macOS in native mode, explains failure, restores controls, and retries without mounting React sidebar', async (t) => {
  const h = setupFailureHarness(t)
  try {
    h.transport.showHandler = async () => false
    const stopsBeforeFailure = h.appStops()

    await act(async () => {
      h.reactRoot.render(React.createElement(RendererRoot))
      h.bridge.publish({ source: h.source })
      await flushPromises()
    })
    await act(async () => {
      await flushPromises()
    })

    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().mode, 'native')
    assert.deepEqual(rendererNativeBrowserShellModeStore.getSnapshot().failure, {
      phase: 'attach',
      reason: 'The native browser shell could not attach to this window.',
    })
    assert.equal(h.appStops(), stopsBeforeFailure + 1)
    assert.deepEqual(h.transport.hiddenShellIds, ['native-failure-test'])
    assert.deepEqual(h.transport.hideCalls, [{ shellId: 'native-failure-test', reset: true }])
    assert.deepEqual(h.trafficLightVisibility, [true])
    assert.equal(document.querySelector('[data-window-startup-splash]'), null)
    assert.equal(compatibilityAppImportCount, 0)
    assert.equal(compatibilityAppMountCount, 0)
    assert.equal(h.mountTarget.querySelector('.tabs-sidebar'), null)
    assert.equal(h.mountTarget.querySelector('[data-native-sidebar-mode="react"]'), null)

    const failureNode = h.mountTarget.querySelector('[data-native-shell-failure]')
    assert.ok(failureNode, 'native failure panel must render')
    assert.equal(failureNode.getAttribute('data-native-shell-failure-phase'), 'attach')
    assert.match(failureNode.textContent ?? '', /could not attach to this window/i)

    // Clicking Retry clears the failure and re-attempts native attachment.
    h.transport.showHandler = async () => true
    const retryButton = h.mountTarget.querySelector('[data-native-shell-retry]') as HTMLButtonElement | null
    assert.ok(retryButton)

    await act(async () => {
      retryButton.click()
      await flushPromises()
    })

    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().failure, null)
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().recoveryAttempt, 1)
    assert.equal(h.transport.shownStates.length, 2)
    assert.equal(h.mountTarget.querySelector('[data-native-shell-failure]'), null)
    assert.ok(h.mountTarget.querySelector('[data-native-browser-content-host]'))
    assert.equal(compatibilityAppImportCount, 0)
    assert.equal(compatibilityAppMountCount, 0)

    // Also verify rejected show() promises flow through the same attach failure boundary
    // and redact local paths / bearer credentials before reaching UI or store state.
    h.transport.updateHandler = async () => false
    await act(async () => {
      h.bumpRevision()
      await flushPromises()
    })
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().failure?.phase, 'update')

    h.transport.showHandler = async () => {
      throw new Error('addon threw on attach at /Users/alice/addon.node Bearer secret-token')
    }
    const secondRetryButton = h.mountTarget.querySelector('[data-native-shell-retry]') as HTMLButtonElement | null
    assert.ok(secondRetryButton)
    await act(async () => {
      secondRetryButton.click()
      await flushPromises()
    })
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().mode, 'native')
    assert.deepEqual(rendererNativeBrowserShellModeStore.getSnapshot().failure, {
      phase: 'attach',
      reason: 'addon threw on attach at /[home]/addon.node Bearer [Filtered]',
    })
    assert.equal(compatibilityAppImportCount, 0)
    assert.equal(compatibilityAppMountCount, 0)
  } finally {
    await h.cleanup()
  }
})

test('later state update (update) failure keeps macOS in native mode, hides stale shell, restores controls, and never mounts React sidebar', async (t) => {
  const h = setupFailureHarness(t)
  try {
    h.transport.showHandler = async () => true
    h.transport.updateHandler = async () => false

    await act(async () => {
      h.reactRoot.render(React.createElement(RendererRoot))
      h.bridge.publish({ source: h.source })
      await flushPromises()
    })
    await act(async () => {
      await flushPromises()
    })

    assert.equal(h.transport.shownStates.length, 1)
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().failure, null)
    assert.deepEqual(h.trafficLightVisibility, [])

    const stopsBeforeUpdateFailure = h.appStops()
    await act(async () => {
      h.bumpRevision()
      await flushPromises()
    })

    assert.equal(h.transport.updatedStates.length, 1)
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().mode, 'native')
    assert.deepEqual(rendererNativeBrowserShellModeStore.getSnapshot().failure, {
      phase: 'update',
      reason: 'The native browser shell could not apply its latest state.',
    })
    assert.equal(h.appStops(), stopsBeforeUpdateFailure + 1)
    assert.deepEqual(h.transport.hiddenShellIds, ['native-failure-test'])
    assert.deepEqual(h.transport.hideCalls, [{ shellId: 'native-failure-test', reset: true }])
    assert.deepEqual(h.trafficLightVisibility, [true])
    assert.equal(document.querySelector('[data-window-startup-splash]'), null)
    assert.equal(compatibilityAppImportCount, 0)
    assert.equal(compatibilityAppMountCount, 0)
    assert.equal(h.mountTarget.querySelector('.tabs-sidebar'), null)
    assert.equal(h.mountTarget.querySelector('[data-native-sidebar-mode="react"]'), null)

    const failureNode = h.mountTarget.querySelector('[data-native-shell-failure]')
    assert.ok(failureNode, 'native failure panel must render after update failure')
    assert.equal(failureNode.getAttribute('data-native-shell-failure-phase'), 'update')
    assert.match(failureNode.textContent ?? '', /stopped updating this window/i)

    // Retry re-attaches and accepts subsequent state updates.
    h.transport.updateHandler = async () => true
    const retryButton = h.mountTarget.querySelector('[data-native-shell-retry]') as HTMLButtonElement | null
    assert.ok(retryButton)
    await act(async () => {
      retryButton.click()
      await flushPromises()
    })
    assert.equal(h.transport.shownStates.length, 2)
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().failure, null)

    // Rejected update() promises also trigger the update failure view without React fallback.
    h.transport.updateHandler = async () => {
      throw new Error('update IPC rejected')
    }
    await act(async () => {
      h.bumpRevision()
      await flushPromises()
    })
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().mode, 'native')
    assert.deepEqual(rendererNativeBrowserShellModeStore.getSnapshot().failure, {
      phase: 'update',
      reason: 'update IPC rejected',
    })
    assert.equal(compatibilityAppImportCount, 0)
    assert.equal(compatibilityAppMountCount, 0)
  } finally {
    await h.cleanup()
  }
})

test('compatibility root still mounts for standalone PWA windows and non-macOS platforms', async (t) => {
  const h = setupFailureHarness(t)
  try {
    rendererNativeBrowserShellModeStore.configure({
      isStandaloneWindow: true,
      pagePopupWindow: false,
      platform: 'darwin',
    })

    await act(async () => {
      h.reactRoot.render(React.createElement(RendererRoot))
      await flushPromises()
    })
    await act(async () => {
      await flushPromises()
    })

    assert.equal(compatibilityAppImportCount, 1)
    assert.equal(compatibilityAppMountCount, 1)
    assert.ok(h.mountTarget.querySelector('[data-native-sidebar-mode="react"]'))

    rendererNativeBrowserShellModeStore.configure({
      isStandaloneWindow: false,
      pagePopupWindow: false,
      platform: 'linux',
    })
    await act(async () => {
      await flushPromises()
    })
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().mode, 'react')
    assert.equal(rendererNativeBrowserShellModeStore.getSnapshot().reason, 'unsupported-platform')
  } finally {
    await h.cleanup()
  }
})
