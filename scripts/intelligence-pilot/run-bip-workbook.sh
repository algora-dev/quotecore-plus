#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$PWD/node_modules/@types}"
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work" tests/convergence/r65b394b-workbook.test.ts
node --test "$work/tests/convergence/r65b394b-workbook.test.js"

if python3 -c 'import openpyxl' 2>/dev/null; then
  python3 scripts/intelligence-pilot/generate-supplier-workbook-fixture.py "$work/independent.xlsx"
  python3 scripts/intelligence-pilot/generate-supplier-workbook-fixture.py "$work/independent-pack.xlsx" NZD --pack
  python3 scripts/intelligence-pilot/generate-supplier-workbook-fixture.py "$work/independent-pack-purchase.xlsx" NZD --pack-purchase
  node - "$work" <<'JS'
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');const p=process.argv[2];const {extractSupplierWorkbook}=require(p+'/app/lib/intelligence/owner-pilot/bip-workbook.js');const b=fs.readFileSync(p+'/independent.xlsx'),e=extractSupplierWorkbook(b,crypto.createHash('sha256').update(b).digest('hex'));assert.equal(e.incomplete,false);assert.equal(e.candidates[0].rate,'3.0000');assert.match(e.candidates[0].location,/B27, D27, E27, G27, I27, J27, K27, M27/);console.log('Independent openpyxl-generated XLSX: exact sparse cell references, original decimal text and complete coverage passed.');const pb=fs.readFileSync(p+'/independent-pack.xlsx'),pe=extractSupplierWorkbook(pb,crypto.createHash('sha256').update(pb).digest('hex'));assert.equal(pe.incomplete,true);assert.equal(pe.packOnlyHold,true);assert.deepEqual(pe.candidates[0].pack,{quantity:'10.5000',unit:'m2'});assert.match(pe.candidates[0].location,/P27, S27$/);console.log('Independent openpyxl pack XLSX: literal metadata and exact sparse references retained; native rate remains held.');const wb=fs.readFileSync(p+'/independent-pack-purchase.xlsx'),we=extractSupplierWorkbook(wb,crypto.createHash('sha256').update(wb).digest('hex'));assert.equal(we.packOnlyHold,true);assert.equal(we.candidates[0].unit,'roll');assert.equal(we.candidates[0].rate,'75.2500');assert.deepEqual(we.candidates[0].pack,{quantity:'12.5000',unit:'m2'});console.log('Independent openpyxl literal per-roll price and metric capacity verified.');
JS
else
  echo 'Independent workbook fixture skipped: optional openpyxl not installed.'
fi
