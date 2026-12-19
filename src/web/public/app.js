// The API only answers requests that carry this header; the browser UI sets it for you.
const HEADERS = { "x-openscan-request": "1" }

async function api(path) {
  const response = await fetch(path, { headers: HEADERS })
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  return response.json()
}

function el(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className !== undefined) node.className = className
  return node
}

let selectedRun

async function loadFindings(runId) {
  const sort = document.getElementById("sort").value
  const { findings } = await api(`/api/runs/${runId}/findings?sort=${encodeURIComponent(sort)}`)
  const box = document.getElementById("findings")
  box.replaceChildren(el("h3", runId))
  if (findings.length === 0) box.append(el("p", "No findings in this run.", "muted"))
  for (const finding of findings) {
    const row = el("div", undefined, "finding")
    row.append(el("span", finding.severity, `badge ${finding.severity}`))
    row.append(el("strong", finding.title ?? finding.rule))
    row.append(el("span", finding.owasp ?? "unmapped", "muted"))
    row.append(el("p", finding.message))
    if (finding.remediation) row.append(el("p", `Next step: ${finding.remediation}`, "muted"))
    box.append(row)
  }
}

function renderOverview(overview) {
  const box = document.getElementById("overview")
  box.replaceChildren()
  box.append(el("p", overview.headline, "overview-headline"))
  box.append(el("p", overview.explanation, "muted"))
  if (overview.topActions.length > 0) {
    box.append(el("h3", "Do this first"))
    const list = el("ol")
    for (const action of overview.topActions) list.append(el("li", action))
    box.append(list)
  }
  if (overview.suppressed > 0) {
    box.append(el("p", `${overview.suppressed} finding(s) suppressed by the triage policy.`, "muted"))
  }
  if (overview.outsideDiff > 0) {
    box.append(el("p", `${overview.outsideDiff} finding(s) outside the changed range.`, "muted"))
  }
}

async function downloadPdf(runId) {
  const response = await fetch(`/api/runs/${runId}/report.pdf`, { headers: HEADERS })
  if (!response.ok) throw new Error(`report.pdf: ${response.status}`)
  const url = URL.createObjectURL(await response.blob())
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = `openscan-${runId}.pdf`
  anchor.click()
  URL.revokeObjectURL(url)
}

function wireDownload(runId) {
  const link = document.getElementById("download-pdf")
  link.hidden = false
  link.href = `/api/runs/${runId}/${link.dataset.path}`
  link.onclick = (event) => {
    event.preventDefault()
    void downloadPdf(runId)
  }
}


async function loadAi(runId) {
  const box = document.getElementById("ai")
  box.replaceChildren()
  let doc
  try {
    doc = await api(`/api/runs/${runId}/ai`)
  } catch {
    box.append(el("p", "No AI review for this run. Run: openscan ai explain <runId>", "muted"))
    return
  }
  box.append(el("p", "Advisory only: AI output never changes findings, severities or exit codes.", "muted"))
  box.append(el("p", doc.summary))
  for (const annotation of doc.annotations) {
    const row = el("div", undefined, "finding")
    row.append(el("span", annotation.verdict, "badge"))
    row.append(el("strong", annotation.findingId))
    row.append(el("p", annotation.rationale))
    if (annotation.remediationDraft) {
      row.append(el("p", `Draft fix: ${annotation.remediationDraft}`, "muted"))
    }
    box.append(row)
  }
  for (const correlation of doc.correlations) {
    box.append(el("p", `${correlation.findingIds.join(", ")}: ${correlation.note}`, "muted"))
  }
}

async function openRun(runId) {
  selectedRun = runId
  wireDownload(runId)
  const [{ evidence }, { events }, overview] = await Promise.all([
    api(`/api/runs/${runId}/evidence`),
    api(`/api/runs/${runId}/trace`),
    api(`/api/runs/${runId}/overview`),
  ])
  renderOverview(overview)

  const timeline = document.getElementById("timeline")
  timeline.replaceChildren()
  for (const event of events) {
    const row = el("div", undefined, "timeline-row")
    row.append(el("span", event.event, "timeline-event"))
    row.append(el("span", `#${event.seq} ${event.plugin ?? ""}`, "muted"))
    row.append(el("span", JSON.stringify(event.data).slice(0, 120), "muted"))
    timeline.append(row)
  }

  const evidenceBox = document.getElementById("evidence")
  evidenceBox.replaceChildren()
  for (const group of evidence) {
    evidenceBox.append(el("h3", group.plugin))
    for (const file of group.files) {
      evidenceBox.append(el("p", `${file.name} (${file.bytes} bytes)`, "muted"))
    }
  }

  await loadFindings(runId)
  await loadAi(runId)
}

async function main() {
  const { runs } = await api("/api/runs")
  const runsBox = document.getElementById("runs")
  if (runs.length === 0) runsBox.append(el("p", "No runs yet. Run a scan first.", "muted"))
  for (const run of runs) {
    const button = el("button", `${run.runId} · ${run.findings} finding(s)`)
    button.addEventListener("click", () => void openRun(run.runId))
    runsBox.append(button)
  }
  const { plugins } = await api("/api/plugins")
  const pluginBox = document.getElementById("plugins")
  for (const plugin of plugins) {
    pluginBox.append(el("p", `${plugin.id} · ${plugin.state} · ${plugin.capabilities.join(", ")}`))
  }
  document.getElementById("sort").addEventListener("change", () => {
    if (selectedRun) void loadFindings(selectedRun)
  })
}

void main()
