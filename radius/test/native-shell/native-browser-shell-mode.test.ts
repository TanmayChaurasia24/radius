import assert from 'node:assert/strict'
import test from 'node:test'

import {
  RendererNativeBrowserShellModeStore,
  resolveNativeBrowserShellMode,
  resolveNativeSplitControlEnabled,
} from '../../src/renderer/features/native-shell/native-browser-shell-mode.ts'

test('AppKit owns regular browser windows and page popups on macOS without a React fallback', () => {
  assert.deepEqual(resolveNativeBrowserShellMode({
    isStandaloneWindow: false,
    platform: 'darwin',
  }), {
    mode: 'native',
    reason: 'default-native',
  })
  assert.deepEqual(resolveNativeBrowserShellMode({
    isStandaloneWindow: true,
    pagePopupWindow: true,
    platform: 'darwin',
  }), {
    mode: 'native',
    reason: 'default-native',
  })
})

test('React compatibility host remains active for standalone PWAs and non-macOS platforms', () => {
  assert.deepEqual(resolveNativeBrowserShellMode({
    isStandaloneWindow: false,
    platform: 'linux',
  }), {
    mode: 'react',
    reason: 'unsupported-platform',
  })
  assert.deepEqual(resolveNativeBrowserShellMode({
    isStandaloneWindow: false,
    platform: 'win32',
  }), {
    mode: 'react',
    reason: 'unsupported-platform',
  })
  assert.deepEqual(resolveNativeBrowserShellMode({
    isStandaloneWindow: true,
    platform: 'darwin',
  }), {
    mode: 'react',
    reason: 'standalone-window',
  })
})

test('compact popups use native chrome without split controls; PWA windows keep their host', () => {
  const store = new RendererNativeBrowserShellModeStore()
  store.configure({ isStandaloneWindow: true, pagePopupWindow: true, platform: 'darwin',
    nativeSplitControlPreference: '1' })
  assert.equal(store.getSnapshot().mode, 'native')
  assert.equal(store.getSnapshot().nativeSplitControlEnabled, false)
  store.configure({ isStandaloneWindow: true, pagePopupWindow: false, platform: 'darwin' })
  assert.equal(store.getSnapshot().reason, 'standalone-window')
  store.configure({ isStandaloneWindow: true, pagePopupWindow: true, platform: 'linux' })
  assert.equal(store.getSnapshot().reason, 'unsupported-platform')
})

test('native split control defaults on with the native shell and keeps an explicit fallback', () => {
  assert.equal(resolveNativeSplitControlEnabled(true, '1'), true)
  assert.equal(resolveNativeSplitControlEnabled(true, 'TRUE'), true)
  assert.equal(resolveNativeSplitControlEnabled(true, 'on'), true)
  assert.equal(resolveNativeSplitControlEnabled(true, undefined), true)
  assert.equal(resolveNativeSplitControlEnabled(true, ''), true)
  assert.equal(resolveNativeSplitControlEnabled(true, '0'), false)
  assert.equal(resolveNativeSplitControlEnabled(true, 'false'), false)
  assert.equal(resolveNativeSplitControlEnabled(true, 'off'), false)
  assert.equal(resolveNativeSplitControlEnabled(true, 'legacy'), false)
  assert.equal(resolveNativeSplitControlEnabled(false, '1'), false)
  assert.equal(resolveNativeSplitControlEnabled(false, undefined), false)
})

test('renderer mode store tracks attach and update failures without falling back to React', () => {
  const store = new RendererNativeBrowserShellModeStore()
  let notifications = 0
  const unsubscribe = store.subscribe(() => { notifications += 1 })

  assert.equal(store.configure({
    isStandaloneWindow: false,
    nativeSplitControlPreference: undefined,
    platform: 'darwin',
  }), true)
  assert.deepEqual(store.getSnapshot(), {
    mode: 'native',
    reason: 'default-native',
    failure: null,
    nativeSplitControlEnabled: true,
    recoveryAttempt: 0,
    revision: 1,
  })

  assert.equal(store.reportUnavailable('native addon missing', 'attach'), true)
  assert.deepEqual(store.getSnapshot(), {
    mode: 'native',
    reason: 'default-native',
    failure: { phase: 'attach', reason: 'native addon missing' },
    nativeSplitControlEnabled: false,
    recoveryAttempt: 0,
    revision: 2,
  })
  assert.equal(store.reportUnavailable('native addon missing', 'attach'), false)
  assert.equal(notifications, 2)

  assert.equal(store.retry(), true)
  assert.deepEqual(store.getSnapshot(), {
    mode: 'native',
    reason: 'default-native',
    failure: null,
    nativeSplitControlEnabled: true,
    recoveryAttempt: 1,
    revision: 3,
  })
  assert.equal(store.retry(), false)

  assert.equal(store.reportUnavailable('state update rejected', 'update'), true)
  assert.deepEqual(store.getSnapshot(), {
    mode: 'native',
    reason: 'default-native',
    failure: { phase: 'update', reason: 'state update rejected' },
    nativeSplitControlEnabled: false,
    recoveryAttempt: 1,
    revision: 4,
  })

  unsubscribe()
})
