// A dependency-free XML 1.0 well-formedness check for the exports (no DOMParser in Node, and the
// repo keeps no XML library). It reads the document into a small tree and throws on the first
// thing the XML 1.0 (fifth edition) grammar rejects: a character outside the Char production
// (section 2.2), an unclosed or mismatched tag, an unquoted or repeated attribute, a '<' in an
// attribute value, a '&' that is not one of the five predefined entities or a character reference
// (section 4.1), content outside the single root element, text before the prolog.

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** The text directly inside this element (child elements excluded), entities decoded. */
  text: string;
}

const NAME_START = /[A-Za-z_:\u00c0-\u02ff\u0370-\u037d\u037f-\u1fff\u200c\u200d\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd]|[\ud800-\udb7f][\udc00-\udfff]/y;
const NAME_REST = /[A-Za-z0-9_:.\-\u00b7\u00c0-\u02ff\u0300-\u037d\u037f-\u1fff\u200c\u200d\u203f\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd]|[\ud800-\udb7f][\udc00-\udfff]/y;

/** The XML 1.0 Char production: tab, LF, CR, U+0020-U+D7FF, U+E000-U+FFFD, and the astral planes. */
export function badXmlChar(s: string): string | undefined {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 9 || c === 10 || c === 13 || (c >= 0x20 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd)) continue;
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        i++;
        continue;
      }
    }
    return `U+${c.toString(16).toUpperCase().padStart(4, '0')} at ${i}`;
  }
  return undefined;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(s: string, where: string): string {
  return s.replace(/&([^;\s&<]*);?/g, (m, body: string) => {
    if (!m.endsWith(';')) throw new Error(`${where}: '&' without ';' in ${JSON.stringify(m)}`);
    if (body in ENTITIES) return ENTITIES[body];
    const num = /^#(?:x([0-9A-Fa-f]+)|([0-9]+))$/.exec(body);
    if (!num) throw new Error(`${where}: unknown entity &${body};`);
    const cp = num[1] ? parseInt(num[1], 16) : parseInt(num[2], 10);
    const ch = String.fromCodePoint(cp);
    if (badXmlChar(ch)) throw new Error(`${where}: character reference to a forbidden character`);
    return ch;
  });
}

export function parseXml(xml: string): XmlNode {
  const bad = badXmlChar(xml);
  if (bad) throw new Error(`character not allowed in XML: ${bad}`);
  let i = 0;
  const fail = (msg: string): never => {
    throw new Error(`${msg} at offset ${i}: ${JSON.stringify(xml.slice(Math.max(0, i - 20), i + 30))}`);
  };
  const ws = (): void => {
    while (i < xml.length && ' \t\r\n'.includes(xml[i])) i++;
  };
  const name = (): string => {
    NAME_START.lastIndex = i;
    if (!NAME_START.test(xml)) fail('expected a name');
    const start = i;
    i = NAME_START.lastIndex;
    for (;;) {
      NAME_REST.lastIndex = i;
      if (!NAME_REST.test(xml)) break;
      i = NAME_REST.lastIndex;
    }
    return xml.slice(start, i);
  };

  if (xml.startsWith('<?xml')) {
    const end = xml.indexOf('?>');
    if (end < 0) fail('unterminated XML declaration');
    if (!/^<\?xml version="1\.0"( encoding="[A-Za-z][A-Za-z0-9._-]*")?( standalone="(yes|no)")?\s*$/.test(xml.slice(0, end))) fail('bad XML declaration');
    i = end + 2;
  }
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  let rootElements = 0;
  while (i < xml.length) {
    const top = stack[stack.length - 1];
    if (xml[i] !== '<') {
      const end = xml.indexOf('<', i);
      const raw = xml.slice(i, end < 0 ? xml.length : end);
      if (stack.length === 1) {
        if (raw.trim()) fail('text outside the root element');
      } else {
        if (raw.includes(']]>')) fail("']]>' in text");
        top.text += decode(raw, 'text');
      }
      i = end < 0 ? xml.length : end;
      continue;
    }
    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4);
      if (end < 0) fail('unterminated comment');
      if (xml.slice(i + 4, end).includes('--')) fail("'--' inside a comment");
      i = end + 3;
    } else if (xml.startsWith('<![CDATA[', i)) {
      const end = xml.indexOf(']]>', i);
      if (end < 0) fail('unterminated CDATA');
      if (stack.length === 1) fail('CDATA outside the root element');
      top.text += xml.slice(i + 9, end);
      i = end + 3;
    } else if (xml.startsWith('<?', i)) {
      const end = xml.indexOf('?>', i);
      if (end < 0) fail('unterminated processing instruction');
      i = end + 2;
    } else if (xml.startsWith('</', i)) {
      i += 2;
      const n = name();
      ws();
      if (xml[i] !== '>') fail('expected > in a closing tag');
      i++;
      if (stack.length === 1 || top.name !== n) fail(`closing tag </${n}> does not match <${top.name}>`);
      stack.pop();
    } else if (xml.startsWith('<!', i)) {
      fail('DOCTYPE and other declarations are not used by the exports');
    } else {
      i++;
      const node: XmlNode = { name: name(), attrs: {}, children: [], text: '' };
      for (;;) {
        const before = i;
        ws();
        if (xml[i] === '>' || xml.startsWith('/>', i)) break;
        if (i === before) fail('attributes need white space between them');
        const an = name();
        ws();
        if (xml[i] !== '=') fail('expected = after an attribute name');
        i++;
        ws();
        const q = xml[i];
        if (q !== '"' && q !== "'") fail('attribute value must be quoted');
        const end = xml.indexOf(q, i + 1);
        if (end < 0) fail('unterminated attribute value');
        const raw = xml.slice(i + 1, end);
        if (raw.includes('<')) fail("'<' in an attribute value");
        if (an in node.attrs) fail(`attribute ${an} given twice`);
        node.attrs[an] = decode(raw, `attribute ${an}`);
        i = end + 1;
      }
      if (stack.length === 1) {
        rootElements++;
        if (rootElements > 1) fail('more than one root element');
      }
      top.children.push(node);
      if (xml[i] === '/') i += 2;
      else {
        i++;
        stack.push(node);
      }
    }
  }
  if (stack.length !== 1) throw new Error(`unclosed element <${stack[stack.length - 1].name}>`);
  if (rootElements !== 1) throw new Error('no root element');
  return root.children[0];
}

/** Direct child elements with this name. */
export const kids = (n: XmlNode, name: string): XmlNode[] => n.children.filter((c) => c.name === name);
/** The first direct child with this name (or a clear failure). */
export function kid(n: XmlNode, name: string): XmlNode {
  const c = n.children.find((x) => x.name === name);
  if (!c) throw new Error(`<${n.name}> has no <${name}>`);
  return c;
}
