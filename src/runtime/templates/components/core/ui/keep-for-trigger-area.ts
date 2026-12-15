// Keeps a popover open when focus lands on the area around its own open trigger.
export function keepForTriggerArea(event: Event) {
  if (event.target instanceof Element && event.target.querySelector('[aria-haspopup][aria-expanded="true"]')) {
    event.preventDefault()
  }
}
