/**
 * Read whether a checkbox is ticked. Runs inside the page (via
 * ElementHandle.evaluate), so it must stay self-contained.
 *
 * @param {Element} element a checkbox, an element with role="checkbox", or (part of) its label
 * @returns {boolean|null} the state, or null if the element does not stand for a checkbox
 */
export function getCheckedState(element) {
  const checkbox = 'input[type="checkbox"], [role="checkbox"]'
  let target = element.closest(checkbox)
  if (!target) {
    // links and buttons within a label (e.g. "read the terms") do not toggle it
    const label = element.closest('a, button') ? null : element.closest('label')
    target = label && (label.control || label.querySelector(checkbox))
  }

  if (!target || !target.matches(checkbox)) return null

  const isChecked = box => box.checked === true || box.getAttribute('aria-checked') === 'true'
  if (isChecked(target)) return true

  // custom checkboxes pair a hidden input with a visible role="checkbox" element
  const natives = target.parentElement?.querySelectorAll('input[type="checkbox"]') ?? []
  const proxies = target.parentElement?.querySelectorAll('[role="checkbox"]') ?? []
  return natives.length === 1 && proxies.length === 1 && (isChecked(natives[0]) || isChecked(proxies[0]))
}
