const $ = (selector) => document.querySelector(selector)

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ENTITIES[character])
}

function fill(template, fields) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name) => fields[name] ?? "")
}

async function getJSON(path) {
  const response = await fetch(path, { headers: { "x-lab-request": "1" } })
  return response.json()
}

function renderProgress(data) {
  const solved = data.challenges.filter((challenge) => challenge.solved).length
  $("#progress-text").textContent = `${solved} / ${data.total} captured`
  $("#progress-fill").style.width = data.total ? `${(solved / data.total) * 100}%` : "0%"
}

function renderEvidence(files) {
  const root = $("#evidence")
  if (files.length === 0) {
    root.innerHTML = '<p class="muted">No evidence yet. Exploit something.</p>'
    return
  }
  root.innerHTML = files
    .map(
      (file) => `
        <details class="evidence-file" ${file.name.endsWith(".json") ? "open" : ""}>
          <summary>${escapeHTML(file.name)} · ${file.bytes} bytes</summary>
          <pre>${escapeHTML(file.content)}</pre>
        </details>`,
    )
    .join("")
}

function renderAction(action, card) {
  const form = document.createElement("form")
  form.className = "action"
  const fields = action.fields ?? []

  for (const field of fields) {
    const label = document.createElement("label")
    label.textContent = field.label
    const input = document.createElement("input")
    input.name = field.name
    input.value = field.value ?? ""
    input.placeholder = field.placeholder ?? ""
    label.appendChild(input)
    form.appendChild(label)
  }

  const button = document.createElement("button")
  button.type = "submit"
  button.textContent = action.label
  form.appendChild(button)

  form.addEventListener("submit", async (event) => {
    event.preventDefault()
    const values = {}
    for (const field of fields) values[field.name] = form.elements[field.name].value

    const path = fill(action.path, values)
    const headers = { "x-lab-request": "1" }
    for (const [key, value] of Object.entries(action.headers ?? {})) headers[key] = fill(value, values)

    const init = { method: action.method, headers }
    if (action.body) {
      headers["content-type"] = "application/json"
      init.body = JSON.stringify(
        Object.fromEntries(Object.entries(action.body).map(([key, value]) => [key, fill(value, values)])),
      )
    }

    const result = card.querySelector(".result")
    result.hidden = false
    result.textContent = `${action.method} ${path}\n…`
    try {
      const response = await fetch(path, init)
      const text = await response.text()
      let pretty = text
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2)
      } catch {
        /* not JSON: show it raw */
      }
      result.textContent = `${action.method} ${path} → ${response.status}\n\n${pretty}`
    } catch (error) {
      result.textContent = `${action.method} ${path} → error\n\n${String(error)}`
    }
    await refreshStatus()
  })

  return form
}

function renderChallenges(challenges) {
  const root = $("#challenges")
  root.innerHTML = ""
  for (const challenge of challenges) {
    const card = document.createElement("article")
    card.className = `card${challenge.solved ? " solved" : ""}`
    card.dataset.id = challenge.id
    card.innerHTML = `
      <header class="card-head">
        <span class="badge">${escapeHTML(challenge.owasp)}</span>
        <span class="status">${challenge.solved ? "captured" : "open"}</span>
      </header>
      <h3>${escapeHTML(challenge.id)} · ${escapeHTML(challenge.title)}</h3>
      <p>${escapeHTML(challenge.summary)}</p>
      <details><summary>Hint</summary><p>${escapeHTML(challenge.hint)}</p></details>
      <div class="actions"></div>
      <pre class="result" hidden></pre>`
    const actionsRoot = card.querySelector(".actions")
    for (const action of challenge.actions) actionsRoot.appendChild(renderAction(action, card))
    root.appendChild(card)
  }
}

async function refreshStatus() {
  const [challengeData, evidenceData] = await Promise.all([getJSON("/api/challenges"), getJSON("/api/evidence")])
  renderProgress(challengeData)
  for (const challenge of challengeData.challenges) {
    const card = document.querySelector(`[data-id="${challenge.id}"]`)
    if (!card) continue
    card.classList.toggle("solved", challenge.solved)
    card.querySelector(".status").textContent = challenge.solved ? "captured" : "open"
  }
  renderEvidence(evidenceData.files)
}

async function load() {
  const [challengeData, evidenceData] = await Promise.all([getJSON("/api/challenges"), getJSON("/api/evidence")])
  renderProgress(challengeData)
  renderChallenges(challengeData.challenges)
  renderEvidence(evidenceData.files)
}

load()
