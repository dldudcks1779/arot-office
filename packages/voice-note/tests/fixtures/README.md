# conversations.json

What the two speech models made of synthetic Korean conversations, with the truth beside it. Every entry is `what@startMs-endMs`.

- `spoken`: who really spoke (a speaker number of the corpus).
- `voices`: the stretches of `Nemotron-3-Diarization-Q8_0.gguf`.
- `pieces`: the words of `cohere-transcribe-2.0-nano-Q5_K_M.gguf`.

The conversations are sentences of the [Zeroth-Korean](https://www.openslr.org/40/) test set (CC BY 4.0, Lucas Jo and Wonkyum Lee), cut up and put one after another. The words are the engine's and contain its mistakes.

| Set                                    | What it is                                                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `z2-1`, `z3-1`, `z4-1`, `z4-2`, `z6-1` | 2 to 6 people taking turns. The sets on which 95.3 % of the words went to the right person when the models were chosen       |
| `z4-1-pieces`                          | `z4-1` heard in pieces of at most 30 s, as a long recording is. `voicesOfFirst39100`: the same when only that much was there |
| `short-3`                              | 3 people who change every second or so, with hardly a breath between them                                                    |
| `over-3`                               | 3 people who start 0.3 to 1 s before the last one ends                                                                       |
