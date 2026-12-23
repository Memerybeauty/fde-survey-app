import { zipSync, strToU8 } from 'fflate';

const plain = (v) => (Array.isArray(v) ? v.join('、') : String(v ?? ''));
const xml = (v) =>
  plain(v)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .slice(0, 32767)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
const col = j => {
  let name = '';
  for (let n = j + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
};
export function csv(rows) {
  return (
    '\ufeff' +
    rows
      .map((row) =>
        row
          .map((v) => {
            const s = plain(v).replaceAll('"', '""');
            return '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s + '"';
          })
          .join(',')
      )
      .join('\r\n')
  );
}
export function workbook(tabs) {
  const files = {},
    ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const put = (path, s) => {
    files[path] = strToU8('<?xml version="1.0" encoding="UTF-8"?>' + s);
  };
  const links = (items) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    items
      .map(([type, path], i) => `<Relationship Id="rId${i + 1}" Type="${rel}/${type}" Target="${path}"/>`)
      .join('') +
    '</Relationships>';
  const names = Object.keys(tabs);
  put('_rels/.rels', links([['officeDocument', 'xl/workbook.xml']]));
  put(
    'xl/_rels/workbook.xml.rels',
    links([...names.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']])
  );
  const parts = [
    ['workbook', 'sheet.main'],
    ['styles', 'styles'],
    ...names.map((_, i) => ['worksheets/sheet' + (i + 1), 'worksheet'])
  ];
  put(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      parts
        .map(
          ([file, t]) =>
            `<Override PartName="/xl/${file}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${t}+xml"/>`
        )
        .join('') +
      '</Types>'
  );
  put(
    'xl/workbook.xml',
    `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>` +
      names.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets></workbook>'
  );
  put(
    'xl/styles.xml',
    `<styleSheet xmlns="${ns}"><fonts count="2"><font><sz val="11"/></font><font><b/><color rgb="FFFFFFFF"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF12665F"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  );
  names.forEach((name, i) => {
    const rows = tabs[name];
    const cols = rows[0]
      .map(
        (_, j) =>
          `<col min="${j + 1}" max="${j + 1}" width="${Math.min(
            56,
            rows.reduce((m, r) => Math.max(m, plain(r[j]).length * 1.6 + 4), 16)
          )}" customWidth="1"/>`
      )
      .join('');
    const data = rows
      .map(
        (row, k) =>
          `<row r="${k + 1}" ht="${k ? 20 : 28}" customHeight="1">` +
          row
            .map((v, j) => {
              const ref = col(j) + (k + 1);
              return Number.isFinite(v)
                ? `<c r="${ref}"><v>${v}</v></c>`
                : `<c r="${ref}" s="${k ? 0 : 1}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
            })
            .join('') +
          '</row>'
      )
      .join('');
    put(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${data}</sheetData><autoFilter ref="A1:${col(rows[0].length - 1)}${rows.length}"/></worksheet>`
    );
  });
  return zipSync(files, { level: 4 });
}
