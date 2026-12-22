-- Optional routing for new enrollment inquiries only. No changes to login or historical requests.
create table public.org_enrollment_delivery_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  platform_enabled boolean not null default true,
  email_enabled boolean not null default true,
  recipient_email text check (
    recipient_email is null or (
      length(recipient_email) between 5 and 254
      and recipient_email ~ '^[^[:space:]@<>,;]+@[^[:space:]@<>,;]+[.][^[:space:]@<>,;]{2,}$'
      and recipient_email !~ '[[:cntrl:]]'
      and lower(recipient_email) not like '%@student.local'
    )
  )
);
alter table public.org_enrollment_delivery_settings enable row level security;
revoke all on public.org_enrollment_delivery_settings from public, anon, authenticated, service_role;
grant select, insert, update on public.org_enrollment_delivery_settings to service_role;
-- No browser grants or policies. The function verifies the caller's settings.write
-- on the exact organization before connecting the privileged store.
