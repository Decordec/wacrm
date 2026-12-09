# Scheduler (scheduled broadcasts, timed automations, auto-resolve)

Three endpoints need a call every minute:

| Endpoint | Does |
| --- | --- |
| `GET /api/automations/cron` | Runs automation steps that were waiting (delays, wait for reply). |
| `GET /api/flows/cron` | Same for flows. |
| `GET /api/scheduler/cron` | Sends scheduled broadcasts that are due and closes quiet conversations (per-number "Auto-close" setting). |

All three require the header `x-cron-secret` equal to the `AUTOMATION_CRON_SECRET`
environment variable.

## One-time setup with Supabase pg_cron

1. Run migration `065_scheduler_auto_resolve.sql` (and 063/064 before it).
2. In the Supabase SQL editor, create the secret and read it back:

   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;
   select vault.create_secret(encode(gen_random_bytes(24), 'hex'), 'wacrm_cron_secret');
   select decrypted_secret from vault.decrypted_secrets where name = 'wacrm_cron_secret';
   ```

3. In Vercel → Project → Settings → Environment Variables, set
   `AUTOMATION_CRON_SECRET` (Production) to the value from step 2 and redeploy.
4. Back in the SQL editor, schedule the calls (change the URL if your domain differs):

   ```sql
   select cron.schedule(
     'wacrm-every-minute',
     '* * * * *',
     $$
     select net.http_get(
       url := 'https://decordec-crm.vercel.app/api/' || p || '/cron',
       headers := jsonb_build_object(
         'x-cron-secret',
         (select decrypted_secret from vault.decrypted_secrets where name = 'wacrm_cron_secret')
       ),
       timeout_milliseconds := 290000
     )
     from unnest(array['automations', 'flows', 'scheduler']) as p;
     $$
   );
   ```

Check it is working:

```sql
select status_code, content::text, created
from net._http_response order by created desc limit 6;
```

`200` responses mean it works; `401` means the secret in Vercel and Supabase differ;
`503` means `AUTOMATION_CRON_SECRET` is not set in Vercel.

To stop it: `select cron.unschedule('wacrm-every-minute');`
