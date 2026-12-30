-- Выполни целиком в Supabase → SQL Editor.
create extension if not exists pgcrypto;
create table if not exists public.profiles(
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null default 'Пользователь',
 created_at timestamptz not null default now()
);
create table if not exists public.messages(
 id uuid primary key default gen_random_uuid(),
 sender_id uuid not null references public.profiles(id) on delete cascade,
 receiver_id uuid not null references public.profiles(id) on delete cascade,
 body text,
 sticker_id uuid,
 created_at timestamptz not null default now(),
 constraint message_content check ((body is not null and length(trim(body))>0) or sticker_id is not null),
 constraint no_self_message check (sender_id <> receiver_id)
);
create index if not exists messages_sender_created on public.messages(sender_id,created_at desc);
create index if not exists messages_receiver_created on public.messages(receiver_id,created_at desc);
create table if not exists public.stickers(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 emoji text not null,
 audio_path text not null,
 created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
alter table public.messages enable row level security;
alter table public.stickers enable row level security;
create policy "Profiles are visible to signed-in users" on public.profiles for select to authenticated using(true);
create policy "Users create own profile" on public.profiles for insert to authenticated with check(auth.uid()=id);
create policy "Users update own profile" on public.profiles for update to authenticated using(auth.uid()=id) with check(auth.uid()=id);
create policy "Read own conversations" on public.messages for select to authenticated using(auth.uid()=sender_id or auth.uid()=receiver_id);
create policy "Send as self" on public.messages for insert to authenticated with check(auth.uid()=sender_id);
create policy "Read own sticker metadata" on public.stickers for select to authenticated using(auth.uid()=owner_id);
create policy "Create own stickers" on public.stickers for insert to authenticated with check(auth.uid()=owner_id);
create policy "Delete own stickers" on public.stickers for delete to authenticated using(auth.uid()=owner_id);
-- Private bucket for audio. 5 MB max per file; audio MIME types only.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('sticker-audio','sticker-audio',false,5242880,array['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm','audio/3gpp'])
on conflict(id) do nothing;
create policy "Upload own audio" on storage.objects for insert to authenticated
with check(bucket_id='sticker-audio' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "Read signed-in sticker audio" on storage.objects for select to authenticated
using(bucket_id='sticker-audio' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "Delete own audio" on storage.objects for delete to authenticated
using(bucket_id='sticker-audio' and (storage.foldername(name))[1]=auth.uid()::text);
-- Enable realtime for incoming message events.
do $$ begin
 alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
when others then null;
end $$;
