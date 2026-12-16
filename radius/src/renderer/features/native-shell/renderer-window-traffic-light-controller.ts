import type { RendererNativeBrowserShellModeSnapshot } from './native-browser-shell-mode'
import type { RendererWindowContextSnapshot } from './renderer-window-context-store'

interface ReadableStore<T> {
  getSnapshot: () => T
  subscribe: (listener: () => void) => () => void
}

export interface RendererWindowTrafficLightHost {
  setVisible: (visible: boolean) => Promise<boolean>
  reportError?: (error: unknown) => void
}

/**
 * Keeps Electron's window traffic lights coherent for standalone compatibility
 * windows and restores them if the AppKit shell reports a runtime failure.
 * While AppKit is active and healthy, AppKit owns traffic-light presentation.
 */
export class RendererWindowTrafficLightController {
  private lastVisible: boolean | null = null
  private readonly unsubscribers: Array<() => void>

  constructor(
    private readonly host: RendererWindowTrafficLightHost,
    private readonly windowContext: ReadableStore<RendererWindowContextSnapshot>,
    private readonly mode: ReadableStore<RendererNativeBrowserShellModeSnapshot>,
  ) {
    this.unsubscribers = [windowContext, mode].map((store) => (
      store.subscribe(this.reconcile)
    ))
    this.reconcile()
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe()
  }

  private readonly reconcile = (): void => {
    const modeSnapshot = this.mode.getSnapshot()
    if (modeSnapshot.mode === 'native' && modeSnapshot.failure === null) {
      this.lastVisible = null
      return
    }
    const context = this.windowContext.getSnapshot().context
    // Restore standard window controls when native chrome fails so the window
    // remains closeable/minimizable without falling back to the React sidebar.
    const visible = modeSnapshot.mode === 'native' || context.mode !== 'pwa'
    if (visible === this.lastVisible) return
    this.lastVisible = visible
    void this.host.setVisible(visible).catch((error) => {
      this.host.reportError?.(error)
    })
  }
}
