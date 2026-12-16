// Builds an instance of a class that vi.mock has auto-mocked, without its constructor arguments.
export function mockedInstance<T>(Class: abstract new (...args: never[]) => T): T {
  return new (Class as unknown as new () => T)()
}
