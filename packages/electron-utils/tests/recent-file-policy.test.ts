import { afterEach, expect, it } from 'vitest'
import {
  recentFileRecordingEnabled,
  setRecentFileRecordingSource,
  withRecentFileDialogPolicy,
} from '../src/recent-file-policy'

afterEach(() => setRecentFileRecordingSource(() => true))

it('keeps standalone behavior and preserves existing Windows dialog options when off', () => {
  const options = { properties: ['openFile', 'multiSelections'] } as const
  const input = { properties: [...options.properties], defaultPath: 'C:\\docs' }
  expect(recentFileRecordingEnabled()).toBe(true)
  expect(withRecentFileDialogPolicy(input, 'win32')).toBe(input)
  setRecentFileRecordingSource(() => false)
  expect(withRecentFileDialogPolicy(input, 'win32')).toEqual({
    ...input,
    properties: ['openFile', 'multiSelections', 'dontAddToRecent'],
  })
  expect(withRecentFileDialogPolicy(input, 'darwin')).toBe(input)
  expect(withRecentFileDialogPolicy({ title: 'Save' }, 'win32')).toEqual({
    title: 'Save',
    properties: ['dontAddToRecent'],
  })
})
