import type { zh } from './zh'

export const hi = {
  recording: 'रिकॉर्डिंग चल रही है',
  paused: 'रुकी हुई',
  showRecording: 'रिकॉर्डिंग पर जाएँ',
  unsavedTitle: 'बिना सहेजी रिकॉर्डिंग',
  recordedOn: '{when} को रिकॉर्ड',
  addedTo: '{name} के आगे रिकॉर्ड',
  unread: 'कुछ आवाज़ पढ़ी नहीं जा सकी',
  endedDisk: 'रिकॉर्डिंग समाप्त: जगह नहीं बची',
  endedAppAbsent: 'रिकॉर्डिंग समाप्त: ऐप बंद था',
  endedSystem: 'रिकॉर्डिंग समाप्त: कंप्यूटर बंद हुआ या साइन आउट हुआ',
  endedBroken: 'रिकॉर्डिंग बीच में टूट गई',
  checking: 'जांच हो रही है',
  open: 'खोलें',
  delete: 'हटाएँ',
  openOne: '{name} खोलें',
  deleteOne: '{name} हटाएँ',
  models: 'लिखने वाले मॉडल',
  modelsDesc:
    'रिकॉर्डिंग को पाठ में बदलने वाले मॉडल इस कंप्यूटर पर {size} लेते हैं। हटाने पर अगली बार ज़रूरत होने पर वे फिर से डाउनलोड होंगे।',
  modelsDelete: 'मॉडल हटाएँ',
  modelsConfirm:
    'लिखने वाले मॉडल हटाएँ? जो लिखाई चल रही है वह रुक जाएगी। रिकॉर्डिंग और पाठ रहेंगे।',
  modelsFailed: 'मॉडल हटाए नहीं जा सके।',
} satisfies Record<keyof typeof zh, string>
