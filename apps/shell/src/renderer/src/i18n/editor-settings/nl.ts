import type { zh } from './zh'

export const nl = {
  sectionDesc:
    'Uitgeschakelde editors verdwijnen uit de lijsten met nieuwe documenten; bij het openen van een van hun bestanden wordt gevraagd of de editor aan moet. Geopende documenten blijven open.',
  aiOffKeeps:
    'AI uitschakelen bewaart je aanmeldingen, sleutels, skills en instellingen; zet je het weer aan, dan is alles terug. Terminalopdrachten en MCP blijven werken.',
  aiOffAsk: 'Lopende AI-taken: {count}. Stoppen en AI uitschakelen?',
  aiOffStop: 'Stoppen en uitschakelen',
  aiOffCancel: 'Annuleren',
  saveFailed: 'Wijzigen is mislukt. Probeer het opnieuw.',
  videoName: 'Video-editor',
  videoNone:
    'Knip video’s, voeg ondertitels toe en bewaar ze als MP4. Voeg alleen toe als je het nodig hebt (download van ongeveer {size} MB).',
  videoOutdated:
    'Deze versie heeft een nieuwe download nodig (ongeveer {size} MB). Je video’s blijven bewaard.',
  videoAdd: 'Toevoegen',
  videoAddFile: 'Toevoegen uit bestand…',
  videoUpdate: 'Bijwerken',
  videoGetting: 'Downloaden {percent}%',
  videoUnpacking: 'Installeren {percent}%',
  videoReady: 'Toegevoegd. Maak een nieuwe video met de + op de tabbalk (gebruikt {size} MB).',
  videoRemove: 'Verwijderen',
  videoRemoving: 'Verwijderen…',
  videoRemoveAsk: 'De video-editor verwijderen? Je video’s blijven bewaard.',
  videoFailedDownload:
    'Downloaden is mislukt. Controleer je internetverbinding en probeer het opnieuw.',
  videoFailedFile: 'Dit bestand hoort niet bij deze versie.',
  videoFailedDisk: 'Opslaan is niet gelukt. Controleer de vrije schijfruimte.',
  videoFailedOpen: 'Sluit eerst alle geopende videotabbladen en verwijder de editor daarna.',
  videoFailedRemove:
    'Sommige bestanden konden niet worden verwijderd. Start de app opnieuw en probeer het nog eens.',
} satisfies Record<keyof typeof zh, string>
