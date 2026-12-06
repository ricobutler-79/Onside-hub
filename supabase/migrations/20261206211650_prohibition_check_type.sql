-- Prohibition from teaching (Teaching Regulation Agency) as a check type, for the
-- central record. Kept in its own migration: a new enum value can only be used
-- once this has committed.
alter type public.check_type add value if not exists 'prohibition' after 'barred_list';
