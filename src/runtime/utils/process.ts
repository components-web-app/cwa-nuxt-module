// Says whether the code is running in the browser or on the server.
export const useProcess = () => {
  return {
    isClient: import.meta.client,
    isServer: import.meta.server,
  }
}
