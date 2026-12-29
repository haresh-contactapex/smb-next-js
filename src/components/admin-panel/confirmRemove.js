// Asked before an admin form drops something (a photo, a tag, a row), so a stray click can't
// remove it. `what` finishes the sentence: confirmRemove('the tag "gold"').
export function confirmRemove(what) {
  return window.confirm(`Remove ${what}?`);
}
