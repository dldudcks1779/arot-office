/** Ends something once nobody has needed it for a while. */
export interface Linger {
  /** Something that needed it is done: the wait begins, or begins again. */
  look(): void
  forget(): void
}

export function createLinger({
  ms,
  idle,
  end,
}: {
  ms: number
  /** whether nobody needs it now; asked again when the wait is over */
  idle(): boolean
  end(): void
}): Linger {
  let timer: ReturnType<typeof setTimeout> | undefined
  const forget = (): void => {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    look() {
      forget()
      if (!idle()) return
      timer = setTimeout(() => {
        timer = undefined
        if (idle()) end()
      }, ms)
    },
    forget,
  }
}
