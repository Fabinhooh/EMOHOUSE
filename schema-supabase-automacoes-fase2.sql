-- EMOHOUSE Automações — fase 2 (papel do dispositivo + leituras + voz)
-- Rode uma vez no SQL Editor do Supabase. É idempotente: rodar de novo
-- não apaga nada e não dá erro. Sem este SQL o app continua funcionando
-- (papel/leituras ficam guardados no aparelho), mas não sincroniza
-- entre aparelhos e o histórico por voz não grava a origem "voz".

alter table public.automation_devices
  add column if not exists role text not null default 'acionador'
    check (role in ('acionador', 'exibidor', 'ambos'));

alter table public.automation_devices
  add column if not exists readings jsonb not null default '[]'::jsonb;

alter table public.automation_history
  drop constraint if exists automation_history_origin_check;

alter table public.automation_history
  add constraint automation_history_origin_check
    check (origin in ('manual', 'cena', 'rotina', 'teste', 'voz'));
