import type { zh } from './zh'

export const en = {
  recordingName: 'Recording {when}',
  noteFiles: 'Voice notes',
  dlgSaveTitle: 'Save voice note',
  dlgPickModel: 'Pick a speech model file',
  modelFiles: 'Speech models',
  dlgOpenSound: 'Open an audio file',
  soundFiles: 'Audio files',
  allFiles: 'All files',

  dlgMakeTitle: 'Make a document',
  filesHwp: 'HWP documents',
  filesWord: 'Word documents',
  filesExcel: 'Excel workbooks',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Plain text',
  filesSubtitles: 'Subtitles',
  replaceMsg: '“{name}” already exists. Replace it?',
  replaceDetail: 'What is in that file now will be lost.',
  openNow: 'That file is open right now. Choose another name.',
  failMake: 'It could not be made. The note is as it was. Try another name or another place.',

  btnSave: 'Save',
  btnDontSave: "Don't save",
  btnCancel: 'Cancel',
  btnLater: 'Later',
  btnDiscard: 'Discard',
  btnDelete: 'Delete',
  btnReplace: 'Replace',
  btnKeepRecording: 'Keep recording',
  btnFinishAndClose: 'Finish recording and close',
  btnSaveAs: 'Save under another name',
  btnTryAgain: 'Try again',
  btnOk: 'OK',

  closeUnsavedMsg: 'Save the changes to “{name}”?',
  closeUnsavedDetail: 'If you do not save, your corrections are lost. The transcribed text stays.',

  recordingMsg: 'You are recording.',
  recordingTabDetail:
    'If you keep recording, only the tab closes. The “Recording” button brings it back.',
  recordingHideDetail:
    'If you keep recording, only the window is hidden. The icon beside the clock brings it back.',
  recordingMinimizeDetail: 'If you keep recording, the window is minimized.',

  noAnswerMsg:
    'The recorder does not answer, so the recording is not finished yet. The sound so far is on this computer. Try again in a moment.',
  endedUnsettledMsg:
    'The recording is finished. The sound is in the list of unsaved recordings on this computer.',

  settleMsg: 'Save the recording?',
  settleDetail: 'If you choose Later, it stays in the list of unsaved recordings on this computer.',
  discardMsg: 'Discard this recording?',
  discardDetail: 'The sound is deleted. This cannot be undone.',
  discardAddedDetail:
    'Only what you just recorded is deleted. The note you added it to stays. This cannot be undone.',

  deleteMsg: 'Delete this recording?',
  deleteWithAddedDetail:
    'Everything that was recorded onto it goes as well. This cannot be undone.',
  deleteChangesMsg: 'Corrections will be lost too.',
  deleteChangesDetail:
    'The note this was recorded onto cannot be read, so the corrections that are not saved could not be moved back to it. Delete anyway?',
  deleteRefusedMsg: 'It is open in a tab or still being looked into, so it was not deleted.',

  changedMsg: 'This note was changed somewhere else.',
  changedDetail:
    'To keep both versions, what you see here is saved under another name. The file stays as it is.',
  goneMsg: 'The file of this note is gone.',
  goneDetail: 'It may have been moved or deleted. Save what you see here under another name.',
  notReplacedMsg:
    'A file cannot be replaced safely here. The original file was left as it is. Save under another name or in another place.',
  inUseMsg: 'Another program is using this file, so it was not saved.',
  inUseDetail:
    'Close the file there or wait a moment, then try again. The original file was left as it is.',
  openElsewhere: 'That file is open in another tab. Choose another name.',

  updateHeldMsg: 'GenOffice installs the update when you finish recording.',

  failNotANote: 'This file is not a voice note.',
  failTooLarge: 'This voice note is too large to open.',
  failUnreadable: 'The file cannot be read.',
  failGone: 'This recording is no longer there.',
  failNoRecorder: 'A part of GenOffice that voice notes need is missing. Install GenOffice again.',
  failSave: 'The note could not be saved. Your recording is still on this computer.',
  failNoSpace: 'The disk is full. Your recording is still on this computer.',
  failDeleteSound: 'The sound could not be deleted.',

  trayRecording: 'Recording',
  trayPaused: 'Recording paused',
  trayOpen: 'Show the recording',
} satisfies Record<keyof typeof zh, string>
