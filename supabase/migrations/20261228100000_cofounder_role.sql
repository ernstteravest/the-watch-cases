-- ─────────────────────────────────────────────────────────────────────────────
--  Roles: Manager, Redacteur and Klantenservice become one role, Mede-oprichter
--
--   • Mede-oprichter (co-founder) may do everything the owner can, except the
--     things that can't easily be undone or that lock others out:
--       – invite, block or change administrators   (users.manage)
--       – change business and VAT settings          (settings.manage)
--       – permanently delete customer data          (customers.delete)
--       – read the audit log                        (audit.read)
--   • Everyone who had one of the old roles becomes Mede-oprichter.
--  Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

insert into public.roles (id, name_nl, name_en, description, sort_order)
values ('cofounder', 'Mede-oprichter', 'Co-founder',
        'Alles, behalve beheerders uitnodigen of wijzigen, bedrijfs- en btw-instellingen wijzigen, klantgegevens definitief verwijderen en het logboek bekijken.', 2)
on conflict (id) do update
  set name_nl = excluded.name_nl, name_en = excluded.name_en, description = excluded.description, sort_order = excluded.sort_order;

-- Shown on /beheer/beheerders ("Wat mag elke rol?"), so in Dutch.
update public.roles
set description = 'Alles, ook beheerders, bedrijfs- en btw-instellingen, klantgegevens verwijderen en het logboek.'
where id = 'owner';

-- Rights: everything except the four owner-only ones. Permissions added in
-- later steps are given to this role in their own migration.
delete from public.role_permissions where role_id = 'cofounder';
insert into public.role_permissions (role_id, permission)
select 'cofounder', key from public.permissions
where key not in ('users.manage', 'settings.manage', 'customers.delete', 'audit.read');

-- Move everyone with an old role (active, invited or blocked).
update public.profiles set role_id = 'cofounder' where role_id in ('manager', 'editor', 'support');

-- Remove the old roles (their rights go with them).
delete from public.roles where id in ('manager', 'editor', 'support');
