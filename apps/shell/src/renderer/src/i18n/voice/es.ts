import type { zh } from './zh'

export const es = {
  recording: 'Grabando',
  paused: 'En pausa',
  showRecording: 'Ir a la grabación',
  unsavedTitle: 'Grabaciones sin guardar',
  recordedOn: 'Grabado: {when}',
  addedTo: 'Grabado a continuación de {name}',
  unread: 'Hay sonido ilegible',
  endedDisk: 'Grabación terminada: no queda espacio',
  endedAppAbsent: 'Grabación terminada: la aplicación estaba cerrada',
  endedSystem: 'Grabación terminada: el equipo se apagó o se cerró la sesión',
  endedBroken: 'La grabación se interrumpió',
  checking: 'Comprobando',
  open: 'Abrir',
  delete: 'Eliminar',
  openOne: 'Abrir {name}',
  deleteOne: 'Eliminar {name}',
  models: 'Modelos de transcripción',
  modelsDesc:
    'Los modelos que convierten las grabaciones en texto ocupan {size} en este equipo. Si los eliminas, se descargarán de nuevo la próxima vez que hagan falta.',
  modelsDelete: 'Eliminar los modelos',
  modelsConfirm:
    '¿Eliminar los modelos de transcripción? Si hay una transcripción en curso, se detiene. Las grabaciones y el texto se conservan.',
  modelsFailed: 'No se pudieron eliminar los modelos.',
} satisfies Record<keyof typeof zh, string>
