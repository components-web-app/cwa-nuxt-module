// The admin's named Vue transition classes: menus, overlays, the manager's slide up and the progress bar.
type TransitionName = 'overlay' | 'slideUp' | 'menu' | 'progressBar'

type Transitions = Record<TransitionName, {
    enterActiveClass: string
    enterFromClass: string
    enterToClass: string
    leaveActiveClass: string
    leaveFromClass: string
    leaveToClass: string
}>

export function useTransitions(): Transitions {
  return {
    overlay: {
      enterFromClass: 'cwa:transform cwa:opacity-0',
      enterActiveClass: 'cwa:duration-200 cwa:ease-out',
      enterToClass: 'cwa:opacity-100',
      leaveFromClass: 'cwa:opacity-100',
      leaveActiveClass: 'cwa:duration-200 cwa:ease-in',
      leaveToClass: 'cwa:transform cwa:opacity-0',
    },
    slideUp: {
      enterFromClass: 'cwa:transform cwa:translate-y-full',
      enterActiveClass: 'cwa:duration-200 cwa:ease-out',
      enterToClass: 'cwa:translate-y-0',
      leaveFromClass: 'cwa:translate-y-0',
      leaveActiveClass: 'cwa:duration-200 cwa:ease-in',
      leaveToClass: 'cwa:transform cwa:translate-y-full',
    },
    menu: {
      enterFromClass: 'cwa:transform cwa:opacity-0 cwa:scale-[0.97]',
      enterActiveClass: 'cwa:duration-200 cwa:ease-out',
      enterToClass: 'cwa:opacity-100',
      leaveFromClass: 'cwa:opacity-100',
      leaveActiveClass: 'cwa:duration-200 cwa:ease-in',
      leaveToClass: 'cwa:transform cwa:opacity-0 cwa:scale-[0.97]',
    },
    progressBar: {
      enterFromClass: 'cwa:transform cwa:opacity-0 cwa:w-0',
      enterActiveClass: 'cwa:duration-200 cwa:ease-out',
      enterToClass: 'cwa:opacity-100',
      leaveFromClass: 'cwa:opacity-100',
      leaveActiveClass: 'cwa:duration-300 cwa:ease-in cwa:delay-200',
      leaveToClass: 'cwa:transform cwa:opacity-0',
    },
  }
}
