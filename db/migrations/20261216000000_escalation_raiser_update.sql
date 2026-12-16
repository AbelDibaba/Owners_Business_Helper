-- migrate:up
-- Day 8: the person who raised an escalation may edit or withdraw (archive) it while it is open,
-- even without the escalations.edit permission (agreed rule, API_Documentation.md §6). They can
-- never decide it: the new row must still be open and undecided. Deciding needs edit or approve.
drop policy api_update on public.escalation;
create policy api_update on public.escalation for update to app_api
  using (private.is_member(business_id))
  with check (private.can(business_id, 'escalations', 'edit')
              or private.can(business_id, 'escalations', 'approve')
              or (raised_by = private.current_user_id() and private.is_member(business_id)
                  and status = 'open' and decided_by is null));

-- migrate:down
drop policy api_update on public.escalation;
create policy api_update on public.escalation for update to app_api
  using (private.is_member(business_id))
  with check (private.can(business_id, 'escalations', 'edit') or private.can(business_id, 'escalations', 'approve'));
