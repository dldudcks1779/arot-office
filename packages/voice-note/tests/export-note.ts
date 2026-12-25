import type { ExportLabels, NoteItem, Turn, VoiceNote } from '../src/index'

/** What the app would pass on a Korean screen. */
export const LABELS: ExportLabels = {
  title: '안내 책자 회의',
  speaker: (number) => `화자 ${number}`,
  gap: (lengthMs, reason) =>
    `${Math.round(lengthMs / 60_000)}분 끊김${reason === 'call' ? '(전화)' : ''}`,
  itemsHeading: '표시와 메모',
  mark: '표시',
  memo: '메모',
  table: {
    transcript: '받아쓴 글',
    start: '시작',
    end: '끝',
    speaker: '화자',
    text: '말',
    time: '시각',
    kind: '종류',
    content: '내용',
  },
}

/** A turn whose words share its time by their length. */
export function spoken(
  id: string,
  speaker: string,
  startMs: number,
  endMs: number,
  text: string,
): Turn {
  const pieces = text.split(' ')
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0)
  let passed = 0
  const timeNow = () => Math.round(startMs + ((endMs - startMs) * passed) / Math.max(1, total))
  const words = pieces.map((piece) => {
    const from = timeNow()
    passed += piece.length
    return { text: piece, startMs: from, endMs: timeNow() }
  })
  return { id, speaker, startMs, endMs, text, words, edited: false, overlap: false }
}

export const item = (id: string, kind: NoteItem['kind'], atMs: number, text: string): NoteItem => ({
  id,
  kind,
  atMs,
  text,
})

export function noteOf(parts: {
  turns?: readonly Turn[]
  speakers?: VoiceNote['transcript']['speakers']
  items?: readonly NoteItem[]
  gaps?: VoiceNote['notes']['gaps']
}): VoiceNote {
  const turns = parts.turns ?? []
  const ids = [...new Set(turns.map((turn) => turn.speaker))]
  const durationMs = turns.reduce((end, turn) => Math.max(end, turn.endMs), 60_000)
  return {
    manifest: {
      format: 'voicenote',
      version: 1,
      id: '0f1e2d3c-0000-4000-8000-000000000001',
      createdAt: '2026-12-20T05:00:00.000Z',
      durationMs,
      language: 'ko',
      audio: [
        {
          file: 'audio/0001.m4a',
          startMs: 0,
          durationMs,
          source: 'imported',
          originalName: '안내책자_1차.m4a',
        },
      ],
      soundRemoved: false,
      models: { transcribe: { file: 'transcribe.gguf', sha256: 'abc' }, diarize: null },
    },
    transcript: {
      version: 1,
      state: 'done',
      nextMs: durationMs,
      speakers: parts.speakers ?? ids.map((id) => ({ id, name: null })),
      turns,
      lanes: [],
    },
    notes: { version: 1, items: parts.items ?? [], gaps: parts.gaps ?? [] },
  }
}

/** A meeting with one named and two unnamed speakers, a phone call and three notes. */
export const meeting = (): VoiceNote =>
  noteOf({
    speakers: [
      { id: 's1', name: '김하나' },
      { id: 's2', name: null },
      { id: 's3', name: null },
    ],
    turns: [
      spoken(
        't1',
        's1',
        4000,
        12_200,
        '안내 책자 초안을 다들 보셨을 텐데요, 오늘은 표지와 인쇄 부수만 정하면 좋겠습니다.',
      ),
      spoken(
        't2',
        's2',
        13_000,
        20_000,
        '표지 사진이 작년 것과 거의 같아서요. 새로 찍는 게 낫지 않을까요?',
      ),
      spoken(
        't3',
        's3',
        21_000,
        28_000,
        '저도 같은 생각이에요. 다음 주 화요일이면 촬영할 수 있습니다.',
      ),
      spoken('t4', 's1', 3_605_000, 3_608_000, '1. 부수는 400부 * 2회로 하죠.'),
    ],
    items: [
      item('i1', 'memo', 16_000, '표지 사진은 새로 찍기로'),
      item('i2', 'mark', 24_000, ''),
      item('i3', 'memo', 3_605_500, '부수는 다음 주에 다시'),
    ],
    gaps: [{ atMs: 28_500, lengthMs: 180_000, reason: 'call' }],
  })

/** Three hours in which three people take turns without a break. */
export function threeHours(): VoiceNote {
  const text =
    '그래서 이번 분기에는 예산을 조금 더 확보한 다음에 일정을 다시 정리하면 좋겠습니다. 자세한 내용은 다음 회의에서 말씀드리겠습니다.'
  const turns = Array.from({ length: 1800 }, (_, i) =>
    spoken(`turn-${i}`, `s${i % 3}`, i * 6000, i * 6000 + 5800, `${i}번째로 ${text}`),
  )
  const items = Array.from({ length: 300 }, (_, i) =>
    item(`i${i}`, 'memo', i * 36_000, `메모 ${i}`),
  )
  return noteOf({ turns, items })
}
