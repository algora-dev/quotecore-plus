// Test only: extract the exact native server functions with the TypeScript AST.
// Supabase is a mocked port, not the actual runtime or a schema/typecheck.
const fs=require('node:fs'),ts=require('typescript'),path=require('node:path');
const src='app/(auth)/[workspaceSlug]/quotes/actions.ts';
const file=ts.createSourceFile(src,fs.readFileSync(src,'utf8'),ts.ScriptTarget.Latest,true);
const names=['recalcAllQuoteComponents','recalcComponentFromEntries'];
const functions=names.map(name=>{const n=file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);if(!n)throw Error('Missing native function '+name);return n.getText(file);});
const output=`// GENERATED TEST HARNESS ONLY. Do not deploy.\nimport { sumDecimalQuantities } from '../../app/lib/pricing/decimal-quantity';\nimport { calculateRequiredAreaUnits } from '../../app/lib/pricing/quantityCalculations';\ntype FixtureResult = { data: any; error: Error | null };\ntype FixtureQuery = Promise<FixtureResult> & { single(): Promise<FixtureResult>; maybeSingle(): Promise<FixtureResult>; select(columns: string): FixtureQuery };\ntype FixtureClient = { from(table: string): { select(columns: 'id'): { eq(column: string, value: string): Promise<{ data: Array<{id: string}> | null; error: Error | null }> }; select(columns: string): { eq(column: string, value: string): FixtureQuery }; update(row: unknown): { eq(column: string, value: string): FixtureQuery } } };\nlet client: FixtureClient;\nexport function setManualClient(value: unknown) { client=value as FixtureClient; }\nasync function createSupabaseServerClient(): Promise<FixtureClient> { return client; }\n${functions[0]}\nexport ${functions[1]}\n`;
fs.writeFileSync(path.join('tests','convergence','r65a-manual-harness.generated.ts'),output);
