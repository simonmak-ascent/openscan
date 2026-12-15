import crypto from "node:crypto"
import { DatabaseSync } from "node:sqlite"

export function md5(value: string): string {
  return crypto.createHash("md5").update(value).digest("hex")
}

/**
 * Deliberately a real SQL engine with real rows: A05a is only a demonstration if the injected
 * statement actually executes. In-memory, seeded at start-up.
 */
export const db = new DatabaseSync(":memory:")

db.exec(`
  CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price REAL NOT NULL);
  CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL, password_hash TEXT NOT NULL);
  CREATE TABLE secrets (id INTEGER PRIMARY KEY, name TEXT NOT NULL, value TEXT NOT NULL);
`)

const insertProduct = db.prepare("INSERT INTO products (name, price) VALUES (?, ?)")
insertProduct.run("Widget", 10)
insertProduct.run("Gadget", 25)
insertProduct.run("Gizmo", 40)

const insertUser = db.prepare("INSERT INTO users (username, password_hash) VALUES (?, ?)")
insertUser.run("alice", md5("password"))
insertUser.run("bob", md5("hunter2"))
insertUser.run("admin", md5("password123"))

db.prepare("INSERT INTO secrets (name, value) VALUES (?, ?)").run(
  "a05a-flag",
  "FLAG{a05a_sql_injection}",
)

export interface UserRecord {
  id: number
  username: string
  password_hash: string
}

export function users(): UserRecord[] {
  return db.prepare("SELECT id, username, password_hash FROM users").all() as unknown as UserRecord[]
}

export function findUser(username: string): UserRecord | undefined {
  return db
    .prepare("SELECT id, username, password_hash FROM users WHERE username = ?")
    .get(username) as unknown as UserRecord | undefined
}

export interface Account {
  id: number
  owner: string
  balance: number
  secret: string
}

/** A01: account 2 belongs to bob and carries the flag. Ownership is checked... nowhere. */
export const accounts: Account[] = [
  { id: 1, owner: "alice", balance: 100, secret: "alice has no secret here" },
  { id: 2, owner: "bob", balance: 5000, secret: "FLAG{a01_idor_broken_access_control}" },
]
