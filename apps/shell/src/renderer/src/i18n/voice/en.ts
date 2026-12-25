import type { zh } from './zh'

export const en = {
  recording: 'Recording',
  paused: 'Paused',
  showRecording: 'Go to the recording',
  unsavedTitle: 'Unsaved recordings',
  recordedOn: 'Recorded {when}',
  addedTo: 'Recorded onto {name}',
  unread: 'Some sound could not be read',
  endedDisk: 'Recording ended: no space left',
  endedAppAbsent: 'Recording ended: the app was closed',
  endedSystem: 'Recording ended: the computer shut down or signed out',
  endedBroken: 'The recording broke off',
  checking: 'Checking',
  open: 'Open',
  delete: 'Delete',
  openOne: 'Open {name}',
  deleteOne: 'Delete {name}',
  models: 'Transcription models',
  modelsDesc:
    'The models that turn recordings into text use {size} on this computer. When deleted, they are downloaded again the next time they are needed.',
  modelsDelete: 'Delete the models',
  modelsConfirm:
    'Delete the transcription models? A transcription that is running stops. Recordings and text stay.',
  modelsFailed: 'The models could not be deleted.',
} satisfies Record<keyof typeof zh, string>
