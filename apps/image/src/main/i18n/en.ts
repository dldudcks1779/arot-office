import type { zh } from './zh'

export const en = {
  untitled: 'Untitled Image',
  dlgSaveTitle: 'Save Image',
  btnSave: 'Save',
  btnDontSave: "Don't Save",
  btnCancel: 'Cancel',
  closeUnsavedMsg: 'Do you want to save the changes to this image?',
  closeUnsavedDetail: "Your changes will be lost if you don't save them.",
  flattenMsg: 'Transparent parts will turn white. Save as JPEG?',
  flattenDetail: 'To keep them transparent, save as PNG or WebP.',
  failUnreadable: 'The file cannot be read.',
  failNotPicture: 'This is not a PNG, JPEG, WebP, GIF or BMP image.',
  photoFiles: 'Images',
  dlgPickPhotos: 'Choose Photos',
  dlgPickFolder: 'Choose a Folder',
  dlgPickSaveFolder: 'Choose Where to Save',
  btnSaveHere: 'Save Here',
  coveredFolder: 'Covered photos',
  convertedFolder: 'Converted photos',
} satisfies Record<keyof typeof zh, string>
