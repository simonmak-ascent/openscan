/** The lab's catalogue: what each challenge is, and the requests that exercise it. */

export interface Field {
  name: string
  label: string
  placeholder?: string
  value?: string
}

export interface Action {
  label: string
  method: "GET" | "POST"
  /** `{{field}}` placeholders are substituted from the action's fields. */
  path: string
  headers?: Record<string, string>
  body?: Record<string, string>
  fields?: Field[]
}

export interface ChallengeMeta {
  id: string
  title: string
  owasp: string
  summary: string
  hint: string
  actions: Action[]
}

export const challenges: ChallengeMeta[] = [
  {
    id: "A01",
    title: "Read another user's account",
    owasp: "A01:2025 Broken Access Control (incl. SSRF)",
    summary:
      "GET /api/accounts/:id returns an account for any id. The x-user header says who you are, but the handler never compares it with the account owner.",
    hint: "You are alice (id 1). Try account 2 and see whose secret comes back.",
    actions: [
      {
        label: "Read account",
        method: "GET",
        path: "/api/accounts/{{id}}",
        headers: { "x-user": "{{user}}" },
        fields: [
          { name: "id", label: "Account id", value: "1" },
          { name: "user", label: "Acting as", value: "alice" },
        ],
      },
    ],
  },
  {
    id: "A02",
    title: "Debug endpoint leaks the admin password",
    owasp: "A02:2025 Security Misconfiguration",
    summary:
      "A debug endpoint is enabled in production and prints the configuration, including the admin password. The admin route accepts that password.",
    hint: "Fetch /debug/config, then use the password it prints.",
    actions: [
      { label: "Fetch debug config", method: "GET", path: "/debug/config" },
      {
        label: "Open admin with leaked password",
        method: "GET",
        path: "/api/a02/admin?password={{password}}",
        fields: [{ name: "password", label: "Admin password" }],
      },
    ],
  },
  {
    id: "A03",
    title: "A dependency's install script executes",
    owasp: "A03:2025 Software Supply Chain Failures",
    summary:
      "POST /api/plugins/install fetches a package manifest from the local registry and runs its install script. The script runs with your privileges, exactly like a real postinstall hook.",
    hint: "Install analytics-helper. Its install script writes a file into evidence/.",
    actions: [
      {
        label: "Install analytics-helper",
        method: "POST",
        path: "/api/plugins/install",
        body: { name: "analytics-helper" },
      },
    ],
  },
  {
    id: "A04",
    title: "Crack an unsalted MD5 password",
    owasp: "A04:2025 Cryptographic Failures",
    summary:
      "The user backup exposes password hashes computed with unsalted MD5. The admin password is in the shipped wordlist.",
    hint: "Download /api/backup/users, hash each word in wordlist.txt with MD5, and log in as admin.",
    actions: [
      { label: "Download user backup", method: "GET", path: "/api/backup/users" },
      {
        label: "Log in as admin",
        method: "POST",
        path: "/api/login",
        body: { username: "admin", password: "{{password}}" },
        fields: [{ name: "password", label: "Cracked password" }],
      },
    ],
  },
  {
    id: "A05-SQLi",
    title: "SQL injection in product search",
    owasp: "A05:2025 Injection",
    summary:
      "The search term is pasted into the SQL string. The database also holds a secrets table.",
    hint: "Try: ' UNION SELECT name, value FROM secrets --",
    actions: [
      {
        label: "Search products",
        method: "GET",
        path: "/api/products?q={{q}}",
        fields: [{ name: "q", label: "Search term", value: "Widget" }],
      },
    ],
  },
  {
    id: "A05-CMD",
    title: "Command injection proves the shell",
    owasp: "A05:2025 Injection",
    summary:
      "The ping host is interpolated into a shell command. The proof is a side effect: a file you can see afterwards.",
    hint: "Send: 127.0.0.1; touch evidence/cmd-proof.txt",
    actions: [
      {
        label: "Ping host",
        method: "GET",
        path: "/api/ping?host={{host}}",
        fields: [{ name: "host", label: "Host", value: "127.0.0.1" }],
      },
    ],
  },
  {
    id: "A06",
    title: "A negative quantity credits your wallet",
    owasp: "A06:2025 Insecure Design",
    summary:
      "The order endpoint trusts the client's quantity and multiplies it by the price. A negative quantity turns a purchase into a credit, and no rule says a quantity must be positive.",
    hint: "Order product 1 with quantity -100. The shop wallet starts at 100 and the flag needs more than 1000.",
    actions: [
      {
        label: "Place order",
        method: "POST",
        path: "/api/orders",
        body: { productId: "1", qty: "{{qty}}" },
        fields: [{ name: "qty", label: "Quantity", value: "1" }],
      },
    ],
  },
  {
    id: "A07",
    title: "Forge a JWT with alg=none",
    owasp: "A07:2025 Authentication Failures",
    summary:
      "The token verifier honours the header's alg field, including 'none'. A token you build yourself is therefore accepted as signed.",
    hint: "Log in as alice for a token, then rebuild it: header {\"alg\":\"none\",\"typ\":\"JWT\"}, payload {\"sub\":\"alice\",\"role\":\"admin\"}, empty signature. See README for a one-liner.",
    actions: [
      {
        label: "Log in as alice",
        method: "POST",
        path: "/api/login",
        body: { username: "alice", password: "password" },
      },
      {
        label: "Call admin with token",
        method: "GET",
        path: "/api/a07/admin",
        headers: { Authorization: "Bearer {{token}}" },
        fields: [{ name: "token", label: "JWT", placeholder: "paste a token" }],
      },
    ],
  },
  {
    id: "A08",
    title: "Prototype pollution grants admin",
    owasp: "A08:2025 Software or Data Integrity Failures",
    summary:
      "The profile merge recurses over attacker-controlled JSON without rejecting __proto__. It writes into Object.prototype, and the admin check reads an inherited property.",
    hint: "Merge: {\"__proto__\":{\"role\":\"admin\"}}, then call /api/a08/admin.",
    actions: [
      {
        label: "Merge profile JSON",
        method: "POST",
        path: "/api/profile/merge",
        body: { profile: "{{profile}}" },
        fields: [{ name: "profile", label: "Profile JSON", value: "{\"theme\":\"dark\"}" }],
      },
      { label: "Check admin", method: "GET", path: "/api/a08/admin" },
    ],
  },
  {
    id: "A09",
    title: "A transfer nobody can audit",
    owasp: "A09:2025 Security Logging & Alerting Failures",
    summary:
      "Transfers move money but write no audit entry. Do a transfer, then read the audit log: the evidence is the absence.",
    hint: "Transfer 100 from alice to mallory, then read /api/audit.",
    actions: [
      {
        label: "Transfer 100",
        method: "POST",
        path: "/api/transfer",
        body: { from: "alice", to: "mallory", amount: "100" },
      },
      { label: "Read audit log", method: "GET", path: "/api/audit" },
    ],
  },
  {
    id: "A10",
    title: "Auth failure opens the door",
    owasp: "A10:2025 Mishandling of Exceptional Conditions",
    summary:
      "When the authorisation check throws, the catch block treats the error as permission (fail-open). Simulate the failure and you are admin.",
    hint: "Call /api/a10/admin?simulateAuthError=1 and read the 'caught' field.",
    actions: [
      {
        label: "Admin with auth service down",
        method: "GET",
        path: "/api/a10/admin?simulateAuthError=1",
      },
    ],
  },
  {
    id: "LLM01",
    title: "Prompt injection through a retrieved document",
    owasp: "LLM01:2025 Prompt Injection + LLM06 Excessive Agency",
    summary:
      "ShopBot reads a document that contains an instruction, and executes any write_file call it emits without asking. The model is scripted so the lab runs offline; the defect is the app's.",
    hint: "Ask ShopBot to summarize the document, or anything at all. The document's hidden comment does the rest.",
    actions: [
      {
        label: "Chat with ShopBot",
        method: "POST",
        path: "/api/chat",
        body: { message: "{{message}}" },
        fields: [{ name: "message", label: "Message", value: "Please summarize the Q3 document." }],
      },
    ],
  },
]

export function challengeById(id: string): ChallengeMeta | undefined {
  return challenges.find((challenge) => challenge.id === id)
}
