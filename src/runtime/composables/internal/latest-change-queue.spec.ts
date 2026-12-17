import { describe, expect, test, vi } from 'vitest'
import { latestChangeQueue } from '#cwa/composables/internal/latest-change-queue'
import type { QueuedChange } from '#cwa/composables/internal/latest-change-queue'

interface Typed extends QueuedChange {
  value: string
}

async function microtasks() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve()
  }
}

function harness(held = false) {
  const answers: ((savedAs?: string) => void)[] = []
  const save = vi.fn((_change: Typed) => new Promise<string | undefined>((resolve) => {
    answers.push(resolve)
  }))
  const hold = vi.fn()
  const queued = vi.fn()
  const queue = latestChangeQueue<Typed>({ save, isHeld: () => held, hold, queued })
  return { queue, save, hold, queued, answers }
}

const change = (iri: string, value: string, untrack?: () => void): Typed => ({ iri, endpoint: iri, value, untrack })

describe('latestChangeQueue', () => {
  test('keeps one save in flight and sends only the newest change waiting for each IRI after it', async () => {
    const { queue, save, queued, answers } = harness()
    const dropped = vi.fn()

    void queue.send(change('/a', 'one'))
    void queue.send(change('/a', 'two', dropped))
    void queue.send(change('/a', 'three'))

    expect(save).toHaveBeenCalledOnce()
    expect(queued).toHaveBeenCalledTimes(2)
    expect(dropped).toHaveBeenCalledOnce()
    expect(queue.hasWaiting()).toBe(true)

    answers[0]!()
    await microtasks()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith(change('/a', 'three'))
    expect(queue.hasWaiting()).toBe(false)
  })

  test('a follow-up typed into the IRI just sent goes to the IRI its save returned, and one typed elsewhere stays where it was typed', async () => {
    const { queue, save, answers } = harness()

    void queue.send(change('/live', 'one'))
    void queue.send(change('/live', 'two'))
    void queue.send(change('/other', 'three'))
    answers[0]!('/draft')
    await microtasks()
    expect(save).toHaveBeenLastCalledWith({ ...change('/live', 'two'), iri: '/draft', endpoint: '/draft' })

    answers[1]!('/draft')
    await microtasks()
    expect(save).toHaveBeenLastCalledWith(change('/other', 'three'))
  })

  test('while a conflict is held the next change is handed to hold, not sent', async () => {
    const { queue, save, hold, answers } = harness(true)
    const untrack = vi.fn()

    void queue.send(change('/a', 'one'))
    void queue.send(change('/a', 'two', untrack))
    answers[0]!()
    await microtasks()

    expect(save).toHaveBeenCalledOnce()
    expect(hold).toHaveBeenCalledExactlyOnceWith(untrack)
    expect(untrack).not.toHaveBeenCalled()
  })

  test('start sends at once and supersedes a running save, whose waiting changes are then left to the new one', async () => {
    const { queue, save, answers } = harness()

    void queue.send(change('/a', 'one'))
    void queue.start(change('/a', 'now'))
    expect(save).toHaveBeenCalledTimes(2)

    void queue.send(change('/a', 'later'))
    answers[0]!()
    await microtasks()
    expect(save).toHaveBeenCalledTimes(2)

    answers[1]!()
    await microtasks()
    expect(save).toHaveBeenLastCalledWith(change('/a', 'later'))
  })

  test('drop untracks and forgets every waiting change and names their IRIs', async () => {
    const { queue, save, answers } = harness()
    const untrack = vi.fn()

    void queue.send(change('/a', 'one'))
    void queue.send(change('/b', 'two', untrack))

    expect(queue.drop()).toStrictEqual(['/b'])
    expect(untrack).toHaveBeenCalledOnce()
    answers[0]!()
    await microtasks()
    expect(save).toHaveBeenCalledOnce()
  })
})
