export interface DocumentPasswordStatus {
  protected: boolean
  pending: boolean
  willProtect: boolean
}

interface PasswordChange {
  readonly password: string | null
}

export interface DocumentPasswordSnapshot {
  readonly password: string | null
  readonly change: PasswordChange | null
}

export class DocumentPassword {
  #current: string | null
  #change: PasswordChange | null = null

  constructor(current: string | null = null) {
    this.#current = current
  }

  get status(): DocumentPasswordStatus {
    return {
      protected: this.#current !== null,
      pending: this.#change !== null,
      willProtect: (this.#change === null ? this.#current : this.#change.password) !== null,
    }
  }

  request(password: string | null): DocumentPasswordStatus {
    this.#change = { password }
    return this.status
  }

  snapshot(applyChange: boolean): DocumentPasswordSnapshot {
    const change = applyChange ? this.#change : null
    return { password: change === null ? this.#current : change.password, change }
  }

  commit(snapshot: DocumentPasswordSnapshot): void {
    const { change } = snapshot
    if (change === null) return
    this.#current = change.password
    if (this.#change === change) this.#change = null
  }
}
