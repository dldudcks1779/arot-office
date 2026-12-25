import type { zh } from './zh'

export const ru = {
  homeFolderListLabel: 'Подключённые папки',
  homeFolderEmptyTitle: 'Папки пока не подключены',
  homeFolderEmptyBody:
    'Подключите папку, которой часто пользуетесь, и её документы и изображения появятся здесь.',
  homeFolderLink: 'Добавить папку',
  homeFolderRelink: 'Подключить снова',
  homeFolderRelinkNamed: 'Подключить {name} снова',
  homeFolderOk: 'Подключена',
  homeFolderLostRevoked: 'Разрешение на доступ к этой папке пропало. Подключите её снова.',
  homeFolderLostMissing: 'Папка не найдена. Если вы её переместили или удалили, подключите снова.',
  homeFolderLost: 'Нет доступа к папке. Подключите её снова.',
  homeFolderMenu: 'Меню: {name}',
  homeFolderRemove: 'Убрать',
  homeFolderRemoveTitle: 'Убрать папку «{name}»?',
  homeFolderRemoveBody:
    'Записи в недавних и избранном для файлов из этой папки ({count}) тоже будут убраны. Сами файлы останутся.',
  homeFolderRemoved: 'Папка убрана.',
  homeFolderBack: 'На уровень выше',
  homeFolderPath: 'Текущая папка',
  homeFolderSubfolder: 'Папка',
  homeFolderInsideEmpty: 'В этой папке нет документов или изображений, которые можно открыть.',
  homeDeviceDocsTitle: 'Документы на устройстве',
  homeDeviceDocsRowMeta: 'Все документы телефона в одном списке',
  homeDeviceDocsAskBody:
    'Автоматически находит на этом телефоне документы HWP, Word, Excel, PDF и другие и собирает их здесь.',
  homeDeviceDocsAskPrivacy:
    'Документ читается только тогда, когда вы его открываете, и никуда не отправляется. Без разрешения всё работает как прежде.',
  homeDeviceDocsAllow: 'Разрешить',
  homeDeviceDocsAllowHint:
    'На открывшейся странице настроек включите для этого приложения доступ ко всем файлам и вернитесь.',
  homeDeviceDocsNotGranted: 'Пока не разрешено. Нажмите снова, когда понадобится.',
  homeDeviceDocsBack: 'К списку папок',
  homeDeviceDocsLoading: 'Ищем документы',
  homeDeviceDocsFailed: 'Не удалось получить список документов.',
  homeDeviceDocsRetry: 'Искать снова',
  homeDeviceDocsEmpty: 'На этом устройстве не найдено документов, которые можно открыть.',
  homeDeviceDocsSearch: 'Поиск по названию документа',
  homeDeviceDocsKinds: 'Тип документа',
  homeDeviceDocsKindAll: 'Все',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Другие',
  homeDeviceDocsCount: 'Документов: {count}',
  homeDeviceDocsNoMatch: 'Подходящих документов нет.',
  homeDeviceDocsMore: 'Показать ещё {count}',
  homeDeviceDocsOpenFailed:
    'Не удалось открыть документ. Возможно, он удалён или доступ ко всем файлам выключен.',
} as const satisfies Record<keyof typeof zh, string>
