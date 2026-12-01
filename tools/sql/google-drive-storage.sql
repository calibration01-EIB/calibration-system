-- Private Drive object index. Logical paths stay identical to Supabase Storage paths.
create table if not exists public.google_drive_objects (
  bucket_id text not null check (btrim(bucket_id) <> ''),
  object_path text not null check (btrim(object_path) <> ''),
  drive_file_id text not null unique check (btrim(drive_file_id) <> ''),
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null check (size_bytes >= 0),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-fA-F]{64}$'),
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified', 'error')),
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  verified_at timestamptz,
  primary key (bucket_id, object_path)
);

create index if not exists google_drive_objects_bucket_path_idx
  on public.google_drive_objects (bucket_id, object_path);

alter table public.google_drive_objects enable row level security;
revoke all on public.google_drive_objects from anon, authenticated;
grant all on public.google_drive_objects to service_role;

comment on table public.google_drive_objects is
  'Private index from existing Supabase Storage logical paths to private Google Drive file IDs. Migration never deletes Supabase source objects.';
comment on column public.google_drive_objects.object_path is
  'Exact existing logical Storage path. Calibration-work document history continues to store this path, never the Drive file ID.';
comment on column public.google_drive_objects.verification_status is
  'Migration checksum state; cutover is allowed only when every in-scope object is verified.';

create table if not exists public.google_drive_settings (
  setting_key text primary key check (setting_key = 'root_folder_id'),
  setting_value text not null check (btrim(setting_value) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.google_drive_settings enable row level security;
revoke all on public.google_drive_settings from anon, authenticated;
grant all on public.google_drive_settings to service_role;
comment on table public.google_drive_settings is
  'Server-only settings for the app-owned private folder created inside the OAuth account My Drive.';
