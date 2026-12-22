export function changesOf(before, after) {
  const shown = new Map(before.map(fragment => [fragment.key, fragment.html]))
  const wanted = new Set(after.map(fragment => fragment.key))
  const removals = before
    .filter(fragment => !wanted.has(fragment.key))
    .map(fragment => ({ type: 'remove', key: fragment.key }))
  const edits = after.flatMap((fragment, index) => {
    if (!shown.has(fragment.key)) {
      const next = after.slice(index + 1).find(later => shown.has(later.key))
      return [{ type: 'insert', key: fragment.key, html: fragment.html, before: next ? next.key : null }]
    }
    if (shown.get(fragment.key) !== fragment.html) {
      return [{ type: 'replace', key: fragment.key, html: fragment.html }]
    }
    return []
  })
  return [...removals, ...edits]
}

function elementOf(document, html) {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content.firstElementChild
}

export function apply(root, changes) {
  const nodes = new Map(Array.from(root.children, node => [node.getAttribute('data-key'), node]))
  for (const change of changes) {
    if (change.type === 'remove') {
      nodes.get(change.key).remove()
      nodes.delete(change.key)
      continue
    }
    const node = elementOf(root.ownerDocument, change.html)
    if (change.type === 'replace') {
      nodes.get(change.key).replaceWith(node)
    } else {
      root.insertBefore(node, change.before === null ? null : nodes.get(change.before))
    }
    nodes.set(change.key, node)
  }
}
