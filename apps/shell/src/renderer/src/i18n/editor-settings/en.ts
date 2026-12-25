import type { zh } from './zh'

export const en = {
  sectionDesc:
    'Editors you turn off leave the new-document lists, and opening one of their files asks whether to turn the editor on. Documents already open stay open.',
  aiOffKeeps:
    'Turning AI off keeps your sign-ins, keys, skills and settings; turning it back on brings everything back. Terminal commands and MCP keep working while AI is off.',
  aiOffAsk: 'AI jobs running: {count}. Stop them and turn AI off?',
  aiOffStop: 'Stop and turn off',
  aiOffCancel: 'Cancel',
  saveFailed: 'Could not change it. Try again.',
  videoName: 'Video editor',
  videoNone:
    'Cut videos, add captions and save them as MP4. Add it only if you need it (downloads about {size} MB).',
  videoOutdated: 'This version needs a new download (about {size} MB). Your videos are kept.',
  videoAdd: 'Add',
  videoAddFile: 'Add from File…',
  videoUpdate: 'Update',
  videoGetting: 'Downloading {percent}%',
  videoUnpacking: 'Installing {percent}%',
  videoReady: 'Added. Make a new video from the + on the tab bar (uses {size} MB).',
  videoRemove: 'Delete',
  videoRemoving: 'Deleting…',
  videoRemoveAsk: 'Delete the video editor? Your videos are kept.',
  videoFailedDownload: 'The download failed. Check your internet connection and try again.',
  videoFailedFile: 'This file is not the one for this version.',
  videoFailedDisk: 'It could not be saved. Check the free space on your disk.',
  videoFailedOpen: 'Close all open video tabs first, then delete it.',
  videoFailedRemove: 'Some files could not be deleted. Restart the app and try again.',
} satisfies Record<keyof typeof zh, string>
