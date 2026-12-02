-- Run after schema.sql on Supabase: private bucket for student uploads + access policies.
insert into storage.buckets (id, name, public, file_size_limit)
values ('uploads', 'uploads', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "primora upload own folder" on storage.objects;
drop policy if exists "primora read allowed" on storage.objects;
drop policy if exists "primora delete own" on storage.objects;
create policy "primora upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and public.storage_can_write(name));
create policy "primora read allowed" on storage.objects for select to authenticated
  using (bucket_id = 'uploads' and public.storage_can_read(name));
create policy "primora delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and public.storage_can_write(name));

drop policy if exists "primora admin delete" on storage.objects;
create policy "primora admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and public.storage_can_admin_delete(name));
