import { redactDiagnosticText } from '@inspector/observability'

export type NativeBrowserShellModeReason =
  | 'default-native'
  | 'standalone-window'
  | 'unsupported-platform'

export type NativeBrowserShellFailurePhase = 'attach' | 'update'

export interface NativeBrowserShellFailure {
  phase: NativeBrowserShellFailurePhase
  reason: string
}

export interface NativeBrowserShellModeResolution {
  mode: 'native' | 'react'
  reason: NativeBrowserShellModeReason
}

export interface ResolveNativeBrowserShellModeOptions {
  isStandaloneWindow: boolean
  pagePopupWindow?: boolean
  platform: string
}

export interface RendererNativeBrowserShellModeConfiguration {
  isStandaloneWindow: boolean
  pagePopupWindow?: boolean
  nativeSplitControlPreference?: unknown
  platform: string
}

export interface RendererNativeBrowserShellModeSnapshot
  extends NativeBrowserShellModeResolution {
  failure: NativeBrowserShellFailure | null
  nativeSplitControlEnabled: boolean
  recoveryAttempt: number
  revision: number
}

export function resolveNativeSplitControlEnabled(
  nativeShellActive: boolean,
  value: unknown,
): boolean {
  if (!nativeShellActive) return false
  if (typeof value !== 'string') return true
  const normalized = value.trim().toLowerCase()
  return normalized !== '0'
    && normalized !== 'false'
    && normalized !== 'off'
    && normalized !== 'react'
    && normalized !== 'legacy'
}

/**
 * AppKit owns regular browser windows and page popups on macOS without a React
 * sidebar fallback. This resolver is kept pure so release tests can prove
 * platform and standalone-window routing without loading the native addon.
 */
export function resolveNativeBrowserShellMode({
  isStandaloneWindow,
  pagePopupWindow = false,
  platform,
}: ResolveNativeBrowserShellModeOptions): NativeBrowserShellModeResolution {
  if (isStandaloneWindow && !pagePopupWindow) {
    return { mode: 'react', reason: 'standalone-window' }
  }
  if (platform !== 'darwin') {
    return { mode: 'react', reason: 'unsupported-platform' }
  }
  return {
    mode: 'native',
    reason: 'default-native',
  }
}

/**
 * Renderer-window owner of native-shell availability and failure state.
 * AppKit bootstrap observes this store directly; runtime failures stay in
 * native mode so regular macOS browser windows never mount the legacy React
 * sidebar.
 */
export class RendererNativeBrowserShellModeStore {
  private configuration: RendererNativeBrowserShellModeConfiguration = {
    isStandaloneWindow: false,
    platform: 'unknown',
  }
  private failure: NativeBrowserShellFailure | null = null
  private recoveryAttempt = 0
  private snapshot: RendererNativeBrowserShellModeSnapshot = {
    ...resolveNativeBrowserShellMode({
      isStandaloneWindow: false,
      platform: 'unknown',
    }),
    failure: null,
    nativeSplitControlEnabled: false,
    recoveryAttempt: 0,
    revision: 0,
  }
  private readonly listeners = new Set<() => void>()

  readonly getSnapshot = (): RendererNativeBrowserShellModeSnapshot => this.snapshot

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly reportUnavailable = (
    reason: string,
    phase: NativeBrowserShellFailurePhase = 'attach',
  ): boolean => {
    const trimmed = reason.trim()
    const normalized = trimmed
      ? redactDiagnosticText(trimmed)
      : 'Native browser shell unavailable.'
    if (this.failure?.reason === normalized && this.failure?.phase === phase) return false
    this.failure = { phase, reason: normalized }
    return this.recompute()
  }

  readonly retry = (): boolean => {
    if (!this.failure) return false
    this.failure = null
    this.recoveryAttempt += 1
    return this.recompute()
  }

  configure(configuration: RendererNativeBrowserShellModeConfiguration): boolean {
    this.configuration = configuration
    return this.recompute()
  }

  private recompute(): boolean {
    const resolution = resolveNativeBrowserShellMode({
      isStandaloneWindow: this.configuration.isStandaloneWindow,
      pagePopupWindow: this.configuration.pagePopupWindow,
      platform: this.configuration.platform,
    })
    const nativeSplitControlEnabled = resolveNativeSplitControlEnabled(
      resolution.mode === 'native' && !this.configuration.pagePopupWindow && this.failure === null,
      this.configuration.nativeSplitControlPreference,
    )
    if (
      this.snapshot.mode === resolution.mode
      && this.snapshot.reason === resolution.reason
      && this.snapshot.failure?.phase === this.failure?.phase
      && this.snapshot.failure?.reason === this.failure?.reason
      && this.snapshot.nativeSplitControlEnabled === nativeSplitControlEnabled
      && this.snapshot.recoveryAttempt === this.recoveryAttempt
    ) return false
    this.snapshot = {
      ...resolution,
      failure: this.failure,
      nativeSplitControlEnabled,
      recoveryAttempt: this.recoveryAttempt,
      revision: this.snapshot.revision + 1,
    }
    for (const listener of this.listeners) listener()
    return true
  }
}

export const rendererNativeBrowserShellModeStore =
  new RendererNativeBrowserShellModeStore()
