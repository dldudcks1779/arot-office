import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_BOOK_CAMERA_SETTINGS,
  launchBookCamera,
  type BookCameraLaunchResult,
} from '../src/scan'
import { createMobileClient, type MobileTransport } from '../src/transport'

function fakeClient(impl: (command: string, args?: Record<string, unknown>) => Promise<unknown>) {
  const invoke = vi.fn(impl)
  const transport: MobileTransport = {
    invoke: invoke as unknown as MobileTransport['invoke'],
    listen: async () => () => {},
  }
  return { client: createMobileClient(transport), invoke }
}

describe('mobile-bridge book camera module', () => {
  it('uses spec default book camera settings', () => {
    expect(DEFAULT_BOOK_CAMERA_SETTINGS).toEqual({
      layout: 'spread',
      captureMode: 'page-turn',
      intervalSec: 5,
      fingerRemoval: true,
      spreadOrder: 'left-first',
      flash: false,
    })
  })

  it('launches book camera with defaults and omits draftId for a new draft', async () => {
    const response: BookCameraLaunchResult = {
      draftId: 'draft-new-1',
      capturedCount: 4,
      cancelled: false,
    }
    const { client, invoke } = fakeClient(async () => response)

    const result = await launchBookCamera(client)
    expect(invoke).toHaveBeenCalledWith('mobile_scan_book_camera_launch', {
      settings: DEFAULT_BOOK_CAMERA_SETTINGS,
    })
    expect(result).toEqual(response)
  })

  it('passes existing draftId and merges partial settings with defaults', async () => {
    const response: BookCameraLaunchResult = {
      draftId: 'draft-existing-2',
      capturedCount: 2,
      cancelled: true,
    }
    const { client, invoke } = fakeClient(async () => response)

    const result = await launchBookCamera(client, {
      draftId: 'draft-existing-2',
      settings: {
        layout: 'auto',
        captureMode: 'interval',
        intervalSec: 7,
        fingerRemoval: false,
        spreadOrder: 'right-first',
        flash: true,
      },
    })

    expect(invoke).toHaveBeenCalledWith('mobile_scan_book_camera_launch', {
      draftId: 'draft-existing-2',
      settings: {
        layout: 'auto',
        captureMode: 'interval',
        intervalSec: 7,
        fingerRemoval: false,
        spreadOrder: 'right-first',
        flash: true,
      },
    })
    expect(result).toEqual(response)
  })

  it('propagates permission denied and unsupported errors from native bridge', async () => {
    const { client } = fakeClient(async () => {
      throw {
        code: 'PERMISSION_DENIED',
        messageKey: 'mobile.scan.permissionDenied',
        detail: 'camera permission denied',
      }
    })

    await expect(launchBookCamera(client)).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
      messageKey: 'mobile.scan.permissionDenied',
    })
  })
})
