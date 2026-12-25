import type { zh } from './zh'

export const ru = {
  recording: 'Идёт запись',
  paused: 'Приостановлено',
  showRecording: 'Перейти к записи',
  unsavedTitle: 'Несохранённые записи',
  recordedOn: 'Записано: {when}',
  addedTo: 'Записано в продолжение: {name}',
  unread: 'Есть нечитаемый звук',
  endedDisk: 'Запись завершена: нет места',
  endedAppAbsent: 'Запись завершена: приложение было закрыто',
  endedSystem: 'Запись завершена: компьютер выключен или выполнен выход',
  endedBroken: 'Запись прервалась',
  checking: 'Проверяется',
  open: 'Открыть',
  delete: 'Удалить',
  openOne: 'Открыть {name}',
  deleteOne: 'Удалить {name}',
  models: 'Модели расшифровки',
  modelsDesc:
    'Модели, которые превращают записи в текст, занимают на этом компьютере {size}. После удаления они скачаются снова, когда понадобятся.',
  modelsDelete: 'Удалить модели',
  modelsConfirm:
    'Удалить модели расшифровки? Идущая расшифровка остановится. Записи и текст останутся.',
  modelsFailed: 'Не удалось удалить модели.',
} satisfies Record<keyof typeof zh, string>
