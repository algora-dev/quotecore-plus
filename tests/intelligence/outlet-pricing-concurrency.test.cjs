// From the repo root, point QC_POSTGRES_BIN at a PostgreSQL 16 bin directory
// and put pg (node-postgres) on NODE_PATH. Run with node --test on this file.
// Always initializes a private loopback cluster. No database URL or live credentials.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { createServer } = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const bin = process.env.QC_POSTGRES_BIN;
const host = '127.0.0.1';
async function disposableCluster(run) {
  const { Client } = require('pg');
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, host, resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));

  const dir = mkdtempSync(join(tmpdir(), 'qc-outlets-'));
  const data = join(dir, 'data'), pwfile = join(dir, 'pwfile');
  const password = randomBytes(24).toString('hex'), user = 'qc_fixture';
  const exec = (name, args) => execFileSync(join(bin, name), args, { windowsHide: true, stdio: 'inherit', timeout: 60_000 });
  const clients = [1, 2].map(() => new Client({ host, port, user, password, database: 'postgres', ssl: false }));
  let started = false;
  try {
    writeFileSync(pwfile, password, { mode: 0o600 });
    exec('initdb', ['-D', data, '-U', user, '-A', 'scram-sha-256', '--pwfile', pwfile, '--no-sync', '--locale=C', '-E', 'UTF8']);
    exec('pg_ctl', ['-D', data, '-l', join(dir, 'pg.log'), '-o', `-h ${host} -p ${port} -F`, '-w', 'start']);
    started = true;
    await Promise.all(clients.map(client => client.connect()));
    await run(...clients);
  } finally {
    await Promise.allSettled(clients.map(client => client.end()));
    if (started) exec('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
}

const [company, owner, collection, quote, job, session, page, area, source, entry, whole, other, corner] =
  Array.from({ length: 13 }, (_, i) => `12340000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);

async function install(db) {
  for (const file of [
    'tests/intelligence/reviewed-roof-handoff-db/bootstrap.sql',
    'tests/intelligence/source-measurement-handoff-db/extend-synthetic-schema.sql',
    join(__dirname, 'outlet-pricing-concurrency.sql'),
    'supabase/migrations/20260708160000_rpc_v8_entry_inputs.sql',
    'supabase/migrations/20261215120000_intelligence_unassigned_measurements.sql',
    'supabase/migrations/20261216185000_intelligence_takeoff_canvas.sql',
    'supabase/migrations/20261219130000_intelligence_takeoff_components.sql',
    'scripts/intelligence-pilot/attach-intelligence-measurement-excluded-scope.proposed.sql',
    'scripts/intelligence-pilot/outlet-pricing-mutual-exclusion.proposed.sql',
  ]) await db.query(readFileSync(file, 'utf8'));

  await db.query(`
    INSERT INTO companies VALUES ('${company}','NZD');
    INSERT INTO auth.users VALUES ('${owner}');
    INSERT INTO users VALUES ('${owner}','${company}','owner');
    INSERT INTO assistant_section_permissions VALUES ('${company}',3,'{"draft_quotes":"edit","components":"edit"}');
    INSERT INTO component_collections VALUES ('${collection}','${company}','Main','NZD',true);
    INSERT INTO quotes VALUES ('${quote}','${company}','${owner}','draft','manual','metric','roofing','NZD','${collection}');
    INSERT INTO intelligence_owner_jobs VALUES ('${job}','${company}','${owner}',4,'{}');
    INSERT INTO intelligence_native_workspaces VALUES ('${company}','${job}','${owner}','${quote}',4,'{}');
    INSERT INTO intelligence_unassigned_measurements VALUES (
      '${source}','${company}','${job}','${quote}',4,repeat('a',64),
      '{"origin":"intelligence-draft-v1","version":1,"evidence":{"jobId":"${job}","unit":"each",
        "scope":"applicable","requirement":"downpipe:outlets","reviewStatus":"confirmed"}}');
    INSERT INTO takeoff_sessions VALUES ('${session}','${quote}',1);
    INSERT INTO takeoff_pages(id,quote_id,session_id,intelligence_import)
      VALUES ('${page}','${quote}','${session}','{"roofAreaId":"${area}","componentHandoff":1}');
    INSERT INTO quote_roof_areas(id,quote_id,label) VALUES ('${area}','${quote}','Roof plan');
    INSERT INTO component_library(id,company_id,collection_id,is_active,pricing_setup_practice,is_system,
      name,component_type,measurement_type,default_material_rate,default_labour_rate,default_waste_type)
    SELECT id::uuid,'${company}','${collection}',true,false,false,name,'main','count',10,2,'none'
    FROM (VALUES ('${whole}','Outlet A'),('${other}','Outlet B'),('${corner}','Corner')) p(id,name);
  `);
  const { rows: [library] } = await db.query('SELECT * FROM component_library WHERE id=$1', [whole]);
  return {
    company_id: company, user_id: owner, job_id: job, job_revision: 4, quote_id: quote, permission_revision: 3,
    measurement_id: source, source_geometry_id: 'a'.repeat(64), value: 4, version: 1, currency: 'NZD',
    review_status: 'confirmed', confirmed: true, library,
    native: {
      id: source, library_id: whole, measurement_type: 'count', input_mode: 'final', pitch_type: 'none',
      material_rate: 10, labour_rate: 2, waste_type: 'none', waste_percent: 0, waste_fixed: 0,
      final_quantity: 4, priced_quantity: 4, material_cost: 40, labour_cost: 8, calc_audit: {},
      entry: { id: entry, raw_value: 4, value_after_waste: 4 },
    },
  };
}

function takeoff(product, { version = 2, moved = false, withCorner = false, legacy = false } = {}) {
  const mark = (i, id, kind) => ({
    company_id: company, page_id: page, quote_roof_area_id: area, component_library_id: id,
    measurement_type: 'point', measurement_unit: 'each', measurement_value: 1, is_visible: true,
    canvas_points: [{ x: i, y: moved ? 8 : 3 }],
    entry_inputs: {
      origin: 'intelligence-canvas-v1', source_geometry_id: String(i).repeat(64),
      intelligence_kind: kind, intelligence_label: `Downpipe outlet ${i}`,
    },
  });
  const kind = legacy ? undefined : 'downpipe-outlet';
  const measurements = [mark(1, product, kind), mark(2, product, kind)];
  // A reclassified marker can retain the old label. Its explicit kind takes precedence.
  if (withCorner) measurements.push(mark(3, corner, 'external-corner'));
  const components = [product, withCorner && corner].filter(Boolean).map(id => {
    const entries = measurements.filter(m => m.component_library_id === id)
      .map(m => ({ raw_value: 1, value_after_waste: 1, entry_inputs: m.entry_inputs }));
    return {
      component_library_id: id, quote_roof_area_id: area, name: id === corner ? 'Corner' : 'Outlet',
      measurement_type: 'count', final_quantity: entries.length, material_rate: 10, labour_rate: 2,
      material_cost: 10 * entries.length, labour_cost: 2 * entries.length, entries,
    };
  });
  return { current_page_id: page, target_roof_area_id: area, session_version: version, measurements, components };
}

async function submit(db, method, payload, beforeRpc) {
  await db.query('BEGIN');
  try {
    if (method === 'attach') {
      await db.query("SET LOCAL ROLE service_role; SET LOCAL request.jwt.claim.role='service_role'");
    } else {
      await db.query(`SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.role='authenticated';
        SET LOCAL request.jwt.claim.sub='${owner}'`);
    }
    if (beforeRpc) await beforeRpc();
    if (method === 'attach') {
      await db.query('SELECT public.qc_attach_intelligence_measurement($1)', [payload]);
    } else {
      await db.query('SELECT public.qc_save_intelligence_takeoff($1,$2)', [quote, payload]);
    }
    return (await db.query('COMMIT')).command;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function reset(db) {
  await db.query(`
    TRUNCATE quote_takeoff_measurements, quote_component_entries, quote_components;
    UPDATE takeoff_sessions SET version=1;
    UPDATE intelligence_unassigned_measurements
      SET entry_inputs=jsonb_set(entry_inputs-'attachment','{version}','1');
  `);
  await submit(db, 'takeoff', takeoff(null, { version: 1 }));
}

async function state(db) {
  const { rows: [snapshot] } = await db.query(`
    SELECT count(*)::int AS lines, coalesce(sum(final_quantity),0)::int AS qty,
      (SELECT entry_inputs ? 'attachment' FROM intelligence_unassigned_measurements) AS receipt,
      (SELECT version FROM takeoff_sessions) AS version,
      (SELECT count(*)::int FROM quote_takeoff_measurements
        WHERE component_library_id IS NOT NULL AND component_library_id <> '${corner}') AS assigned
    FROM quote_components WHERE component_library_id <> '${corner}'
  `);
  return snapshot;
}

async function race(first, second, winner, requests) {
  const loser = winner === 'attach' ? 'takeoff' : 'attach';
  // Both clients see the exact same clean state before either acquires a lock.
  for (const db of [first, second]) {
    assert.deepEqual(await state(db), { lines: 0, qty: 0, receipt: false, version: 2, assigned: 0 });
  }
  let pending;
  const committed = await submit(first, winner, requests[winner], async () => {
    // Reserve the same transaction lock the chosen winner will re-enter. The
    // other backend must already be inside its RPC before the winner writes.
    await first.query("SELECT pg_advisory_xact_lock(('x'||substr($1::text,1,8))::bit(32)::bigint)", [quote]);
    pending = submit(second, loser, requests[loser]).catch(error => error);
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const { rowCount } = await first.query(`
        SELECT FROM pg_locks WHERE pid=$1 AND locktype='advisory' AND NOT granted
          AND pg_backend_pid()=ANY(pg_blocking_pids(pid))
      `, [second.processID]);
      if (rowCount) return;
      await delay(10);
    }
    assert.fail(`${loser} did not wait for the quote lock`);
  });
  assert.equal(committed, 'COMMIT');
  const rejected = await pending;
  assert.equal(rejected.code, '40001', `${loser}: ${rejected}`);
  assert.equal(rejected.message, loser === 'takeoff' ? 'takeoff_outlet_count_conflict' : 'attach_outlet_takeoff_conflict');
  assert.deepEqual(await state(first), winner === 'attach'
    ? { lines: 1, qty: 4, receipt: true, version: 2, assigned: 0 }
    : { lines: 1, qty: 2, receipt: false, version: 3, assigned: 2 });
}

test('Intelligence outlet pricing on two PostgreSQL sessions', { skip: !bin && 'Set QC_POSTGRES_BIN' }, async t => {
  await disposableCluster(async (a, b) => {
    t.diagnostic((await a.query('SELECT version()')).rows[0].version);
    assert.notEqual(a.processID, b.processID);
    const attach = await install(a);
    for (const product of [other, whole]) {
      for (const winner of ['attach', 'takeoff']) {
        await t.test(`${product === whole ? 'same' : 'different'} product, ${winner} first`, async () => {
          await reset(a);
          await race(a, b, winner, { attach, takeoff: takeoff(product) });
        });
      }
    }

    await t.test('move unassigned outlets, retain a different assignment, delete the count, then price the points', async () => {
      await reset(a);
      await submit(a, 'attach', attach);
      await submit(b, 'takeoff', takeoff(null, { withCorner: true }));
      const cornerId = async () => (await a.query('SELECT id FROM quote_components WHERE component_library_id=$1', [corner])).rows[0].id;
      const original = await cornerId();
      await submit(b, 'takeoff', takeoff(null, { withCorner: true, moved: true, version: 3 }));
      assert.deepEqual(await state(a), { lines: 1, qty: 4, receipt: true, version: 4, assigned: 0 });
      assert.equal((await a.query(`SELECT FROM quote_takeoff_measurements
        WHERE component_library_id IS NULL AND canvas_points #>> '{0,y}'='8'`)).rowCount, 2);
      assert.equal(await cornerId(), original);
      await a.query('DELETE FROM quote_component_entries WHERE quote_component_id=$1', [source]);
      await a.query('DELETE FROM quote_components WHERE id=$1', [source]);
      await submit(b, 'takeoff', takeoff(whole, { withCorner: true, moved: true, version: 4 }));
      assert.deepEqual(await state(a), { lines: 1, qty: 2, receipt: true, version: 5, assigned: 2 });
      assert.equal(await cornerId(), original);
    });

    await t.test('both guards recognize legacy markers without a kind', async () => {
      const legacy = takeoff(other, { legacy: true });
      await reset(a);
      await submit(a, 'attach', attach);
      await assert.rejects(submit(b, 'takeoff', legacy), { code: '40001', message: 'takeoff_outlet_count_conflict' });
      await reset(a);
      await submit(b, 'takeoff', legacy);
      await assert.rejects(submit(a, 'attach', attach), { code: '40001', message: 'attach_outlet_takeoff_conflict' });
    });

    await t.test('keep the installed RPC boundaries and excluded-scope guard', async () => {
      const { rows } = await a.query(`
        SELECT proname, prosecdef, 'search_path=""'=ANY(proconfig) AS empty_path,
          has_function_privilege('anon',oid,'EXECUTE') AS anon,
          has_function_privilege('authenticated',oid,'EXECUTE') AS signed_in,
          has_function_privilege('service_role',oid,'EXECUTE') AS service
        FROM pg_proc WHERE oid IN ('public.qc_attach_intelligence_measurement(jsonb)'::regprocedure,
          'public.qc_save_intelligence_takeoff(uuid,jsonb)'::regprocedure) ORDER BY proname
      `);
      assert.deepEqual(rows, [
        { proname: 'qc_attach_intelligence_measurement', prosecdef: true, empty_path: true, anon: false, signed_in: false, service: true },
        { proname: 'qc_save_intelligence_takeoff', prosecdef: true, empty_path: true, anon: false, signed_in: true, service: false },
      ]);
      await reset(a);
      await a.query(`UPDATE intelligence_unassigned_measurements
        SET entry_inputs=jsonb_set(entry_inputs,'{evidence,scope}','"excluded"')`);
      await assert.rejects(submit(a, 'attach', attach), { code: '22023', message: 'attach_review_required' });
    });
  });
});
