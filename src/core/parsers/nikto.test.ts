import { describe, expect, it } from "vitest"

import { MAX_XML_BYTES, MAX_XML_ITEMS, parseNikto, parseNiktoXml } from "./nikto.ts"

describe("parseNikto", () => {
  it("reads an array of entries with ids, messages and URIs", () => {
    const findings = parseNikto(
      JSON.stringify([
        { id: "999957", osvdbid: "0", msg: "The anti-clickjacking X-Frame-Options header is not present.", uri: "/" },
        { id: "000001", msg: "Server leaks inodes via ETags (high)", uri: "/admin" },
      ]),
    )
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "999957", severity: "medium", url: "/" })
    expect(findings[1]).toMatchObject({ severity: "high", url: "/admin" })
  })

  it("reads a host object carrying vulnerabilities", () => {
    const findings = parseNikto(JSON.stringify({ host: "x", vulnerabilities: [{ id: "1", msg: "x", uri: "/a" }] }))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.rule).toBe("1")
  })

  it("throws on non-JSON and a document with no entries", () => {
    expect(() => parseNikto("nope")).toThrow(/not JSON/)
    expect(() => parseNikto("{}")).toThrow(/no vulnerability entries/)
  })
})

const MODERN_XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE niktoscans PUBLIC "SYSTEM" "/opt/nikto/program/templates/nikto.dtd">
<niktoscans>
  <niktoscan hoststest="0" options="-h https://example.test/" version="2.6.1">
    <scandetails targetip="203.0.113.10" targethostname="example.test" targetport="443">
      <ssl ciphers="TLS_AES_256_GCM_SHA384" issuers="/CN=Example CA" info="/CN=example.test" cn="example.test" altnames="example.test" />
      <item id="000287" method="GET">
        <description>/: Retrieved x-powered-by header: ASP.NET.</description>
        <uri>/</uri>
      </item>
      <item id="999961" method="GET">
        <description>/home: Cookie created without the secure flag.</description>
        <uri>/home</uri>
      </item>
    </scandetails>
  </niktoscan>
</niktoscans>`

const OLD_XML = `<?xml version="1.0" ?>
<!DOCTYPE niktoscan SYSTEM "/usr/share/doc/nikto/nikto.dtd">
<niktoscan hoststest="0" options="-h http://localhost:8097/" version="2.1.5">
<scandetails targetip="127.0.0.1" targethostname="localhost" targetport="8097">
<item id="000001" osvdbid="0" method="GET">
<description><![CDATA[The anti-clickjacking X-Frame-Options header is not present.]]></description>
<uri><![CDATA[/]]></uri>
<namelink><![CDATA[http://localhost:8097/]]></namelink>
</item>
</scandetails>
</niktoscan>`

describe("parseNiktoXml", () => {
  it("reads items from a modern report and needs no DTD", () => {
    const findings = parseNiktoXml(MODERN_XML)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "000287", severity: "medium", url: "/" })
    expect(findings[1]).toMatchObject({ rule: "999961", url: "/home" })
  })

  it("decodes only the predefined and numeric entities", () => {
    const xml = `<niktoscans><item id="1"><description>A &amp; B &#39;C&#x27;</description><uri>/a?x=1&amp;y=2</uri></item></niktoscans>`
    const [finding] = parseNiktoXml(xml)
    expect(finding?.message).toBe("A & B 'C'")
    expect(finding?.url).toBe("/a?x=1&y=2")
  })

  it("rejects a document that declares entities", () => {
    const xml = `<!DOCTYPE niktoscans [<!ENTITY boom "expanded">]><niktoscans><item id="1"><description>&boom;</description></item></niktoscans>`
    expect(() => parseNiktoXml(xml)).toThrow(/entity declarations/)
  })

  it("returns no findings for a marked report with no items", () => {
    expect(parseNiktoXml("<niktoscans></niktoscans>")).toEqual([])
  })

  it("throws on a document that is not a Nikto report", () => {
    expect(() => parseNiktoXml("<html><body>502 Bad Gateway</body></html>")).toThrow(
      /not a Nikto XML report/,
    )
  })

  it("enforces the size cap", () => {
    expect(() => parseNiktoXml("a".repeat(MAX_XML_BYTES + 1))).toThrow(/size cap/)
  })

  it("enforces the item cap", () => {
    const item = `<item id="1"><description>x</description><uri>/</uri></item>`
    const xml = `<niktoscans>${item.repeat(MAX_XML_ITEMS + 1)}</niktoscans>`
    expect(() => parseNiktoXml(xml)).toThrow(/item cap exceeded/)
  })

  it("truncates the message and the URI", () => {
    const xml = `<niktoscans><item id="1"><description>${"d".repeat(300)}</description><uri>/${"u".repeat(3000)}</uri></item></niktoscans>`
    const [finding] = parseNiktoXml(xml)
    expect(finding?.message).toHaveLength(200)
    expect(finding?.url).toHaveLength(2048)
  })

  it("throws on an unterminated item", () => {
    const xml = `<niktoscans><item id="1"><description>x</description></niktoscans>`
    expect(() => parseNiktoXml(xml)).toThrow(/unterminated item/)
  })

  it("treats a comment marker inside CDATA as literal text", () => {
    const xml = `<niktoscans><item id="1"><description><![CDATA[<!-- no close]]></description><uri>/</uri></item></niktoscans>`
    const [finding] = parseNiktoXml(xml)
    expect(finding?.message).toBe("<!-- no close")
  })

  it("ignores markup and entities inside CDATA", () => {
    const xml = `<niktoscans><item id="7"><description><![CDATA[<!-- not a comment --> <item id="evil"> </item> &amp; <description>]]></description><uri><![CDATA[/a]]></uri></item></niktoscans>`
    const findings = parseNiktoXml(xml)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "7", url: "/a" })
    expect(findings[0]?.message).toContain("<!-- not a comment -->")
    expect(findings[0]?.message).toContain("&amp;")
  })

  it("does not reject an entity declaration that is only CDATA text", () => {
    const xml = `<niktoscans><item id="1"><description><![CDATA[<!ENTITY is literal here]]></description><uri>/</uri></item></niktoscans>`
    expect(parseNiktoXml(xml)[0]?.message).toContain("<!ENTITY")
  })

  it("does not let a comment's CDATA marker hide later items", () => {
    const xml = `<niktoscans><!-- <![CDATA[ --><item id="1"><description>x</description><uri>/</uri></item></niktoscans>`
    const findings = parseNiktoXml(xml)
    expect(findings).toHaveLength(1)
    expect(findings[0]?.rule).toBe("1")
  })

  it("scans many CDATA spans linearly", () => {
    const xml = `<niktoscans>${"<![CDATA[]]>".repeat(100_000)}</niktoscans>`
    expect(parseNiktoXml(xml)).toEqual([])
  })

  it("does not let one comment's CDATA marker blind the next comment", () => {
    const xml = `<niktoscans><!-- <![CDATA[ --><!-- <item id="evil"> --><item id="3"><description>x</description><uri>/</uri></item></niktoscans>`
    const findings = parseNiktoXml(xml)
    expect(findings).toHaveLength(1)
    expect(findings[0]?.rule).toBe("3")
  })

  it("strips comments outside CDATA", () => {
    const xml = `<niktoscans><!-- <item id="evil"> --><item id="3"><description>x</description><uri>/</uri></item></niktoscans>`
    const findings = parseNiktoXml(xml)
    expect(findings).toHaveLength(1)
    expect(findings[0]?.rule).toBe("3")
  })

  it("strips tags linearly on a long run of bare '<'", () => {
    const xml = `<niktoscans><item id="1"><description>${"<".repeat(200_000)}</description><uri>/</uri></item></niktoscans>`
    const [finding] = parseNiktoXml(xml)
    expect(finding?.message).toBe("<".repeat(200))
  })

  it("does not read a field from the next item", () => {
    const xml = `<niktoscans><item id="1"><uri>/a</uri></item><item id="2"><description>second</description><uri>/b</uri></item></niktoscans>`
    const findings = parseNiktoXml(xml)
    expect(findings[0]?.message).toBe("Nikto finding")
    expect(findings[1]?.message).toBe("second")
  })

  it("reads the CDATA shape nikto 2.1.x writes", () => {
    const [finding] = parseNiktoXml(OLD_XML)
    expect(finding).toMatchObject({
      rule: "000001",
      message: "The anti-clickjacking X-Frame-Options header is not present.",
      url: "/",
    })
  })
})
