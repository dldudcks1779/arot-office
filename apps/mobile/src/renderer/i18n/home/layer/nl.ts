import type { zh } from './zh'

export const nl = {
  homeRunSaveAsReceived:
    'Dit is een ontvangen bestand. Bij opslaan wordt een nieuw bestand gemaakt.',
  homeRunEditorOffTitle: 'De editor {name} staat uit',
  homeRunEditorOffBody:
    'Zet hem aan om dit bestand te openen. In Instellingen kun je hem weer uitzetten.',
  homeRunEditorOffConfirm: 'Aanzetten en openen',
  homeRunReceiveTitle: 'Ontvangen bestanden',
  homeRunReceiveCount: '{count} bestanden',
  homeRunReceiveClose: 'Ontvangen bestanden sluiten',
  homeRunReceiveOpen: 'Openen',
  homeRunReceivePdfOff: 'De pdf-tools staan uit',
  homeRunReceivePdfOn: 'Aanzetten en doorgaan',
  homeRunNext: 'Volgende',
  homeRunSkip: 'Overslaan',
  homeHelpAccessTitle: 'Machtigingen en toegang',
  homeAccessFiles: 'Bestanden',
  homeAccessFilesBody:
    'De app opent alleen bestanden die je kiest, met de app deelt of vanuit een gekoppelde map opent.',
  homeAccessFolders: 'Mappen',
  homeAccessFoldersBody: 'Het tabblad Mappen toont alleen de mappen die je koppelt.',
  homeAccessCamera: 'Camera',
  homeAccessCameraAndroid:
    'Wanneer je scant met [Document], gebruikt de Google-scanner de camera in zijn eigen scherm. Wanneer je [Boek] voor het eerst gebruikt, vraagt GenOffice om cameratoestemming. Gemaakte foto’s verlaten je apparaat niet.',
  homeAccessCameraIos:
    'De camera wordt gebruikt wanneer je documenten scant. iOS kan bij de eerste scan om cameratoestemming vragen. Gemaakte foto’s verlaten je apparaat niet.',
  homeAccessCameraBody: 'De camera wordt gebruikt om documenten te scannen.',
  homeAccessInternetBody:
    'De app maakt verbinding als je AI gebruikt of HTML met online inhoud opent. Ook vraagt de app je appwinkel of er een nieuwe versie is; dat kun je uitzetten in Instellingen.',
  homeAccessInternetAndroid:
    'Op Android kan Google onderdelen voor scannen en tekstherkenning downloaden en ontvangt Google gebruiks- en diagnosegegevens. Gescande inhoud blijft op je apparaat.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Welkomstgids',
  homeRunStart: 'Aan de slag',
  homeRunTipEditButton: 'Tik op [Bewerken] om iets te veranderen',
  homeRunTipFlowView: 'Tik op [{view}] om op schermbreedte te lezen',
  homeRunTipFirstEdit:
    'Er wordt automatisch een herstelkopie gemaakt. Het origineel wordt opgeslagen als je op [Gereed] tikt',
  homeRunTipFirstKeyboard: 'Wijzig de tekstopmaak met [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Open en bewerk HWP-, Word-, Excel-, PowerPoint-, PDF-, Markdown- en andere documenten in één app.',
  homeRunDocsTitle: 'Documenten die het opent',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Lees en bewerk ze direct op je telefoon.',
  homeRunDocsPdfTitle: 'PDF: bekijken, bewerken, scannen',
  homeRunDocsPdfBody: 'Voeg notities en handtekeningen toe, of scan papier naar pdf.',
  homeRunDocsMoreTitle: 'Markdown, mindmaps en meer',
  homeRunDocsMoreBody: 'Ook tekst, HTML en e-books (EPUB) gaan open.',
  homeRunEditTitle: 'Bewerken en opslaan',
  homeRunEditTextTitle: 'Tekst en opmaak',
  homeRunEditTextBody:
    'Tik op [Bewerken] om iets te veranderen en op [Aa] om de tekstopmaak te wijzigen.',
  homeRunEditTableTitle: 'Tabellen',
  homeRunEditTableBody:
    'Voeg rijen en kolommen in of verwijder ze, voeg cellen samen of splits ze.',
  homeRunEditSaveTitle: 'Opslaan',
  homeRunEditSaveBody:
    'Tik op [Gereed] om in het oorspronkelijke bestand op te slaan. Tijdens het bewerken blijft er een herstelkopie bewaard.',
  homeRunFreeTitle: 'Gratis',
  homeRunFreeAccount: 'Geen account',
  homeRunFreeAds: 'Geen advertenties',
  homeRunFreePayment: 'Geen betalingen',
  homeRunFreeBody:
    'Er valt niets te kopen in de app. AI staat eerst uit; zet je het aan, dan werkt het met je eigen abonnement of sleutel.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Alle documenten op het apparaat',
  homeAccessDeviceBody:
    'Als je het toestaat, vindt de app de documenten op je telefoon en toont ze op het tabblad Mappen onder ‘{section}’. Bestanden worden pas gelezen als je ze opent, en de lijst blijft op je telefoon.',
  homeAccessDeviceNote:
    '[Toestaan] opent een pagina van de Android-instellingen. Je kunt de app ook zonder gebruiken.',
  homeAccessDeviceAllow: 'Toestaan',
  homeAccessDeviceGranted: 'Toegestaan',
  homeAccessFilesBodyDevice:
    'De app opent bestanden die je kiest, ermee deelt of in een gekoppelde map hebt. Met toegang tot alle documenten vindt hij ook documenten op je telefoon.',
  homeAccessFoldersBodyDevice:
    'Het tabblad Mappen toont de mappen die je koppelt en, als je het toestaat, ‘{section}’.',
  homeRunPermTitle: 'Laat de app je documenten vinden',
  homeRunPermSub: 'Je kunt de app ook zonder deze toestemming gebruiken.',
  homeRunPermOptional: 'Optioneel',
  homeRunPermDeviceBody:
    'Zet HWP-, Word-, Excel- en pdf-bestanden van je telefoon in ‘{section}’ bij Mappen. Er gaat niets van je telefoon af.',
  homeRunPermFolderBody: 'Houd een map die je vaak gebruikt bij de hand in Mappen.',
  homeRunPermMore:
    'Wanneer de camera en internet worden gebruikt, zie je bij {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
