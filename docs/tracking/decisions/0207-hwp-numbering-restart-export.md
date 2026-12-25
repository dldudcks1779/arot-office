# 0207 — 문단 번호의 새 목록을 저장할 때 번호 정의로 옮긴다

## 맥락

`setNumberingRestart`로 1수준 번호 문단의 시작값을 바꾸면 조판에 바로 반영된다. 값을 잡아 둔 곳은 엔진의 문단 모델이라 HWP와 HWPX로 저장하면 사라졌다. AI가 쪽·단 나누기 뒤에 되살린 번호도 다시 열면 원래 목록으로 돌아갔다.

## 결정

엔진 패치 0069는 저장 사본에 새 번호 정의를 만들고 그 문단부터 같은 번호 정의를 쓰는 문단에 새 ID를 건다. 앞 문단이 참조하는 정의는 바뀌지 않는다. 앞서 쓴 ID를 다시 참조하면 그 목록의 카운터를 잇는 기존 규칙을 활용한다. 시작값은 HWP 번호 정의와 HWPX의 `numbering`·`paraHead`에 담긴다. [rhwp의 한컴 저장본 분석](https://github.com/edwardkim/rhwp/blob/main/mydocs/tech/hwp_spec_errata.md)

쪽 번호를 새로 넣는 `insertNewNumber`는 다른 종류의 번호를 다룬다. 문단 번호 대화상자는 `applyNumbering`을 사용한다. AI의 쪽·단 나누기에서 번호를 복구하는 `setNumberingRestart` 경로를 이번에 고친다.

## 원본과 다른 점

이음오피스는 저장 사본에서 1수준의 `NewStart`를 기존 파서가 읽는 정의와 참조로 옮긴다. 둘째 이하 수준에서 새로 시작할 때는 상위 카운터를 보존하면서 그보다 위로 돌아갈 때 앞 목록을 복원해야 한다. 해당 범위는 `findings.md`에 남긴다.
