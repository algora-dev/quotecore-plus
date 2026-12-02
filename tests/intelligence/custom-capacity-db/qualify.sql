\set ON_ERROR_STOP on
DO $$
DECLARE l uuid:='00000000-0000-4000-8000-000000000001'; c uuid:='00000000-0000-4000-8000-000000000002'; u uuid:='00000000-0000-4000-8000-000000000003'; m uuid:='00000000-0000-4000-8000-000000000004'; x jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM subscription_plans WHERE component_limit IS NOT NULL) THEN RAISE EXCEPTION 'legacy limit retained'; END IF;
 BEGIN UPDATE subscription_plans SET component_limit=1 WHERE id=1; RAISE EXCEPTION 'legacy limit accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO component_library VALUES(1,l,true,false),(2,l,false,true),(3,l,true,false);
 IF custom_component_capacity(l) <> '{"used":3,"limit":null}'::jsonb THEN RAISE EXCEPTION 'legacy capped'; END IF;
 PERFORM require_component_slot(l);
 BEGIN PERFORM require_component_slot('00000000-0000-4000-8000-000000000006'); RAISE EXCEPTION 'inactive allowed' USING ERRCODE='XX000'; EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL; END;
 INSERT INTO component_library VALUES(4,c,false,false),(5,c,true,true),(6,c,true,false);
 IF custom_component_capacity(c) <> '{"used":3,"limit":3}'::jsonb THEN RAISE EXCEPTION 'wrong count'; END IF;
 BEGIN INSERT INTO component_library VALUES(7,c,true,false); RAISE EXCEPTION 'over cap accepted'; EXCEPTION WHEN SQLSTATE 'P0010' THEN NULL; END;
 INSERT INTO component_library VALUES(6,c,true,false) ON CONFLICT DO NOTHING;
 INSERT INTO component_library VALUES(6,c,false,false) ON CONFLICT(id) DO UPDATE SET is_active=excluded.is_active;
 UPDATE component_library SET is_active=true WHERE id=6;
 BEGIN UPDATE component_library SET company_id=c WHERE id=1; RAISE EXCEPTION 'move accepted'; EXCEPTION WHEN SQLSTATE 'P0010' THEN NULL; END;
 DELETE FROM component_library WHERE id=6;
 BEGIN INSERT INTO component_library VALUES(7,c,true,false),(8,c,true,false); RAISE EXCEPTION 'batch accepted'; EXCEPTION WHEN SQLSTATE 'P0010' THEN NULL; END;
 IF company_component_count(c)<>2 THEN RAISE EXCEPTION 'partial batch committed'; END IF;
 INSERT INTO component_library VALUES(7,c,true,false);
 UPDATE company_custom_billing SET purchased_entitlements='{"componentLimit":1}' WHERE company_id=c;
 IF (SELECT deactivated_count FROM reconcile_company_component_limit(c))<>0 OR NOT (SELECT is_active FROM component_library WHERE id=7) THEN RAISE EXCEPTION 'deactivated'; END IF;
 UPDATE component_library SET is_active=false WHERE id=7;
 INSERT INTO component_library VALUES(9,u,true,false),(10,u,true,false);
 IF custom_component_capacity(u) <> '{"used":2,"limit":null}'::jsonb THEN RAISE EXCEPTION 'uncapped grant rejected'; END IF;
 BEGIN INSERT INTO component_library VALUES(11,m,true,false); RAISE EXCEPTION 'missing registry accepted'; EXCEPTION WHEN SQLSTATE 'QCC01' THEN NULL; END;
 FOR x IN SELECT value FROM jsonb_array_elements('[null,"2",0,-1,1.1,2147483648,true,{},[]]'::jsonb) LOOP
  UPDATE company_custom_billing SET purchased_entitlements=jsonb_build_object('componentLimit',x) WHERE company_id=c;
  BEGIN PERFORM custom_component_capacity(c); RAISE EXCEPTION 'malformed cap accepted: %',x; EXCEPTION WHEN SQLSTATE 'QCC01' THEN NULL; END;
 END LOOP;
 UPDATE company_custom_billing SET purchased_entitlements='{"componentLimit":3}' WHERE company_id=c;
 IF has_function_privilege('authenticated','public.custom_component_capacity(uuid)','EXECUTE') OR NOT has_function_privilege('service_role','public.custom_component_capacity(uuid)','EXECUTE') THEN RAISE EXCEPTION 'wrong grants'; END IF;
END $$;
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN INSERT INTO component_library VALUES(12,'00000000-0000-4000-8000-000000000002',true,false); RAISE EXCEPTION 'direct cap bypass'; EXCEPTION WHEN SQLSTATE 'P0010' THEN NULL; END;
END $$;
RESET ROLE;
BEGIN ISOLATION LEVEL REPEATABLE READ;
DO $$ BEGIN
 BEGIN INSERT INTO component_library VALUES(13,'00000000-0000-4000-8000-000000000003',true,false); RAISE EXCEPTION 'stale isolation accepted'; EXCEPTION WHEN SQLSTATE 'QCC01' THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'single-transaction fixture checks passed';
