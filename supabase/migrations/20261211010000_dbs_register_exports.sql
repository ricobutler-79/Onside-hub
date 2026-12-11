-- The DBS staff register is logged like the central record, as its own format.
alter table public.central_record_exports drop constraint if exists central_record_exports_format_check;
alter table public.central_record_exports
  add constraint central_record_exports_format_check check (format in ('report', 'csv', 'dbs_register'));
