// Keep each amount’s measured width so grid sizing, wrapping and open details survive a toggle.
const amounts = /[+−-]?(?:(?:US|CN)?[$¥￥][\d,.]+|[\d,.]+[%％]|\d+ 次(?=\s*$))/g
const labels = ['title','aria-label','aria-valuetext','alt']

export function maskBalances(root) {
  const originals = new Map()
  const attributes = new Map()
  const controls = '.projectionRange,.timebar,.trendUnits,.trendRanges,.fundsToggle,.fundsView > .spread:first-child'
  const inert = new Set()
  const observer = new MutationObserver(scan)

  function scan() {
    observer.disconnect()
    const pending = []
    const texts = document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
    const range = new Range()
    while (texts.nextNode()) {
      const node = texts.currentNode
      const value = node.data
      if (node.parentElement.closest('money-mask,textarea')) continue
      if (node.parentElement.closest('svg,option')) {
        const hidden=value.replace(amounts,'••••')
        if(hidden!==value)pending.push([node,[document.createTextNode(hidden)]])
        continue
      }
      const parts = []
      let last = 0
      for (const m of value.matchAll(amounts)) {
        if (m.index>last) parts.push(document.createTextNode(value.slice(last,m.index)))
        last=m.index+m[0].length
        range.setStart(node,m.index)
        range.setEnd(node,last)
        const width=range.getBoundingClientRect().width
        const mask=document.createElement('money-mask')
        mask.setAttribute('aria-label','金额已隐藏')
        mask.style.width=width?width+'px':m[0].length+'ch'
        parts.push(mask)
      }
      if (!parts.length) continue
      if (last<value.length) parts.push(document.createTextNode(value.slice(last)))
      pending.push([node,parts])
    }
    // Finish measuring before writing, including rows inside open groups.
    for(const [node,parts] of pending) {
      originals.set(node,parts)
      node.replaceWith(...parts)
    }
    for (const attr of labels) {
      for (const el of root.querySelectorAll('['+attr+']')) {
        const value=el.getAttribute(attr)
        const hidden=value.replace(amounts,'••••')
        if (value===hidden) continue
        if (!attributes.has(el)) attributes.set(el,new Map())
        attributes.get(el).set(attr,value)
        el.setAttribute(attr,hidden)
      }
    }
    for (const el of root.querySelectorAll('[data-cb],[data-change],.bankActions,a,.trendPlot,.balanceFlow,.cashGraph,.monthBar')) {
      if (el.inert || el.closest(controls)) continue
      el.inert=true
      inert.add(el)
    }
    observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:labels})
  }

  window.getSelection()?.removeAllRanges()
  document.querySelector('.trendTip')?.replaceChildren()
  document.querySelector('#dialog:not([open])')?.replaceChildren()
  root.classList.add('hiddenAmounts')
  scan()
  return () => {
    observer.disconnect()
    root.classList.remove('hiddenAmounts')
    for (const [node,parts] of originals) {
      if (!root.contains(parts[0])) continue
      parts[0].replaceWith(node)
      for (const part of parts.slice(1)) part.remove()
    }
    for (const [el,attrs] of attributes) for (const [name,value] of attrs) el.setAttribute(name,value)
    for (const el of inert) el.inert=false
  }
}
