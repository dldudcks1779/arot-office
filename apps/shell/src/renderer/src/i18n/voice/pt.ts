import type { zh } from './zh'

export const pt = {
  recording: 'Gravando',
  paused: 'Em pausa',
  showRecording: 'Ir para a gravação',
  unsavedTitle: 'Gravações não salvas',
  recordedOn: 'Gravado: {when}',
  addedTo: 'Gravado em seguida a {name}',
  unread: 'Há som ilegível',
  endedDisk: 'Gravação encerrada: sem espaço',
  endedAppAbsent: 'Gravação encerrada: o aplicativo estava fechado',
  endedSystem: 'Gravação encerrada: o computador foi desligado ou a sessão encerrada',
  endedBroken: 'A gravação foi interrompida',
  checking: 'Verificando',
  open: 'Abrir',
  delete: 'Excluir',
  openOne: 'Abrir {name}',
  deleteOne: 'Excluir {name}',
  models: 'Modelos de transcrição',
  modelsDesc:
    'Os modelos que transformam gravações em texto usam {size} neste computador. Se forem excluídos, serão baixados de novo na próxima vez que forem necessários.',
  modelsDelete: 'Excluir os modelos',
  modelsConfirm:
    'Excluir os modelos de transcrição? Uma transcrição em andamento é interrompida. As gravações e o texto ficam.',
  modelsFailed: 'Não foi possível excluir os modelos.',
} satisfies Record<keyof typeof zh, string>
