-- Explicit isolated environment approval required. Do not apply to production.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('intelligence-geometry-private','intelligence-geometry-private',false,20971520,array['application/octet-stream']);
create policy intelligence_geometry_private_denied on storage.objects as restrictive for all to anon,authenticated
 using (bucket_id <> 'intelligence-geometry-private') with check (bucket_id <> 'intelligence-geometry-private');
commit;
