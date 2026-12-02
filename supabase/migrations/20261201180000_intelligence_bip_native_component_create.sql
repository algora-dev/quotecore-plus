-- Owner-authorized additive isolated development. Requires stage, approval and custom-cap migrations.
-- No migration-time component writes. No customer production activation; new flag defaults false.
BEGIN;
CREATE TABLE public.intelligence_bip_native_component_commits (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 user_id uuid NOT NULL, profile_id uuid NOT NULL, profile_revision integer NOT NULL CHECK(profile_revision>1),
 stage_fingerprint text NOT NULL CHECK(stage_fingerprint ~ '^[a-f0-9]{64}$'),
 source_hash text NOT NULL CHECK(source_hash ~ '^[a-f0-9]{64}$'),
 source_job_id uuid NOT NULL, source_document_id uuid NOT NULL,
 candidate_index integer NOT NULL CHECK(candidate_index>=0), draft_id uuid NOT NULL,
 review_digest text NOT NULL CHECK(review_digest ~ '^[a-f0-9]{64}$'),
 projection_digest text NOT NULL CHECK(projection_digest ~ '^[a-f0-9]{64}$'),
 fields_digest text NOT NULL CHECK(fields_digest ~ '^[a-f0-9]{64}$'),
 component_id uuid NOT NULL UNIQUE, destination_id uuid NOT NULL,
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'), committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(company_id,source_hash,candidate_index), UNIQUE(company_id,user_id,stage_fingerprint)
);
-- Deliberately no FK to the temporary BIP candidate, source or component. A withdrawal,
-- revision change or manual component deletion must NOT allow replay or delete commercial history.
ALTER TABLE public.intelligence_bip_native_component_commits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.intelligence_bip_native_component_commits FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.intelligence_bip_native_component_commits TO service_role;

CREATE FUNCTION public.create_bip_native_component(p_request jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='3s' AS $$
DECLARE
 s jsonb:=p_request->'stage'; a jsonb:=p_request->'approval'; r jsonb:=p_request->'receipt';
 i jsonb:=s->'intent'; d jsonb:=a->'payload'->'draft';
 c uuid:=(s->'session'->>'company_id')::uuid; u uuid:=(s->'session'->>'user_id')::uuid;
 dest uuid:=(a->'payload'->'destination'->>'id')::uuid; cid uuid; h text;
 pc text:=p_request->>'projectionCanonical'; fc text:=p_request->>'fieldsCanonical';
 fields jsonb; expected jsonb; actual jsonb; identity_snapshot jsonb; cap jsonb;
 prior public.intelligence_bip_native_component_commits; row_to_insert public.component_library;
BEGIN
 IF current_setting('transaction_isolation') <> 'read committed' OR p_request->'commercialApproved' IS DISTINCT FROM 'true'::jsonb OR c IS NULL OR u IS NULL OR dest IS NULL THEN
  RAISE EXCEPTION 'Explicit isolated component creation approval required';
 END IF;
 -- Serialize against ALL ordinary component writers while checking the identity snapshot.
 -- This deliberately conservative TABLE lock is isolated-pilot-only, with bounded lock wait.
 -- No ordinary mutation path is given a bypass. Qualify contention before any wider rollout.
 LOCK TABLE public.component_library IN SHARE ROW EXCLUSIVE MODE;
 PERFORM 1 FROM public.users WHERE id=u AND company_id=c AND role::text IN ('owner','admin') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Native creation membership unavailable'; END IF;
 cap:=public.lock_custom_component_capacity(c);
 IF public.company_effective_plan_active(c) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Native creation subscription unavailable'; END IF;
 -- Bound this first write pilot to legacy-active or a currently valid isolated admin grant.
 -- Do not infer paid/renewal-grace custom access or duplicate the metered Stripe resolver.
 IF EXISTS(SELECT 1 FROM public.companies WHERE id=c AND billing_model='custom_setup') AND NOT EXISTS(
  SELECT 1 FROM public.company_custom_billing b JOIN public.companies co ON co.id=b.company_id
  WHERE b.company_id=c AND b.stripe_customer_id='admin-granted' AND b.provider_status IN ('active','trialing','past_due','unpaid','disputed')
    AND co.subscription_status IN ('active','trialing','past_due','disputed') AND co.admin_paused IS DISTINCT FROM true
    AND b.period_start<=clock_timestamp() AND clock_timestamp()<b.period_end
 ) THEN RAISE EXCEPTION 'Native creation requires current isolated admin grant; metered custom activation held'; END IF;
 h:=encode(sha256(convert_to(format('{"candidateIndex":%s,"company":"%s","namespace":"qc.bip.native-component-create.v1","sourceHash":"%s"}',(i->>'candidateIndex')::integer,c,i->>'sourceHash'),'UTF8')),'hex');
 cid:=format('%s-%s-8%s-b%s-%s',substr(h,1,8),substr(h,9,4),substr(h,14,3),substr(h,18,3),substr(h,21,12))::uuid;
 IF pc IS NULL OR fc IS NULL OR octet_length(pc)>1000000 OR octet_length(fc)>1000000 THEN RAISE EXCEPTION 'Native creation projection unavailable'; END IF;
 fields:=fc::jsonb;
 IF r IS DISTINCT FROM jsonb_build_object('company_id',c,'user_id',u,'profile_id',s->>'profileId','profile_revision',(s->>'profileRevision')::integer,
 'stage_fingerprint',i->>'fingerprint','source_hash',i->>'sourceHash','source_job_id',i->>'jobId','source_document_id',i->>'documentId','candidate_index',(i->>'candidateIndex')::integer,
 'draft_id',s->'draft'->>'id','review_digest',a->>'review_digest','projection_digest',encode(sha256(convert_to(pc,'UTF8')),'hex'),
 'fields_digest',encode(sha256(convert_to(fc,'UTF8')),'hex'),'component_id',cid,'destination_id',dest,'currency',s->>'currency') OR
 pc::jsonb IS DISTINCT FROM jsonb_build_object('namespace','qc.bip.native-component-projection.v1','companyId',c,'userId',u,'profileId',s->>'profileId','profileRevision',(s->>'profileRevision')::integer,
 'stageFingerprint',i->>'fingerprint','stageDraftId',s->'draft'->>'id','reviewDigest',a->>'review_digest','currency',s->>'currency','destinationId',dest,'fields',fields)
 THEN RAISE EXCEPTION 'Native creation receipt or projection changed'; END IF;
 -- A committed receipt is terminal. Retry never restores an edited/deleted component.
 SELECT * INTO prior FROM public.intelligence_bip_native_component_commits WHERE company_id=c AND source_hash=i->>'sourceHash' AND candidate_index=(i->>'candidateIndex')::integer;
 IF FOUND THEN
  IF to_jsonb(prior)-'committed_at' IS DISTINCT FROM r THEN RAISE EXCEPTION 'Source already committed; inspect the existing native component'; END IF;
  RETURN;
 END IF;
 -- Require an EXISTING private approval. Calling the earlier validator cannot mint one.
 -- Lock profile in its established order before locking approval/stage rows.
 PERFORM 1 FROM public.intelligence_owner_jobs WHERE id=(s->>'profileId')::uuid AND company_id=c AND user_id=u AND revision=(s->>'profileRevision')::integer FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Native creation profile changed'; END IF;
 PERFORM 1 FROM public.intelligence_bip_native_configuration_approvals x WHERE x.session_id=(s->'session'->>'id')::uuid AND x.company_id=c AND x.user_id=u AND to_jsonb(x)-'approved_at'=a FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Native creation requires exact saved configuration'; END IF;
 PERFORM public.approve_bip_native_configuration(s,a,p_request->>'approvalCanonical');
 -- The original document is re-read by the authenticated server immediately before the RPC.
 -- SQL independently validates the exact current profile, literal source and allowed draft delta
 -- via the stage/approval validators. It also verifies the ordinary native mapped field set.
 IF d->'practicePricing' IS DISTINCT FROM 'false'::jsonb OR d->>'priceBasis' IS DISTINCT FROM 'purchase' OR d->>'pricingStrategy' IS DISTINCT FROM 'per_unit' OR
 coalesce(d->>'measurementType','') NOT IN ('area','lineal','quantity') OR coalesce(d->>'wasteKind','') NOT IN ('none','percent') OR
 coalesce((d->>'materialRate')::numeric,0)<=0 OR (d->>'labourRate') IS NULL OR (d->>'labourRate')::numeric<0 OR coalesce(d->>'sku','')='' THEN RAISE EXCEPTION 'Native creation basis held'; END IF;
 expected:=jsonb_build_object('name',d->>'name','sku',d->>'sku','notes',nullif(d->>'notes',''),'component_type',d->>'componentType','measurement_type',d->>'measurementType',
 'sold_by',case when d->>'measurementType'='area' then d->>'soldBy' else null end,
 'cover_width_mm',case when d->>'measurementType'='area' AND d->>'soldBy'='lineal' then d->'coverWidthMm' else 'null'::jsonb end,
 'quantity_spacing_m',null,'quantity_spacing_allowance_percent',0,'quantity_spacing_round_up',1,
 'units_per_area_enabled',case when d->>'measurementType'='area' then d->'unitsPerAreaEnabled' else 'false'::jsonb end,
 'units_per_area',case when d->>'measurementType'='area' AND d->'unitsPerAreaEnabled'='true'::jsonb then d->'unitsPerArea' else 'null'::jsonb end,
 'default_material_rate',d->'materialRate','default_labour_rate',d->'labourRate','default_waste_type',d->>'wasteKind',
 'default_waste_percent',case when d->>'wasteKind'='percent' then d->'wasteValue' else '0'::jsonb end,'default_waste_fixed',0,'default_pitch_type',d->>'pitchType',
 'pricing_strategy','per_unit','pack_price',null,'pack_size',null,'waste_unit','percent','collection_id',dest,'takeoff_slot',d->'takeoffSlot','eligible_for_orders',false);
 IF fields IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Native component fields differ from approved configuration'; END IF;
 -- The complete authenticated identity snapshot must still match under the table lock.
 -- This also catches JS/SQL normalization differences and hidden RLS rows; the trusted
 -- server has already checked normalized name/SKU collisions against this exact snapshot.
 IF (cap->>'used')::bigint>1000 THEN RAISE EXCEPTION 'Native component identity coverage exceeds pilot bound'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'measurement_type',x.measurement_type,'collection_id',x.collection_id,'sku',x.sku,'is_active',x.is_active) ORDER BY x.id),'[]'::jsonb)
 INTO identity_snapshot FROM public.component_library x WHERE company_id=c;
 IF identity_snapshot IS DISTINCT FROM p_request->'identities' OR jsonb_array_length(identity_snapshot)>1000 OR jsonb_array_length(identity_snapshot) IS DISTINCT FROM (cap->>'used')::integer THEN RAISE EXCEPTION 'Native component identity snapshot changed'; END IF;
 IF EXISTS(SELECT 1 FROM public.component_library x WHERE x.company_id=c AND (
  lower(regexp_replace(btrim(x.name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(fields->>'name'),'[[:space:]]+',' ','g')) OR
  lower(regexp_replace(btrim(x.sku),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(fields->>'sku'),'[[:space:]]+',' ','g'))
 )) THEN RAISE EXCEPTION 'Native component name or SKU already exists'; END IF;
 IF cap->>'limit' IS NOT NULL AND (cap->>'used')::bigint >= (cap->>'limit')::bigint THEN RAISE EXCEPTION 'component_limit_reached' USING ERRCODE='P0010'; END IF;
 -- Populate typed values using existing column definitions; explicitly insert only
 -- the ordinary Pricing Setup projection. Preserve defaults for unrelated fields.
 row_to_insert:=jsonb_populate_record(NULL::public.component_library,fields);
 INSERT INTO public.component_library(id,company_id,name,sku,notes,component_type,measurement_type,sold_by,cover_width_mm,quantity_spacing_m,quantity_spacing_allowance_percent,quantity_spacing_round_up,units_per_area_enabled,units_per_area,default_material_rate,default_labour_rate,default_waste_type,default_waste_percent,default_waste_fixed,default_pitch_type,pricing_strategy,pack_price,pack_size,waste_unit,collection_id,takeoff_slot,eligible_for_orders,is_active,is_system,is_takeoff_default,pricing_setup_practice,pricing_setup_draft_id)
 VALUES(cid,c,row_to_insert.name,row_to_insert.sku,row_to_insert.notes,row_to_insert.component_type,row_to_insert.measurement_type,row_to_insert.sold_by,row_to_insert.cover_width_mm,row_to_insert.quantity_spacing_m,row_to_insert.quantity_spacing_allowance_percent,row_to_insert.quantity_spacing_round_up,row_to_insert.units_per_area_enabled,row_to_insert.units_per_area,row_to_insert.default_material_rate,row_to_insert.default_labour_rate,row_to_insert.default_waste_type,row_to_insert.default_waste_percent,row_to_insert.default_waste_fixed,row_to_insert.default_pitch_type,row_to_insert.pricing_strategy,row_to_insert.pack_price,row_to_insert.pack_size,row_to_insert.waste_unit,dest,row_to_insert.takeoff_slot,false,true,false,false,false,NULL);
 -- Read actual stored values before committing. Numeric truncation, unexpected defaults
 -- or trigger mutations abort both component and receipt, never silently alter rates.
 SELECT to_jsonb(x) INTO actual FROM public.component_library x WHERE id=cid AND company_id=c;
 IF actual IS NULL OR (SELECT jsonb_object_agg(k,actual->k) FROM jsonb_object_keys(fields) k) IS DISTINCT FROM fields OR
 actual->'is_active' IS DISTINCT FROM 'true'::jsonb OR actual->'is_system' IS DISTINCT FROM 'false'::jsonb OR actual->'is_takeoff_default' IS DISTINCT FROM 'false'::jsonb OR actual->'pricing_setup_practice' IS DISTINCT FROM 'false'::jsonb OR actual->'pricing_setup_draft_id' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Native component database readback changed'; END IF;
 INSERT INTO public.intelligence_bip_native_component_commits(company_id,user_id,profile_id,profile_revision,stage_fingerprint,source_hash,source_job_id,source_document_id,candidate_index,draft_id,review_digest,projection_digest,fields_digest,component_id,destination_id,currency)
 SELECT c,u,(r->>'profile_id')::uuid,(r->>'profile_revision')::integer,r->>'stage_fingerprint',r->>'source_hash',(r->>'source_job_id')::uuid,(r->>'source_document_id')::uuid,(r->>'candidate_index')::integer,(r->>'draft_id')::uuid,r->>'review_digest',r->>'projection_digest',r->>'fields_digest',cid,dest,r->>'currency';
END;$$;
REVOKE ALL ON FUNCTION public.create_bip_native_component(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_bip_native_component(jsonb) TO service_role;
COMMIT;
