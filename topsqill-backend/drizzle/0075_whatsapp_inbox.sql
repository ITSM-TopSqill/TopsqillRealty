-- Messages people send to Topsqill's own WhatsApp number, and the team's replies.
create table if not exists whatsapp_inbox (
  id varchar(36) primary key,
  phone varchar(20) not null,
  name varchar(120),
  direction varchar(3) not null,
  kind varchar(16) not null default 'text',
  body text,
  media_id varchar(80),
  wamid varchar(200),
  error varchar(300),
  sent_by varchar(36),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists whatsapp_inbox_wamid_uq on whatsapp_inbox (wamid);
create index if not exists whatsapp_inbox_phone_idx on whatsapp_inbox (phone, created_at desc);
create index if not exists whatsapp_inbox_unread_idx on whatsapp_inbox (phone) where direction = 'in' and read_at is null;
