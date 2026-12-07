// @ts-expect-error this is a file built in the module
import { options } from '#cwa/server-options.ts'

export const loginPath: string = options.loginPath
