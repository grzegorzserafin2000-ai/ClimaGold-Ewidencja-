-- Read-only delta generation. Only the authenticated Edge Function may call this.
CREATE OR REPLACE FUNCTION public.climagold_delta_payload(p_state jsonb, p_known jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
WITH entries AS (
 SELECT value, ordinality, value->>'id' AS id
 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_state->'entries')='array' THEN p_state->'entries' ELSE '[]'::jsonb END) WITH ORDINALITY
), valid AS (
 SELECT jsonb_typeof(p_state->'entries')='array' AND count(*)=count(id) AND count(*)=count(DISTINCT id) AS ok FROM entries
), items AS (
 SELECT 'p:'||key AS key,value FROM jsonb_each(p_state)
 WHERE key<>'entries' OR NOT COALESCE((SELECT ok FROM valid),false)
 UNION ALL SELECT 'e:'||id,value FROM entries WHERE (SELECT ok FROM valid)
 UNION ALL SELECT 'o',COALESCE(jsonb_agg('e:'||id ORDER BY ordinality),'[]'::jsonb) FROM entries HAVING (SELECT ok FROM valid)
), hashed AS (
 SELECT key,value,md5(value::text) AS hash FROM items
), known AS (
 SELECT key,value FROM jsonb_each(CASE WHEN jsonb_typeof(p_known)='object' THEN p_known ELSE '{}'::jsonb END)
)
SELECT jsonb_build_object('protocol',1,
 'changes',COALESCE((SELECT jsonb_object_agg(h.key,jsonb_build_object('hash',h.hash,'value',h.value)) FROM hashed h LEFT JOIN known k ON k.key=h.key WHERE k.value IS DISTINCT FROM to_jsonb(h.hash)),'{}'::jsonb),
 'removed',COALESCE((SELECT jsonb_agg(k.key) FROM known k WHERE NOT EXISTS(SELECT 1 FROM hashed h WHERE h.key=k.key)),'[]'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.climagold_sync_payload(p_hall text, p_role text, p_known jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT public.climagold_delta_payload(
   (CASE WHEN p_role IN ('admin','supervisor') THEN s.data ELSE s.data - 'deleted_entries' END - '_entry_undo' - 'users' - '_online')
   || jsonb_build_object('users',CASE WHEN p_role='admin' THEN
     COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'username',u.username,'role',u.role,'active',u.active,'is_main',u.is_main) ORDER BY u.id) FROM public.climagold_app_users u WHERE u.hall=p_hall),'[]'::jsonb)
     ELSE '[]'::jsonb END,
     '_online',jsonb_build_object('version',s.version,'updated_at',s.updated_at)),p_known)
 FROM public.climagold_hall_state s WHERE s.hall=p_hall;
$$;
REVOKE ALL ON FUNCTION public.climagold_delta_payload(jsonb,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.climagold_sync_payload(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.climagold_delta_payload(jsonb,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.climagold_sync_payload(text,text,jsonb) TO service_role;
