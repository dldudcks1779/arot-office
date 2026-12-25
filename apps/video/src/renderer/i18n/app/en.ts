import type { zh } from './zh'

export const en = {
  appName: 'Video',
  untitled: 'New Video',
  loading: 'Opening the video editor…',
  failEditor: 'The video editor could not start.',
  btnRetry: 'Try again',
  menuOpenProject: 'Open Video Project…',
  menuUpdate: 'Update Video Editor…',
  menuExport: 'Export to MP4…',
  exportFailed: 'Export failed: {error}',
  exporting: 'Exporting… {percent}%',
  exportDone: 'Saved as {name}.',
  exportShow: 'Show in folder',
  btnCancel: 'Cancel',
  btnClose: 'Close',
  speechAskTitle: 'Make captions from speech?',
  speechAsk:
    'A speech model ({size} MB) has to be downloaded once. The sound is worked on only on this computer and is never sent anywhere.',
  speechGet: 'Download',
  speechGetting: 'Downloading the speech model… {percent}%',
  speechHearing: 'Writing down what is said… {percent}%',
  speechNoModel: 'The speech model has to be downloaded to make captions from speech.',
  speechGetFailed:
    'The speech model could not be downloaded. Check the internet connection and try again.',
  speechFailed: 'The speech could not be written down. Try again.',
  speechStopped: 'Stopped writing down the speech.',
  speechRemove: 'Delete Speech Model…',
  speechRemoveAsk:
    'Delete the speech model ({size} MB)? Captions you have made stay as they are. It is downloaded again the next time you make captions from speech.',
  speechRemoveYes: 'Delete',
  speechNone: 'No speech model has been downloaded.',
  musicDip: 'Lower music under speech',
  musicNone: 'This video has no music the app fits.',
  musicNoSpeech: 'No clip has speech, so there is nowhere to lower the music.',
  musicDipFailed: "The music couldn't be lowered under speech. {reason}",
  musicStepChanged: "The video changed since, so this step can't be undone or redone.",
} satisfies Record<keyof typeof zh, string>
