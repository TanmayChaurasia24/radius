import assert from 'node:assert/strict'
import test from 'node:test'

import { RendererNativeBrowserShellModeStore } from '../../src/renderer/features/native-shell/native-browser-shell-mode.ts'
import { RendererWindowContextStore } from '../../src/renderer/features/native-shell/renderer-window-context-store.ts'
import { RendererWindowTrafficLightController } from '../../src/renderer/features/native-shell/renderer-window-traffic-light-controller.ts'

test('traffic-light controller yields to AppKit, restores controls on failure, and serves compatibility windows', async () => {
  const context = new RendererWindowContextStore()
  const mode = new RendererNativeBrowserShellModeStore()
  mode.configure({
    isStandaloneWindow: false,
    platform: 'darwin',
  })
  const visibility: boolean[] = []
  const controller = new RendererWindowTrafficLightController(
    {
      setVisible: async (visible) => {
        visibility.push(visible)
        return true
      },
    },
    context,
    mode,
  )
  assert.deepEqual(visibility, [])

  mode.reportUnavailable('attach failed', 'attach')
  assert.deepEqual(visibility, [true])

  mode.retry()
  assert.deepEqual(visibility, [true])

  mode.reportUnavailable('update failed', 'update')
  assert.deepEqual(visibility, [true, true])

  context.resolve({ appId: 'app-1', mode: 'pwa', url: 'https://example.com/app' })
  mode.configure({
    isStandaloneWindow: true,
    pagePopupWindow: false,
    platform: 'darwin',
  })
  assert.deepEqual(visibility, [true, true, false])

  mode.configure({
    isStandaloneWindow: false,
    platform: 'linux',
  })
  context.resolve({ mode: 'browser' })
  assert.deepEqual(visibility, [true, true, false, true])

  controller.dispose()
})
