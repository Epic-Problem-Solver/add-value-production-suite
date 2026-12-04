// A strict XML reader for Final Draft files. Invalid markup fails the parse.

export class XmlInvalid extends Error {
  constructor() {
    super('Invalid XML')
    this.name = 'XmlInvalid'
  }
}

export interface XmlElement {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
}

export type XmlNode = XmlElement | string

export function parseXml(source: string): XmlElement {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source
  const reader = new Reader(text)
  reader.skipSpace()
  reader.skipProlog()
  reader.skipSpace()
  const root = reader.element()
  reader.skipSpace()
  reader.skipProlog()
  if (!reader.done) reader.bad()
  return root
}

class Reader {
  private index = 0

  constructor(private readonly text: string) {}

  get done(): boolean {
    return this.index >= this.text.length
  }

  bad(): never {
    throw new XmlInvalid()
  }

  skipSpace() {
    while (this.index < this.text.length && /\s/u.test(this.text[this.index] ?? '')) this.index += 1
  }

  skipProlog() {
    while (this.text.startsWith('<?', this.index) || this.text.startsWith('<!--', this.index) || this.text.startsWith('<!', this.index)) {
      if (this.text.startsWith('<!--', this.index)) {
        const end = this.text.indexOf('-->', this.index + 4)
        if (end < 0) this.bad()
        this.index = end + 3
      } else if (this.text.startsWith('<?', this.index)) {
        const end = this.text.indexOf('?>', this.index + 2)
        if (end < 0) this.bad()
        this.index = end + 2
      } else {
        const end = this.text.indexOf('>', this.index + 2)
        if (end < 0) this.bad()
        this.index = end + 1
      }
      this.skipSpace()
    }
  }

  element(): XmlElement {
    if (this.text[this.index] !== '<') this.bad()
    this.index += 1
    const name = this.name()
    const attrs: Record<string, string> = {}
    while (true) {
      this.skipSpace()
      if (this.text.startsWith('/>', this.index)) {
        this.index += 2
        return { name, attrs, children: [] }
      }
      if (this.text[this.index] === '>') {
        this.index += 1
        break
      }
      const attr = this.name()
      this.skipSpace()
      if (this.text[this.index] !== '=') this.bad()
      this.index += 1
      this.skipSpace()
      attrs[attr] = this.quoted()
    }
    const children: XmlNode[] = []
    while (this.index < this.text.length) {
      if (this.text.startsWith('</', this.index)) {
        this.index += 2
        const close = this.name()
        if (close !== name) this.bad()
        this.skipSpace()
        if (this.text[this.index] !== '>') this.bad()
        this.index += 1
        return { name, attrs, children }
      }
      children.push(this.node())
    }
    this.bad()
  }

  private node(): XmlNode {
    if (this.text.startsWith('<!--', this.index)) {
      const end = this.text.indexOf('-->', this.index + 4)
      if (end < 0) this.bad()
      this.index = end + 3
      return ''
    }
    if (this.text.startsWith('<![CDATA[', this.index)) {
      const end = this.text.indexOf(']]>', this.index + 9)
      if (end < 0) this.bad()
      const value = this.text.slice(this.index + 9, end)
      this.index = end + 3
      return value
    }
    if (this.text.startsWith('<?', this.index) || (this.text.startsWith('<!', this.index) && !this.text.startsWith('<![CDATA[', this.index))) {
      this.skipProlog()
      return ''
    }
    if (this.text[this.index] === '<') return this.element()
    const next = this.text.indexOf('<', this.index)
    if (next < 0) this.bad()
    const value = decode(this.text.slice(this.index, next))
    this.index = next
    return value
  }

  private name(): string {
    const start = this.index
    const first = this.text[this.index] ?? ''
    if (!/[A-Za-z_:]/u.test(first)) this.bad()
    this.index += 1
    while (this.index < this.text.length && /[A-Za-z0-9_:.-]/u.test(this.text[this.index] ?? '')) this.index += 1
    return this.text.slice(start, this.index)
  }

  private quoted(): string {
    const quote = this.text[this.index]
    if (quote !== '"' && quote !== "'") this.bad()
    this.index += 1
    const end = this.text.indexOf(quote, this.index)
    if (end < 0) this.bad()
    const value = decode(this.text.slice(this.index, end))
    this.index = end + 1
    return value
  }
}

function decode(value: string): string {
  let out = ''
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index] ?? ''
    if (char !== '&') {
      out += char
      continue
    }
    const end = value.indexOf(';', index)
    if (end < 0) throw new XmlInvalid()
    const entity = value.slice(index + 1, end)
    out += entityValue(entity)
    index = end
  }
  return out
}

function entityValue(entity: string): string {
  if (entity === 'amp') return '&'
  if (entity === 'lt') return '<'
  if (entity === 'gt') return '>'
  if (entity === 'quot') return '"'
  if (entity === 'apos') return "'"
  if (entity.startsWith('#x')) return codePoint(Number.parseInt(entity.slice(2), 16))
  if (entity.startsWith('#')) return codePoint(Number.parseInt(entity.slice(1), 10))
  throw new XmlInvalid()
}

function codePoint(code: number): string {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) throw new XmlInvalid()
  return String.fromCodePoint(code)
}
