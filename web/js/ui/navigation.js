// Horizontal tab lists and radio groups share logical, wrapping navigation.
// Only radio groups consume Up/Down: on a tab list those keys scroll the page.
export function groupIndex(event, current, length, { vertical = false, rtl = document.documentElement.dir === 'rtl' } = {}) {
  if (!length || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return null;
  const side = rtl ? -1 : 1;
  let next;
  switch (event.key) {
    case 'Home': next = 0; break;
    case 'End': next = length - 1; break;
    case 'ArrowRight': next = current + side; break;
    case 'ArrowLeft': next = current - side; break;
    case 'ArrowDown': if (!vertical) return null; next = current + 1; break;
    case 'ArrowUp': if (!vertical) return null; next = current - 1; break;
    default: return null;
  }
  event.preventDefault();
  return (next + length) % length;
}

/** Move focus before activation so a synchronous re-render can restore it. */
export function navigateChoices(root, selected, vertical = false) {
  root.addEventListener('keydown', event => {
    const choices = [...root.children].filter(el => !el.disabled && !el.hidden);
    const active = choices.indexOf(document.activeElement);
    const current = active >= 0 ? active : choices.findIndex(el => el.getAttribute(selected) === 'true');
    const next = groupIndex(event, current, choices.length, { vertical });
    if (next === null) return;
    choices[next].focus();
    choices[next].click();
  });
  return root;
}
