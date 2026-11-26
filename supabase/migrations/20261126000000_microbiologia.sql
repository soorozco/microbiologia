-- Microbiología UCIN: registro y notificación de cultivos positivos.
-- Solo los correos en micro_usuarios pueden leer o escribir.

create table public.micro_usuarios (
  email text primary key check (email = lower(email)),
  nombre text,
  creado_el timestamptz not null default now()
);
comment on table public.micro_usuarios is 'Correos autorizados para usar la app de Microbiología UCIN.';

create or replace function public.micro_autorizado()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.micro_usuarios u
    where u.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.micro_autorizado() from public, anon;
grant execute on function public.micro_autorizado() to authenticated;

create table public.micro_registros (
  id text primary key default ('R-' || replace(gen_random_uuid()::text, '-', '')),
  fecha date,
  cultivo text not null default '',
  numero text not null default '',
  nombre text not null default '',
  expediente text not null default '',
  servicio text not null default '',
  cama text not null default '',
  frascos text not null default '',
  fecha_hora_positivo text not null default '',
  tipo_muestra text not null default '',
  aislamiento text not null default '',
  estado text not null default 'Pendiente' check (estado in ('Pendiente', 'Enviado', 'Histórico')),
  enviado_el timestamptz,
  enviado_a text not null default '',
  capturado_el timestamptz not null default now(),
  capturado_por text not null default coalesce(auth.jwt() ->> 'email', ''),
  origen text not null default 'app'
);
create index micro_registros_expediente_idx on public.micro_registros (expediente);
create index micro_registros_fecha_idx on public.micro_registros (fecha desc);

create table public.micro_destinatarios (
  id bigint generated always as identity primary key,
  saludo text not null default 'Estimado(a)',
  nombre text not null default '',
  correo text not null unique,
  activo boolean not null default true,
  orden int not null default 0
);

create table public.micro_bitacora (
  id bigint generated always as identity primary key,
  fecha timestamptz not null default now(),
  registro_id text references public.micro_registros (id) on delete set null,
  nombre_paciente text,
  destinatario text,
  correo text,
  resultado text,
  enviado_por text
);
create index micro_bitacora_registro_idx on public.micro_bitacora (registro_id);

alter table public.micro_usuarios enable row level security;
alter table public.micro_registros enable row level security;
alter table public.micro_destinatarios enable row level security;
alter table public.micro_bitacora enable row level security;

revoke all on public.micro_usuarios, public.micro_registros, public.micro_destinatarios, public.micro_bitacora from anon;

create policy micro_usuarios_ver_propio on public.micro_usuarios for select to authenticated
  using (email = lower(coalesce((select auth.jwt()) ->> 'email', '')));
create policy micro_registros_todo on public.micro_registros for all to authenticated
  using ((select public.micro_autorizado())) with check ((select public.micro_autorizado()));
create policy micro_destinatarios_todo on public.micro_destinatarios for all to authenticated
  using ((select public.micro_autorizado())) with check ((select public.micro_autorizado()));
create policy micro_bitacora_ver on public.micro_bitacora for select to authenticated
  using ((select public.micro_autorizado()));

-- La función de envío escribe la bitácora con la sesión del usuario.
create policy micro_bitacora_insertar on public.micro_bitacora for insert to authenticated
  with check ((select public.micro_autorizado()));
