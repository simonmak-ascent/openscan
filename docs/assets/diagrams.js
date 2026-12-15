/* OpenScan docs diagrams — renders fenced mermaid blocks with the page's --ap-* tokens. */
(function () {
  "use strict"

  function readToken(styles, name) {
    return styles.getPropertyValue(name).trim()
  }

  function restore(item) {
    if (item.container.parentNode) item.container.parentNode.removeChild(item.container)
    item.pre.hidden = false
  }

  function headingFor(el) {
    var node = el
    while (node && node !== document.body) {
      var prev = node.previousElementSibling
      while (prev) {
        if (prev.tagName && /^H[1-6]$/.test(prev.tagName)) return (prev.textContent || "").trim()
        var inner = prev.querySelector ? prev.querySelector("h1,h2,h3,h4,h5,h6") : null
        if (inner) return (inner.textContent || "").trim()
        prev = prev.previousElementSibling
      }
      node = node.parentElement
    }
    return ""
  }

  function labelSvg(item) {
    var svg = item.container.querySelector("svg")
    if (!svg) return
    var heading = headingFor(item.container)
    var label = heading || "OpenScan diagram"
    svg.setAttribute("role", "img")
    svg.setAttribute("aria-label", label)
    var title = document.createElementNS(svg.namespaceURI, "title")
    title.textContent = label
    svg.insertBefore(title, svg.firstChild)
  }

  function render() {
    var blocks = document.querySelectorAll("pre > code.language-mermaid")
    if (blocks.length === 0 || typeof window.mermaid === "undefined") return
    var styles = window.getComputedStyle(document.documentElement)
    var page = readToken(styles, "--ap-color-surface-page")
    var raised = readToken(styles, "--ap-color-surface-raised")
    var text = readToken(styles, "--ap-color-text")
    var body = readToken(styles, "--ap-color-text-body")
    var light = readToken(styles, "--ap-color-text-light")
    var accent = readToken(styles, "--ap-color-text-accent")
    var border = readToken(styles, "--ap-color-border-subtle")
    var teal = readToken(styles, "--ap-color-teal-button")
    var gold = readToken(styles, "--ap-color-gold")
    var fontBody = readToken(styles, "--ap-font-body")
    var fontHeading = readToken(styles, "--ap-font-heading")
    try {
      window.mermaid.initialize({
        startOnLoad: false,
        theme: "base",
        securityLevel: "strict",
        useMaxWidth: true,
        fontFamily: fontBody || fontHeading,
        themeVariables: {
          darkMode: true,
          background: page,
          mainBkg: raised,
          primaryColor: raised,
          primaryTextColor: text,
          primaryBorderColor: border,
          secondaryColor: raised,
          secondaryTextColor: body,
          secondaryBorderColor: border,
          tertiaryColor: raised,
          tertiaryTextColor: body,
          textColor: body,
          titleColor: text,
          lineColor: light,
          defaultLinkColor: accent,
          nodeBorder: border,
          clusterBkg: raised,
          clusterBorder: border,
          edgeLabelBackground: page,
          actorBkg: raised,
          actorBorder: border,
          actorTextColor: text,
          actorLineColor: border,
          signalColor: accent,
          signalTextColor: body,
          labelBoxBkgColor: raised,
          labelBoxBorderColor: border,
          labelTextColor: text,
          loopTextColor: body,
          noteBkgColor: raised,
          noteBorderColor: gold,
          noteTextColor: body,
          pieSectionTextColor: text,
          pieLegendTextColor: body,
          pieStrokeColor: page,
          pieOuterStrokeColor: border,
          pieTitleTextColor: text,
          pie1: teal,
          pie2: gold,
          pie3: accent,
          pie4: light
        }
      })
    } catch (error) {
      return
    }
    var nodes = []
    var items = []
    for (var i = 0; i < blocks.length; i++) {
      var code = blocks[i]
      var pre = code.parentElement
      if (!pre || !pre.parentNode) continue
      var container = document.createElement("div")
      container.className = "mermaid"
      container.textContent = code.textContent || ""
      pre.parentNode.insertBefore(container, pre.nextSibling)
      pre.hidden = true
      nodes.push(container)
      items.push({ pre: pre, container: container })
    }
    window.mermaid.run({ nodes: nodes }).then(function () {
      for (var j = 0; j < items.length; j++) labelSvg(items[j])
    }).catch(function () {
      for (var k = 0; k < items.length; k++) restore(items[k])
    })
  }

  try {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", render)
    } else {
      render()
    }
  } catch (error) {
    /* leave the original fenced blocks readable */
  }
})()
