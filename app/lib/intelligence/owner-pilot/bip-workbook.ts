/** Server-only, deliberately restricted OOXML supplier reader. Never evaluates formulas.
 * All local/central ZIP metadata is validated before any inflation; output is capped independently. */
import { inflateRawSync } from 'node:zlib';
import { ensure, hash } from '../contracts/validation';
import { extractSupplierRows, type SupplierPriceEvidence } from './bip-pricing';
export const BIP_XLSX_MAX = 1024 * 1024;
const ENTRY_MAX = 2 * 1024 * 1024,
  TOTAL_MAX = 8 * 1024 * 1024;
const allowed = (n: string) =>
  /^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:core|app)\.xml|xl\/(?:workbook|styles|sharedStrings)\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/theme\/theme\d+\.xml|xl\/worksheets\/sheet\d+\.xml)$/.test(
    n,
  );
function crc32(b: Buffer) {
  let c = 0xffffffff;
  for (const v of b) {
    c ^= v;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
export function workbookParts(b: Buffer): Map<string, Buffer> {
  const ok = (x: unknown) => ensure(!!x, 'Unsupported or unsafe workbook ZIP');
  ok(b.length >= 22 && b.length <= BIP_XLSX_MAX);
  const e = b.length - 22; // no archive comment, ZIP64, spanning, or trailing bytes
  ok(
    b.readUInt32LE(e) === 0x06054b50 &&
      b.readUInt16LE(e + 4) === 0 &&
      b.readUInt16LE(e + 6) === 0 &&
      b.readUInt16LE(e + 20) === 0,
  );
  const count = b.readUInt16LE(e + 10),
    start = b.readUInt32LE(e + 16),
    length = b.readUInt32LE(e + 12);
  ok(count > 0 && count <= 64 && b.readUInt16LE(e + 8) === count && start + length === e);
  const entries: {
    name: string;
    offset: number;
    data: number;
    end: number;
    method: number;
    size: number;
    crc: number;
  }[] = [];
  let p = start,
    total = 0;
  const names = new Set<string>();
  for (let i = 0; i < count; i++) {
    ok(p + 46 <= e && b.readUInt32LE(p) === 0x02014b50);
    const flags = b.readUInt16LE(p + 8),
      method = b.readUInt16LE(p + 10),
      crc = b.readUInt32LE(p + 16),
      compressed = b.readUInt32LE(p + 20),
      size = b.readUInt32LE(p + 24),
      n = b.readUInt16LE(p + 28),
      extra = b.readUInt16LE(p + 30),
      comment = b.readUInt16LE(p + 32),
      offset = b.readUInt32LE(p + 42);
    ok(
      (flags === 0 || flags === 0x800) &&
        (method === 0 || method === 8) &&
        b.readUInt16LE(p + 34) === 0 &&
        extra === 0 &&
        comment === 0 &&
        n > 0 &&
        n <= 160 &&
        p + 46 + n <= e,
    );
    const name = b.subarray(p + 46, p + 46 + n).toString('latin1');
    ok(allowed(name) && !names.has(name));
    names.add(name);
    p += 46 + n;
    total += size;
    ok(
      size > 0 &&
        size <= ENTRY_MAX &&
        total <= TOTAL_MAX &&
        compressed > 0 &&
        compressed <= BIP_XLSX_MAX &&
        size <= compressed * 200 &&
        (method !== 0 || size === compressed),
    );
    ok(
      offset + 30 + n <= start &&
        b.readUInt32LE(offset) === 0x04034b50 &&
        b.readUInt16LE(offset + 6) === flags &&
        b.readUInt16LE(offset + 8) === method &&
        b.readUInt32LE(offset + 14) === crc &&
        b.readUInt32LE(offset + 18) === compressed &&
        b.readUInt32LE(offset + 22) === size &&
        b.readUInt16LE(offset + 26) === n &&
        b.readUInt16LE(offset + 28) === 0 &&
        b.subarray(offset + 30, offset + 30 + n).toString('latin1') === name,
    );
    const data = offset + 30 + n,
      end = data + compressed;
    ok(end <= start);
    entries.push({ name, offset, data, end, method, size, crc });
  }
  ok(p === e);
  let end = 0;
  for (const x of entries.slice().sort((a, c) => a.offset - c.offset)) {
    ok(x.offset === end);
    end = x.end;
  }
  ok(end === start);
  const out = new Map<string, Buffer>();
  for (const x of entries) {
    const raw = b.subarray(x.data, x.end);
    const decoded =
      x.method === 0
        ? null
        : (inflateRawSync(raw, { maxOutputLength: x.size, info: true }) as unknown as {
            buffer: Buffer;
            engine: { bytesWritten: number };
          });
    const data = decoded ? decoded.buffer : raw;
    ok(!decoded || decoded.engine.bytesWritten === raw.length);
    ok(data.length === x.size && crc32(data) === x.crc);
    out.set(x.name, data);
  }
  return out;
}
// Restricted XML grammar: no DTD, processing instructions, CDATA, custom entities, or prefixed element names.
type Xml = { tag: string; attrs: Record<string, string>; children: Xml[]; text: string };
function decode(s: string) {
  ensure(
    !/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/.test(s),
    'Unsupported XML entity',
  );
  return s.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g, (_, k: string) => {
    if (k[0] !== '#')
      return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[k];
    const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1));
    ensure(
      n === 9 ||
        n === 10 ||
        n === 13 ||
        (n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)),
      'Invalid XML character',
    );
    return String.fromCodePoint(n);
  });
}
function xml(b: Buffer): Xml {
  const s = new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^<\?xml\s+[^?]*\?>/, '');
  ensure(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s), 'Invalid XML control data');
  const root: Xml = { tag: 'root', attrs: {}, children: [], text: '' },
    stack = [root];
  let p = 0,
    n = 0;
  while (p < s.length) {
    const current = stack[stack.length - 1];
    if (s[p] !== '<') {
      const next = s.indexOf('<', p),
        end = next < 0 ? s.length : next;
      current.text += decode(s.slice(p, end));
      p = end;
      continue;
    }
    const m = /^<(\/?)([A-Za-z][\w.-]*)([^<>]*?)>/.exec(s.slice(p));
    ensure(m, 'Unsupported XML markup');
    p += m[0].length;
    const [, close, tag, raw] = m;
    if (close) {
      ensure(!raw.trim() && stack.length > 1 && current.tag === tag, 'Mismatched XML tag');
      stack.pop();
      continue;
    }
    const empty = raw.endsWith('/'),
      attrs: Record<string, string> = Object.create(null);
    let tail = empty ? raw.slice(0, -1) : raw;
    while (tail.trim()) {
      const a = /^\s+([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tail);
      ensure(a && !(a[1] in attrs), 'Unsupported XML attribute');
      attrs[a[1]] = decode(a[2] ?? a[3]);
      tail = tail.slice(a[0].length);
    }
    ensure(++n <= 50000 && stack.length <= 24, 'Workbook XML complexity limit');
    const node = { tag, attrs, children: [], text: '' };
    current.children.push(node);
    if (!empty) stack.push(node);
  }
  ensure(
    stack.length === 1 && root.children.length === 1 && !root.text.trim(),
    'Malformed XML root',
  );
  return root.children[0];
}
const children = (n: Xml, t: string) => n.children.filter((x) => x.tag === t);
function one(n: Xml, t: string) {
  const c = children(n, t);
  ensure(c.length === 1, `Workbook ${t} missing or ambiguous`);
  return c[0];
}
function leaf(n: Xml) {
  ensure(!n.children.length && n.text.length <= 4000, 'Unsupported workbook cell text');
  return n.text;
}
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
export function extractSupplierWorkbook(b: Buffer, sourceHash: string): SupplierPriceEvidence {
  hash(sourceHash, 'workbook source hash');
  const parts = workbookParts(b);
  const get = (name: string) => {
    const v = parts.get(name);
    ensure(v, `Workbook part missing: ${name}`);
    const root = xml(v);
    const check = (n: Xml) => {
      for (const c of n.children) {
        ensure(!c.attrs.xmlns || c.attrs.xmlns === root.attrs.xmlns, 'Workbook namespace override');
        check(c);
      }
    };
    check(root);
    return root;
  };
  // Package content types and relationships are explicitly checked; no links, macros, embeddings, or alternate worksheets.
  const types = get('[Content_Types].xml');
  ensure(
    types.tag === 'Types' &&
      types.attrs.xmlns === 'http://schemas.openxmlformats.org/package/2006/content-types',
    'Workbook content types',
  );
  ensure(
    types.children.every(
      (x) =>
        ['Default', 'Override'].includes(x.tag) &&
        !/(macro|external|ole|binary|activex)/i.test(x.attrs.ContentType ?? ''),
    ),
    'Unsupported workbook content type',
  );
  ensure(
    types.children.some(
      (x) =>
        x.attrs.PartName === '/xl/workbook.xml' &&
        x.attrs.ContentType ===
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
    ),
    'Not a standard XLSX workbook',
  );
  const relations = (path: string, base: string) => {
    const r = get(path);
    ensure(r.tag === 'Relationships' && r.attrs.xmlns === PKG, 'Workbook relationships');
    const map = new Map<string, { target: string; type: string }>();
    for (const x of r.children) {
      const { Id, Target, Type, TargetMode } = x.attrs;
      ensure(
        x.tag === 'Relationship' && Id && Target && Type && !TargetMode && !map.has(Id),
        'Unsupported workbook relationship',
      );
      const target = Target.startsWith('/') ? Target.slice(1) : base + Target;
      ensure(parts.has(target) && allowed(target), 'Workbook relationship target');
      map.set(Id, { target, type: Type });
    }
    return map;
  };
  const root = relations('_rels/.rels', '');
  ensure(
    [...root.values()].filter(
      (x) => x.type === REL + '/officeDocument' && x.target === 'xl/workbook.xml',
    ).length === 1 &&
      [...root.values()].every(
        (x) => x.target === 'xl/workbook.xml' || x.target.startsWith('docProps/'),
      ),
    'Unsupported package relationship',
  );
  const rel = relations('xl/_rels/workbook.xml.rels', 'xl/');
  ensure(
    [...rel.values()].every((x) =>
      [REL + '/worksheet', REL + '/styles', REL + '/sharedStrings', REL + '/theme'].includes(
        x.type,
      ),
    ),
    'Unsupported workbook relationship type',
  );
  const wb = get('xl/workbook.xml');
  ensure(wb.tag === 'workbook' && wb.attrs.xmlns === MAIN, 'Unsupported workbook namespace');
  ensure(
    wb.children.every((x) =>
      [
        'fileVersion',
        'workbookPr',
        'workbookProtection',
        'bookViews',
        'sheets',
        'calcPr',
        'definedNames',
      ].includes(x.tag),
    ),
    'Unsupported workbook feature',
  );
  ensure(
    children(wb, 'definedNames').every((x) => !x.children.length && !x.text.trim()),
    'Workbook defined names unsupported',
  );
  ensure(
    children(wb, 'workbookProtection').every(
      (x) => !x.children.length && !x.text.trim() && !Object.keys(x.attrs).length,
    ),
    'Workbook protection unsupported',
  );
  const sheets = one(wb, 'sheets').children;
  ensure(sheets.length > 0 && sheets.length <= 12, 'Workbook sheet count');
  const seen = new Set<string>(),
    sheetNames = new Set<string>();
  for (const [kind, path] of [
    ['sharedStrings', 'xl/sharedStrings.xml'],
    ['styles', 'xl/styles.xml'],
  ]) {
    const refs = [...rel.values()].filter((x) => x.type === REL + '/' + kind);
    ensure(
      parts.has(path) ? refs.length === 1 && refs[0].target === path : refs.length === 0,
      'Unmapped workbook metadata',
    );
  }
  const styles = parts.has('xl/styles.xml') ? get('xl/styles.xml') : null;
  let generalStyle = true;
  if (styles) {
    ensure(styles.tag === 'styleSheet' && styles.attrs.xmlns === MAIN, 'Workbook styles namespace');
    const xf = one(styles, 'cellXfs').children[0];
    generalStyle =
      !!xf &&
      xf.tag === 'xf' &&
      xf.attrs.numFmtId === '0' &&
      (!xf.attrs.applyNumberFormat ||
        xf.attrs.applyNumberFormat === '0' ||
        xf.attrs.applyNumberFormat === 'false');
  }
  const shared = parts.has('xl/sharedStrings.xml') ? get('xl/sharedStrings.xml') : null;
  const strings = shared
    ? shared.children.map((x) => {
        ensure(x.tag === 'si' && x.children.length === 1, 'Rich shared strings unsupported');
        return leaf(one(x, 't'));
      })
    : [];
  if (shared)
    ensure(
      shared.tag === 'sst' && shared.attrs.xmlns === MAIN && strings.length <= 10000,
      'Shared string limit',
    );
  const rows: { values: string[]; location: (cols: number[]) => string }[] = [],
    issues: string[] = [];
  let formulas = 0,
    unsupported = 0,
    cells = 0;
  for (const sheet of sheets) {
    const name = sheet.attrs.name,
      r = rel.get(sheet.attrs['r:id']);
    ensure(
      sheet.tag === 'sheet' &&
        name &&
        name.length <= 31 &&
        !/[\r\n\t]/.test(name) &&
        !sheetNames.has(name.toLowerCase()) &&
        r?.type === REL + '/worksheet' &&
        /^xl\/worksheets\/sheet\d+\.xml$/.test(r.target) &&
        !seen.has(r.target),
      'Unsupported sheet identity',
    );
    seen.add(r.target);
    sheetNames.add(name.toLowerCase());
    ensure(
      (sheet.attrs['xmlns:r'] ?? wb.attrs['xmlns:r']) === REL,
      'Worksheet relationship namespace',
    );
    if (sheet.attrs.state && sheet.attrs.state !== 'visible')
      issues.push(`Hidden worksheet ${name} requires review.`);
    const ws = get(r.target);
    ensure(ws.tag === 'worksheet' && ws.attrs.xmlns === MAIN, 'Worksheet namespace');
    ensure(
      ws.children.every((x) =>
        [
          'sheetPr',
          'dimension',
          'sheetViews',
          'sheetFormatPr',
          'cols',
          'sheetData',
          'pageMargins',
          'pageSetup',
          'printOptions',
        ].includes(x.tag),
      ),
      'Unsupported worksheet feature (e.g. merges, links, tables)',
    );
    if (
      children(ws, 'cols').some((n) =>
        n.children.some(
          (c) =>
            c.attrs.hidden === '1' ||
            c.attrs.hidden === 'true' ||
            (c.attrs.style && c.attrs.style !== '0'),
        ),
      ) ||
      children(ws, 'sheetFormatPr').some(
        (n) => n.attrs.zeroHeight === '1' || n.attrs.zeroHeight === 'true',
      )
    )
      issues.push(`Hidden or formatted column/default row in worksheet ${name} requires review.`);
    let previous = 0;
    for (const row of one(ws, 'sheetData').children) {
      const rn = Number(row.attrs.r);
      ensure(
        row.tag === 'row' &&
          /^\d+$/.test(row.attrs.r ?? '') &&
          Number.isInteger(rn) &&
          rn > previous &&
          rn <= 1000000 &&
          rows.length < 1000,
        'Workbook row limit or identity',
      );
      previous = rn;
      const values: string[] = [],
        refs = new Set<number>();
      let blocked = false;
      if (
        row.attrs.hidden === '1' ||
        row.attrs.hidden === 'true' ||
        (row.attrs.s && row.attrs.s !== '0')
      )
        blocked = true;
      for (const cell of row.children) {
        const ref = /^([A-Z]{1,3})([1-9]\d*)$/.exec(cell.attrs.r ?? '');
        ensure(
          cell.tag === 'c' && ref && Number(ref[2]) === rn && ++cells <= 20000,
          'Workbook cell limit or reference',
        );
        let col = 0;
        for (const ch of ref[1]) col = col * 26 + ch.charCodeAt(0) - 64;
        ensure(col <= 100 && !refs.has(col), 'Workbook column limit or duplicate cell');
        refs.add(col);
        const type = cell.attrs.t ?? 'n';
        let value = '';
        if (children(cell, 'f').length) {
          formulas++;
          blocked = true;
          continue;
        }
        if (type === 'inlineStr' && cell.children.length === 1) {
          const inline = one(cell, 'is');
          if (inline.children.length === 1) value = leaf(one(inline, 't'));
          else blocked = true;
        } else if (type === 's' && cell.children.length === 1) {
          const index = leaf(one(cell, 'v'));
          ensure(/^\d+$/.test(index) && Number(index) < strings.length, 'Shared string index');
          value = strings[Number(index)];
        } else if (
          type === 'n' &&
          cell.children.length === 1 &&
          generalStyle &&
          (!cell.attrs.s || cell.attrs.s === '0')
        )
          value = leaf(one(cell, 'v'));
        else if (cell.children.length || !['n', 'inlineStr'].includes(type)) blocked = true;
        if (value.length > 4000 || /[\u0000-\u001f]/.test(value)) blocked = true;
        values[col - 1] = value;
      }
      if (blocked) {
        unsupported++;
        rows.push({ values: ['[held workbook row]'], location: () => '' });
        continue;
      }
      const column = (i: number) => {
        let x = i + 1,
          s = '';
        while (x) {
          x--;
          s = String.fromCharCode(65 + (x % 26)) + s;
          x = Math.floor(x / 26);
        }
        return s;
      };
      rows.push({
        values: Array.from(values, (v) => v ?? ''),
        location: (cols) =>
          `Worksheet ${JSON.stringify(name)} (${r.target}), cells ${cols.map((c) => column(c) + rn).join(', ')}`,
      });
    }
    // Prevent carrying a header from one worksheet into another.
    rows.push({ values: ['[worksheet boundary]'], location: () => '' });
  }
  ensure(
    [...parts.keys()].filter((x) => /^xl\/worksheets\//.test(x)).every((x) => seen.has(x)),
    'Unmapped worksheet',
  );
  if (formulas) issues.push(`${formulas} formula cells held; cached values were not used.`);
  if (unsupported)
    issues.push(
      `${unsupported} rows held for formula, hidden row, unsupported value or formatting.`,
    );
  // Evaluate each sheet independently, then require one unique header across the workbook.
  const groups: (typeof rows)[] = [];
  let group: typeof rows = [];
  for (const row of rows) {
    if (row.values[0] === '[worksheet boundary]' && row.location([]) === '') {
      groups.push(group);
      group = [];
    } else group.push(row);
  }
  const results = groups.map((g) => extractSupplierRows(g, sourceHash, true));
  const supported = results.filter((x) => x.headerCount > 0);
  const unique = supported.length === 1 && supported[0].headerCount === 1;
  const result = unique
    ? supported[0].evidence
    : {
        sourceHash,
        recordsRead: 0,
        candidates: [],
        issues: ['No unique explicit supplier table across worksheets.'],
        incomplete: true,
      };
  const other = groups
    .filter((_, i) => results[i] !== supported[0])
    .some((g) => g.some((r) => r.values.some((v) => v.trim())));
  if (other) issues.push('Other non-empty worksheets require review; no prices inferred.');
  const { packOnlyHold, ...base } = result;
  return {
    ...base,
    ...(packOnlyHold && !issues.length ? { packOnlyHold } : {}),
    recordsRead: groups.reduce((n, g) => n + g.length, 0),
    issues: [...result.issues, ...issues],
    incomplete: result.incomplete || issues.length > 0,
    coverage: {
      format: 'xlsx',
      worksheets: sheets.length,
      cellsRead: cells,
      formulaCells: formulas,
      heldRows: unsupported,
    },
  };
}
